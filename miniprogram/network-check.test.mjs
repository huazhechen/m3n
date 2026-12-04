import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
const source = readFileSync(new URL('./network-check.js', import.meta.url), 'utf8')
function probe(request, timers = {}) {
  const exports = {}
  runInNewContext(source, { exports, wx: { request }, Date, console: { info() {} }, setTimeout, clearTimeout, ...timers })
  return exports.checkConnection
}
test('request checks real HTTP and catalog shape, shares in-flight request and permits retry', async () => {
  let pending, calls = 0
  const check = probe(options => { calls++; pending = options })
  const first = check()
  assert.equal(check(), first)
  assert.equal(pending.url, 'https://score.cheesefans.com/score-catalog.json')
  assert.equal(pending.method, 'GET')
  pending.success({ statusCode: 200, data: { scores: [] } })
  assert.equal((await first).ok, true)
  const second = check()
  pending.success({ statusCode: 200, data: '<html>fallback</html>' })
  assert.equal((await second).ok, false)
  assert.equal(calls, 2)
  const third = check()
  pending.success({ statusCode: 403, data: { scores: [] } })
  assert.equal((await third).statusCode, 403)
  assert.equal((await third).ok, false)
})
test('domain restriction and timeout are reported without converting to success', async () => {
  const check = probe(options => options.fail({ errMsg: 'request:fail url not in domain list' }))
  assert.match((await check()).error, /domain list/)
  let timeout, aborted = 0
  const slow = probe(() => ({ abort() { aborted++ } }), { setTimeout: f => { timeout = f }, clearTimeout() {} })
  const result = slow()
  timeout()
  assert.equal((await result).ok, false)
  assert.equal(aborted, 1)
})
