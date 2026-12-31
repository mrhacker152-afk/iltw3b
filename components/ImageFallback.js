'use client'

import { useEffect } from 'react'

const LOGO_FALLBACK = '/iltmc-logo.svg'
const PHOTO_FALLBACK = '/photo-placeholder.svg'

export default function ImageFallback() {
  useEffect(() => {
    const swap = (img) => {
      if (!img || img.dataset.fallbackApplied) return
      const src = img.getAttribute('src') || ''
      const isLogo = /logo/i.test(src) || /logo/i.test(img.alt || '')
      img.dataset.fallbackApplied = '1'
      img.src = isLogo ? LOGO_FALLBACK : PHOTO_FALLBACK
    }
    const onError = (e) => {
      if (e.target && e.target.tagName === 'IMG') swap(e.target)
    }
    window.addEventListener('error', onError, true)
    document.querySelectorAll('img').forEach((img) => {
      if (img.complete && img.naturalWidth === 0) swap(img)
    })
    return () => window.removeEventListener('error', onError, true)
  }, [])
  return null
}
