// localStorage that never throws. iOS Safari with "Block All Cookies" or private
// browsing can throw on access, which used to break login and crash the member page.
const memory = new Map()
const PREFIX = 'iltmc_mem:'

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = `${PREFIX}probe`
      window.localStorage.setItem(probe, '1')
      window.localStorage.removeItem(probe)
      return window.localStorage
    }
  } catch (e) {
    // storage blocked or full
  }
  return null
}

export function storageGet(key) {
  try {
    const s = getStorage()
    if (s) {
      const v = s.getItem(key)
      if (v !== null) return v
    }
  } catch (e) {
    // ignore
  }
  return memory.has(key) ? memory.get(key) : null
}

export function storageSet(key, value) {
  const v = String(value)
  memory.set(key, v)
  try {
    const s = getStorage()
    if (s) s.setItem(key, v)
  } catch (e) {
    // ignore
  }
}

export function storageRemove(key) {
  memory.delete(key)
  try {
    const s = getStorage()
    if (s) s.removeItem(key)
  } catch (e) {
    // ignore
  }
}

export function safeJsonParse(value, fallback = null) {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch (e) {
    return fallback
  }
}
