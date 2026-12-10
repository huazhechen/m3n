import type { LaunchOptions } from '@playwright/test'

export function chromiumExecutablePath(env?: NodeJS.ProcessEnv): string | undefined
export function chromiumLaunchOptions(options?: { exposeGc?: boolean; headless?: boolean; env?: NodeJS.ProcessEnv }): LaunchOptions
