/** Prepare the complete site silently; registration never blocks startup. */
export function registerOfflineSupport() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return
  const register = () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL, updateViaCache: 'none',
    }).catch(() => { /* Retry on reconnection or the next visit. */ })
  }
  register()
  window.addEventListener('online', register)
}
