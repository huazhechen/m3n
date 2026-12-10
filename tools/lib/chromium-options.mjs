/** Audits and E2E use the same Playwright-pinned browser by default. */
export function chromiumExecutablePath(env = process.env) {
  return env.CHROMIUM_PATH || undefined
}

/** Shared by audits, exports and Playwright. Keep separate browser processes:
 * --single-process can crash on Linux and breaks context recreation.
 */
export function chromiumLaunchOptions({ exposeGc = false, headless = true, env = process.env } = {}) {
  const browserEnv = { ...env }
  // A stalled X11 server (including WSLg) can block headless frame delivery.
  // Headless Linux needs no desktop connection; headed runs retain DISPLAY.
  if (headless && process.platform === 'linux') delete browserEnv.DISPLAY
  return {
    headless,
    executablePath: chromiumExecutablePath(env),
    env: browserEnv,
    args: ['--disable-gpu', ...(exposeGc ? ['--js-flags=--expose-gc'] : [])],
  }
}
