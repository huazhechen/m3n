"""Exercise serialization and aggregate limits without allocating large buffers."""
import os
from pathlib import Path
import signal
import selectors
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
GUARD = ROOT / 'tools/run-low-memory.py'


class MemoryGuardTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        fake_ps = Path(self.directory.name) / 'ps'
        fake_ps.write_text(f'''#!{sys.executable}
import os, sys
if 'pid=,ppid=,rss=,comm=,args=' in sys.argv:
    if os.environ.get('TEST_OTHER_HOSTED') == '1':
        print(os.environ['TEST_PID'], '1 1024 python3 python3 tools/run-low-memory.py --hosted-build node build')
        print('999998', os.environ['TEST_PID'], '1024 node node build')
    elif os.environ.get('TEST_IDLE') != '1':
        print(os.environ['TEST_PID'], '1 1024 node node verification')
    else:
        print('999999 1', os.environ.get('TEST_RSS_KIB', '1024'), 'node node verification')
    if os.environ.get('TEST_FOREIGN_PID'):
        print(os.environ['TEST_FOREIGN_PID'], '1', 3000 * 1024, 'node node editor')
else:
    print('PID PPID RSS COMMAND')
''')
        fake_ps.chmod(0o755)
        sibling = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'], cwd=ROOT)
        self.addCleanup(sibling.wait)
        self.addCleanup(sibling.terminate)
        self.env = {**os.environ, 'PATH': f'{self.directory.name}:{os.environ["PATH"]}',
                    'TEST_PID': str(sibling.pid), 'M3N_MEMORY_LIMIT_MB': '2700'}

    def run_guard(self, *options, env=None, sleep=0.3, expect_wait=False):
        process = subprocess.Popen([sys.executable, str(GUARD), *options, sys.executable,
                                    '-c', f'import time; time.sleep({sleep})'],
                                   cwd=ROOT, env={**self.env, **(env or {})},
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   text=True, start_new_session=True)
        try:
            if expect_wait:
                # Observe the waiting state directly, without spending three
                # seconds per assertion or waiting for the guard's 60s timeout.
                with selectors.DefaultSelector() as selector:
                    selector.register(process.stdout, selectors.EVENT_READ)
                    if selector.select(timeout=3):
                        line = process.stdout.readline()
                        if 'Waiting for another project job' in line:
                            os.killpg(process.pid, signal.SIGTERM)
                            output, _ = process.communicate()
                            return None, line + output
                        output, _ = process.communicate(timeout=3)
                        return process.returncode, line + output
            output, _ = process.communicate(timeout=3)
            return process.returncode, output
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGTERM)
            output, _ = process.communicate()
            return None, output

    def test_heavy_verification_still_waits_for_other_verification(self):
        code, output = self.run_guard(expect_wait=True)
        self.assertIsNone(code)
        self.assertIn('Waiting for another project job', output)

    def test_hosted_build_waits_for_verification(self):
        code, output = self.run_guard('--hosted-build', expect_wait=True)
        self.assertIsNone(code)
        self.assertIn('Waiting for another project job', output)

    def test_verification_waits_for_hosted_build(self):
        code, output = self.run_guard(env={'TEST_OTHER_HOSTED': '1'}, expect_wait=True)
        self.assertIsNone(code)
        self.assertIn('Waiting for another project job', output)

    def test_hosted_build_still_stops_at_aggregate_limit(self):
        code, output = self.run_guard('--hosted-build', env={'TEST_IDLE': '1', 'TEST_RSS_KIB': str(2750 * 1024)})
        self.assertEqual(code, 99, output)
        self.assertIn('aggregate RSS 2750 MiB', output)

    def test_unrelated_editor_is_outside_project_allowance(self):
        editor = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'], cwd=self.directory.name)
        self.addCleanup(editor.wait)
        self.addCleanup(editor.terminate)
        code, output = self.run_guard(env={'TEST_IDLE': '1', 'TEST_FOREIGN_PID': str(editor.pid)})
        self.assertEqual(code, 0, output)
        self.assertIn('peak aggregate RSS 1 MiB', output)

    def test_threshold_leaves_headroom_below_three_gb(self):
        code, output = self.run_guard('--hosted-build', env={'M3N_MEMORY_LIMIT_MB': '2801'})
        self.assertEqual(code, 1, output)
        self.assertIn('below the 3 GB ceiling', output)


if __name__ == '__main__':
    unittest.main()
