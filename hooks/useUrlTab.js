'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

const TAB_PARAM = 'tab'

function readTab(search, fallback, allowed) {
  const value = new URLSearchParams(search).get(TAB_PARAM)
  return value && (!allowed || allowed.includes(value)) ? value : fallback
}

function buildUrl(tab, defaultTab) {
  const url = new URL(window.location.href)
  if (tab === defaultTab) url.searchParams.delete(TAB_PARAM)
  else url.searchParams.set(TAB_PARAM, tab)
  return url.pathname + url.search + url.hash
}

// Keeps a panel's active tab in the URL (?tab=...) and pushes a history entry on
// every tab change, so the browser Back/Forward buttons move between visited tabs.
export function useUrlTab({ defaultTab, allowed, enabled = true }) {
  const [activeTab, setActiveTabState] = useState(defaultTab)
  const tabRef = useRef(defaultTab)
  const allowedRef = useRef(allowed)
  const defaultRef = useRef(defaultTab)
  const enabledRef = useRef(enabled)
  allowedRef.current = allowed
  defaultRef.current = defaultTab
  enabledRef.current = enabled

  useEffect(() => {
    if (!enabled) {
      tabRef.current = defaultTab
      setActiveTabState(defaultTab)
      return
    }
    const initial = readTab(window.location.search, defaultTab, allowed)
    tabRef.current = initial
    setActiveTabState(initial)

    const onPopState = () => {
      if (!enabledRef.current) return
      const next = readTab(window.location.search, defaultRef.current, allowedRef.current)
      tabRef.current = next
      setActiveTabState(next)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled])

  const setActiveTab = useCallback((next) => {
    const current = tabRef.current
    const value = typeof next === 'function' ? next(current) : next
    if (!value || value === current) return
    tabRef.current = value
    setActiveTabState(value)
    if (enabledRef.current) {
      window.history.pushState(null, '', buildUrl(value, defaultRef.current))
    }
  }, [])

  return [activeTab, setActiveTab]
}
