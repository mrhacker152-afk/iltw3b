// Persistent browser cache for the chat UI so the list and recent threads paint instantly
// when the portal or the installed app is reopened. Data is refreshed in the background.

const MAX_THREAD_AGE_MS = 14 * 24 * 60 * 60 * 1000

export const CHAT_OVERVIEW_PREFIX = 'iltmc_chat_overview_'
export const CHAT_THREAD_PREFIX = 'iltmc_chat_thread_'

export function overviewCacheKey(userId) {
  return `${CHAT_OVERVIEW_PREFIX}${userId || 'me'}`
}

export function threadCacheKey(userId, partnerId) {
  return `${CHAT_THREAD_PREFIX}${userId || 'me'}_${partnerId}`
}

export function readChatCache(key, maxAgeMs = MAX_THREAD_AGE_MS) {
  if (typeof window === 'undefined') return null
  for (const storeName of ['localStorage', 'sessionStorage']) {
    try {
      const raw = window[storeName].getItem(key)
      if (!raw) continue
      const entry = JSON.parse(raw)
      const data = entry && typeof entry === 'object' && 'data' in entry && 'savedAt' in entry ? entry : { data: entry }
      if (entry && typeof entry === 'object' && 'data' in entry && 'savedAt' in entry && typeof entry.savedAt === 'number') {
        if (Date.now() - entry.savedAt > maxAgeMs) continue
      }
      if (storeName === 'sessionStorage') writeChatCache(key, data.data)
      return data.data
    } catch (e) { /* unreadable entry, try the next store */ }
  }
  return null
}

export function writeChatCache(key, data) {
  if (typeof window === 'undefined') return
  const payload = JSON.stringify({ savedAt: Date.now(), data })
  try {
    window.localStorage.setItem(key, payload)
    try { window.sessionStorage.removeItem(key) } catch (e) { /* ignore */ }
  } catch (e) {
    // Quota exceeded: drop older thread caches and try once more.
    try {
      const stale = []
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i)
        if (k && k.startsWith(CHAT_THREAD_PREFIX)) stale.push(k)
      }
      stale.forEach((k) => window.localStorage.removeItem(k))
      window.localStorage.setItem(key, payload)
    } catch (e2) { /* storage full or blocked */ }
  }
}
