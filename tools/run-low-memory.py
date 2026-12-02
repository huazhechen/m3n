"""Run one verification command with a bounded Node heap and aggregate RSS guard.

Counts project Node, browser and font/test processes across worktrees. Stops its own
process tree at 2700 MiB by default (2800 MiB maximum via
M3N_MEMORY_LIMIT_MB), leaving headroom below this workspace's 3 GB ceiling.
Hosted builds use the same serialization and aggregate guard as verification.
"""
import os
import signal
import subprocess
import sys
import time

env = {**os.environ, 'NODE_OPTIONS': '--max-old-space-size=512',
       'VITEST_MAX_WORKERS': '1'}
limit_mib = int(os.environ.get('M3N_MEMORY_LIMIT_MB', '2700'))
if not 256 <= limit_mib <= 2800:
    sys.exit('M3N_MEMORY_LIMIT_MB must be between 256 and 2800, below the 3 GB ceiling.')
command = sys.argv[1:]
hosted_build = bool(command and command[0] == '--hosted-build')
if hosted_build:
    command = command[1:]
if not command:
    sys.exit('Usage: python3 tools/run-low-memory.py [--hosted-build] COMMAND [ARGS...]')
# Do not overlap another worktree's build, test or browser job.
def active_job(ignore=()):
    rows = []
    for row in subprocess.check_output(['ps', '-eo', 'pid,ppid,comm,args'], text=True).splitlines()[1:]:
        parts = row.split(None, 3)
        if len(parts) == 4:
            rows.append((int(parts[0]), int(parts[1]), parts[2], parts[3]))
    parents = {pid: parent for pid, parent, _, _ in rows}
    # Classify descendants from this same snapshot: a worker can be forked
    # between collect_children() and this check. It still belongs to our job.
    excluded = {os.getpid(), *ignore}
    while True:
        children = {pid for pid, parent, _, _ in rows if parent in excluded}
        if children <= excluded:
            break
        excluded.update(children)
    ancestor = os.getppid()
    while ancestor and ancestor not in excluded:
        excluded.add(ancestor)
        ancestor = parents.get(ancestor, 0)
    for pid, _, comm, args in rows:
        if pid in excluded or 'crashpad' in comm.lower():
            continue
        heavy = any(name in comm.lower() for name in ['node', 'vitest', 'esbuild', 'chromium', 'chrome', 'webkit', 'minibrowser', 'wpe']) or ('python' in comm and any(name in args for name in ['prepare-score-fonts', 'prepare-staff-glyphs', 'subset-builtin-pdf-font']))
        # A guarded batch remains active in the gaps between its commands.
        driver = 'python' in comm and 'tools/run-low-memory.py' in args and any(
            parent == pid and child_comm not in ['ps', 'sleep'] for _, parent, child_comm, _ in rows)
        if not heavy and not driver:
            continue
        try:
            cwd = os.readlink(f'/proc/{pid}/cwd')
        except OSError:
            continue
        if '/m3n' in cwd:
            return pid, comm
    return None

deadline = time.monotonic() + 60
reported = False
while active := active_job():
    if not reported:
        print(f'Waiting for another project job (PID {active[0]}, {active[1]}).', flush=True)
        reported = True
    if time.monotonic() >= deadline:
        sys.exit('Deferred: project verification is still active; retry when idle.')
    time.sleep(0.5)
job = subprocess.Popen(command, env=env, start_new_session=True)
peak = 0
owned = {job.pid}
def collect_children():
    rows = subprocess.check_output(['ps', '-eo', 'pid,ppid'], text=True).splitlines()[1:]
    pairs = [tuple(map(int, row.split())) for row in rows]
    while True:
        children = {pid for pid, parent in pairs if parent in owned}
        before = len(owned)
        owned.update(children)
        if len(owned) == before:
            break

try:
    while job.poll() is None:
        collect_children()
        if active := active_job(owned):
            print(f'Concurrent project job started (PID {active[0]}, {active[1]}); stopping this job to keep heavy work serial.', flush=True)
            raise MemoryError()
        total = 0
        for row in subprocess.check_output(['ps', '-eo', 'pid,rss,comm,args'], text=True).splitlines()[1:]:
            parts = row.split(None, 3)
            if len(parts) != 4 or int(parts[0]) == os.getpid():
                continue
            pid, rss, comm, args = parts
            # Include every owned descendant, even detached browsers, and other
            # project processes across worktrees. Editor/runtime processes from
            # unrelated directories are outside the project memory allowance.
            if int(pid) not in owned:
                try:
                    if '/m3n' not in os.readlink(f'/proc/{pid}/cwd'):
                        continue
                except OSError:
                    pass  # Count unknown processes conservatively.
            if any(name in comm.lower() for name in ['node', 'chrome', 'chromium', 'vitest', 'esbuild', 'webkit', 'minibrowser', 'wpe']) or ('python' in comm and any(name in args for name in ['font', 'score', 'm3n'])):
                total += int(rss)
        peak = max(peak, total)
        if total >= limit_mib * 1024:
            print(f'Memory guard stopping job: aggregate RSS {total / 1024:.0f} MiB', flush=True)
            print('\n'.join(subprocess.check_output(['ps', '-eo', 'pid,ppid,rss,comm', '--sort=-rss'], text=True).splitlines()[:8]), flush=True)
            raise MemoryError()
        time.sleep(0.1)
except (MemoryError, KeyboardInterrupt):
    collect_children()
    # Detached browser/preview groups must also be stopped. A short grace
    # period limits allocations while allowing ordinary file handles to close.
    for pid in sorted(owned, reverse=True):
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    time.sleep(0.3)
    collect_children()
    for pid in sorted(owned, reverse=True):
        try:
            os.kill(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    job.wait()
    sys.exit(99)
print(f'Memory guard: peak aggregate RSS {peak / 1024:.0f} MiB', flush=True)
sys.exit(job.returncode)
