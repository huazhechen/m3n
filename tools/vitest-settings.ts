// Reuse test environments within each worker, but reset modules, mocks and DOM state for
// every file in test-file-setup.ts.
export const testSettings = {
  pool: 'threads' as const,
  isolate: false,
  setupFiles: [new URL('./test-file-setup.ts', import.meta.url).pathname],
}
