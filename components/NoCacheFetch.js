'use client'

// Safari (especially iOS) can reuse cached GET responses for /api calls.
// Force every same-origin API GET to skip the browser HTTP cache so members
// always see fresh data, even if an old response was cached before this deploy.
if (typeof window !== 'undefined' && !window.__iltmcNoCacheFetch) {
  window.__iltmcNoCacheFetch = true
  const originalFetch = window.fetch.bind(window)
  window.fetch = (input, init) => {
    try {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url || ''
      const url = new URL(rawUrl, window.location.origin)
      const method = String((init && init.method) || (typeof input !== 'string' && !(input instanceof URL) && input?.method) || 'GET').toUpperCase()
      const isSameOriginApi = url.origin === window.location.origin && url.pathname.startsWith('/api/')
      if (isSameOriginApi && method === 'GET' && !(init && init.cache)) {
        return originalFetch(input, { ...(init || {}), cache: 'no-store' })
      }
    } catch (e) {
      // fall through to a normal fetch
    }
    return originalFetch(input, init)
  }
}

export default function NoCacheFetch() {
  return null
}
