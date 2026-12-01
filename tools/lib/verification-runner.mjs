import { spawn, execFileSync } from 'node:child_process'

/** One coordinator owns both verification lanes and cancels their process groups
 * together on failure. The outer RSS guard continues to own the whole tree. */
export function createVerificationRunner({ cwd, onStage = () => {}, log = console.log,
  stdio = 'inherit', graceMs = 1000 } = {}) {
  const active = new Set()
  let failure, stopping
  const signal = (child, name) => {
    if (!child.pid) return
    try {
      if (process.platform === 'win32') child.kill(name)
      else process.kill(-child.pid, name)
    } catch (error) { if (error.code !== 'ESRCH') throw error }
  }
  function stop(error) {
    failure ??= error
    return stopping ??= (async () => {
      const children = [...active]
      // Playwright starts its preview in a detached group. Capture the tree
      // while the sibling runner is alive, then reap those groups as well.
      const descendants = new Set(children.flatMap(child => child.pid ? [child.pid] : []))
      if (descendants.size && process.platform !== 'win32') {
        const rows = execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' })
          .trim().split('\n').map(row => row.trim().split(/\s+/).map(Number))
        let previous
        do {
          previous = descendants.size
          for (const [pid, parent] of rows) if (descendants.has(parent)) descendants.add(pid)
        } while (descendants.size !== previous)
      }
      const signalDescendants = name => {
        for (const pid of descendants) {
          try { process.kill(pid, name) } catch (error) { if (error.code !== 'ESRCH') throw error }
        }
      }
      signalDescendants('SIGTERM')
      for (const child of children) signal(child, 'SIGTERM')
      if (!children.some(child => child.pid)) return
      // A failed parent may have exited before its children. Retain the group
      // ids through the grace period, even after its close event arrives.
      await new Promise(resolve => setTimeout(resolve, graceMs))
      signalDescendants('SIGKILL')
      for (const child of children) signal(child, 'SIGKILL')
    })()
  }
  async function run(command, args, env = {}) {
    if (failure) throw failure
    log(`\n[verify] ${command} ${args.join(' ')}`)
    const before = performance.now()
    await new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd, stdio,
        env: { ...process.env, ...env }, detached: process.platform !== 'win32' })
      active.add(child)
      let spawnError
      child.once('error', error => { spawnError = error })
      child.once('close', (code, killedBy) => {
        const seconds = (performance.now() - before) / 1000
        onStage({ command: [command, ...args].join(' '), seconds, code, signal: killedBy })
        log(`[verify] stage: ${seconds.toFixed(2)}s`)
        if (spawnError || code !== 0) {
          const error = spawnError ?? new Error(`Verification stage failed (${code ?? killedBy}): ${command} ${args.join(' ')}`)
          error.exitCode = code > 0 ? code : 1
          void stop(error)
          active.delete(child)
          reject(error)
        } else { active.delete(child); resolve() }
      })
    })
  }
  async function parallel(lanes) {
    const results = await Promise.allSettled(lanes.map(lane => Promise.resolve().then(lane).catch(error => {
      void stop(error)
      throw error
    })))
    const rejected = results.find(result => result.status === 'rejected')
    if (rejected) {
      await stop(rejected.reason)
      throw failure
    }
  }
  return { run, parallel, stop }
}
