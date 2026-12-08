/** Audits and E2E use the same Playwright-pinned browser by default. */
export function chromiumExecutablePath(env = process.env) {
  return env.CHROMIUM_PATH || undefined
}

/** Shared by audits, exports and Playwright. Keep separate browser processes:
 * --single-process can crash on Linux and breaks context recreation.
 */
export function chromiumLaunchOptions({ exposeGc = false } = {}) {
  return {
    headless: true,
    executablePath: chromiumExecutablePath(),
    args: ['--disable-gpu', ...(exposeGc ? ['--js-flags=--expose-gc'] : [])],
  }
}
