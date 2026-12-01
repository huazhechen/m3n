import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { createVerificationRunner } from './lib/verification-runner.mjs'

const options = { log: () => {}, stdio: 'ignore', graceMs: 250 }
async function waitForFile(path) {
  for (let attempt = 0; attempt < 200; attempt++) {
    try { return await readFile(path, 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
    await delay(10)
  }
  throw new Error(`Child did not publish ${path}`)
}

test('independent lanes overlap while each lane retains dependency order and records all exits', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'm3n-verify-order-'))
  const stages = [], runner = createVerificationRunner({ ...options, onStage: stage => stages.push(stage) })
  const first = join(directory, 'first'), second = join(directory, 'second')
  const rendezvous = (own, peer) => `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(own)}, 'ready');
    const timer = setInterval(() => { if (fs.existsSync(${JSON.stringify(peer)})) { clearInterval(timer); process.exit(0) } }, 10);
    setTimeout(() => process.exit(9), 2000).unref();`
  try {
    await runner.parallel([
      async () => {
        await runner.run(process.execPath, ['-e', rendezvous(first, second)])
        assert.equal(await readFile(second, 'utf8'), 'ready')
        await runner.run(process.execPath, ['-e', 'process.exit(0)'])
      },
      () => runner.run(process.execPath, ['-e', rendezvous(second, first)]),
    ])
    assert.equal(stages.length, 3)
    assert.ok(stages.every(stage => stage.code === 0 && stage.seconds >= 0))
  } finally { await runner.stop(); await rm(directory, { recursive: true, force: true }) }
})

test('a failing stage stops its sibling and descendants and never starts queued work', {
  skip: process.platform === 'win32',
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'm3n-verify-cancel-'))
  const runner = createVerificationRunner(options)
  const ready = join(directory, 'ready'), reaped = join(directory, 'reaped'), queued = join(directory, 'queued')
  const parent = `const { spawn } = require('node:child_process'); const fs = require('node:fs');
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true });
    child.once('exit', () => fs.writeFileSync(${JSON.stringify(reaped)}, 'done'));
    process.on('SIGTERM', () => {});
    fs.writeFileSync(${JSON.stringify(ready)}, String(process.pid)); setInterval(() => {}, 1000);`
  try {
    await assert.rejects(runner.parallel([
      async () => {
        await runner.run(process.execPath, ['-e', parent])
        await writeFile(queued, 'must not run')
      },
      async () => {
        await waitForFile(ready)
        await runner.run(process.execPath, ['-e', 'process.exit(7)'])
      },
    ]), error => error.exitCode === 7)
    const pid = Number(await readFile(ready, 'utf8'))
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
    assert.equal(await readFile(reaped, 'utf8'), 'done')
    await assert.rejects(readFile(queued), { code: 'ENOENT' })
    await assert.rejects(runner.run(process.execPath, ['-e', 'process.exit(0)']), error => error.exitCode === 7)
  } finally { await runner.stop(); await rm(directory, { recursive: true, force: true }) }
})

test('spawn errors remain failures rather than successful empty stages', async () => {
  const runner = createVerificationRunner(options)
  try {
    await assert.rejects(runner.parallel([() => runner.run('m3n-command-that-does-not-exist', [])]), { code: 'ENOENT' })
  } finally { await runner.stop() }
})
