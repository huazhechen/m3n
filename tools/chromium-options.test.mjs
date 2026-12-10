import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { chromium } from 'playwright'
import { chromiumExecutablePath, chromiumLaunchOptions } from './lib/chromium-options.mjs'

test('local checks and CI use the same pinned browser unless explicitly overridden', () => {
  assert.equal(chromiumExecutablePath({}), undefined)
  assert.equal(chromiumExecutablePath({ CI: 'true' }), undefined)
  assert.equal(chromiumExecutablePath({ CI: 'true', CHROMIUM_PATH: '/custom/chromium' }), '/custom/chromium')
  assert.equal(chromiumExecutablePath({ CHROMIUM_PATH: '/custom/chromium' }), '/custom/chromium')
})

test('audits can expose GC while keeping Chromium in multi-process mode', () => {
  const { args } = chromiumLaunchOptions({ exposeGc: true })
  assert.ok(args.includes('--js-flags=--expose-gc'))
  assert.ok(!args.includes('--single-process'))
  assert.ok(!args.includes('--no-zygote'))
})

test('headless Linux isolates DISPLAY without changing the caller or headed environment', () => {
  const env = { DISPLAY: ':0', PATH: '/bin', CHROMIUM_PATH: '/custom/chromium' }
  const headless = chromiumLaunchOptions({ env })
  assert.equal(headless.env.DISPLAY, process.platform === 'linux' ? undefined : ':0')
  assert.equal(headless.env.PATH, '/bin')
  assert.equal(headless.executablePath, '/custom/chromium')
  assert.equal(env.DISPLAY, ':0')
  assert.equal(chromiumLaunchOptions({ headless: false, env }).headless, false)
  assert.equal(chromiumLaunchOptions({ headless: false, env }).env.DISPLAY, ':0')
})

test('headless frames and clicks work with an unresponsive inherited X11 display', {
  skip: process.platform !== 'linux', timeout: 10_000,
}, async t => {
  // Accept an X11 connection without replying, like the stalled WSLg server.
  const sockets = new Set()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const display = `127.0.0.1:${server.address().port - 6000}`
  const browser = await chromium.launch(chromiumLaunchOptions({ env: { ...process.env, DISPLAY: display } }))
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<button onclick="this.textContent = \'clicked\'">frame check</button>')
  const frames = await page.evaluate(() => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Two animation frames did not arrive')), 2000)
    requestAnimationFrame(first => requestAnimationFrame(second => {
      clearTimeout(timeout)
      resolve([first, second])
    }))
  }))
  assert.ok(frames[1] > frames[0])
  await page.getByRole('button', { name: 'frame check', exact: true }).click({ timeout: 2000 })
  assert.equal(await page.getByRole('button').textContent(), 'clicked')
  assert.equal(sockets.size, 0)
})
