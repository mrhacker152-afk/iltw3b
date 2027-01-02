'use client'

import { useEffect, useState } from 'react'
import { Download, Share, Plus, X } from 'lucide-react'

function isStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  )
}

function isIosDevice() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/iphone|ipad|ipod/i.test(ua)) return true
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
}

export default function SaveAppButton({ className = '' }) {
  const [ready, setReady] = useState(false)
  const [installed, setInstalled] = useState(false)
  const [ios, setIos] = useState(false)
  const [promptEvent, setPromptEvent] = useState(null)
  const [showHelp, setShowHelp] = useState(false)

  useEffect(() => {
    if (isStandalone()) {
      setInstalled(true)
      return
    }
    const onIos = isIosDevice()
    setIos(onIos)
    setReady(true)

    const onBeforeInstall = (event) => {
      event.preventDefault()
      setPromptEvent(event)
    }
    const onInstalled = () => {
      setInstalled(true)
      setPromptEvent(null)
      setShowHelp(false)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  useEffect(() => {
    if (!showHelp) return
    const onKey = (event) => { if (event.key === 'Escape') setShowHelp(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showHelp])

  const handleClick = async () => {
    if (promptEvent) {
      try {
        promptEvent.prompt()
        const choice = await promptEvent.userChoice
        if (choice?.outcome === 'accepted') setInstalled(true)
      } catch (e) { /* prompt already used or blocked */ }
      setPromptEvent(null)
      return
    }
    setShowHelp(true)
  }

  if (!ready || installed) return null

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md border border-red-500/70 text-red-400 text-sm font-medium transition-colors hover:bg-red-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 active:bg-red-700 ${className}`}
        style={{ fontFamily: 'Oswald, sans-serif' }}
      >
        <Download size={16} aria-hidden="true" />
        Save App
      </button>

      {showHelp && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Save ILTMC to your home screen"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-950 text-white p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="text-lg font-bold tracking-wide" style={{ fontFamily: 'Oswald, sans-serif' }}>
                  Save ILTMC to your home screen
                </h2>
                <p className="text-sm text-gray-400 mt-1">
                  One tap from your home screen, full screen, no browser bar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                aria-label="Close"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-md text-gray-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <X size={20} />
              </button>
            </div>

            {ios ? (
              <ol className="space-y-4 text-sm">
                <li className="flex items-start gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-red-600 text-white text-xs font-bold shrink-0">1</span>
                  <span className="pt-1">
                    Tap the <Share size={15} className="inline mx-0.5 -mt-0.5 text-red-400" aria-label="Share" />{' '}
                    <strong>Share</strong> button in the Safari toolbar (bottom on iPhone, top on iPad).
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-red-600 text-white text-xs font-bold shrink-0">2</span>
                  <span className="pt-1">
                    Scroll down and tap <Plus size={15} className="inline mx-0.5 -mt-0.5 text-red-400" aria-label="Add" />{' '}
                    <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-red-600 text-white text-xs font-bold shrink-0">3</span>
                  <span className="pt-1">
                    Tap <strong>Add</strong>. The ILTMC icon appears on your home screen like any app.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-4 text-sm">
                <li className="flex items-start gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-red-600 text-white text-xs font-bold shrink-0">1</span>
                  <span className="pt-1">Open the browser menu (the <strong>⋮</strong> button, top right).</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-red-600 text-white text-xs font-bold shrink-0">2</span>
                  <span className="pt-1">
                    Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-red-600 text-white text-xs font-bold shrink-0">3</span>
                  <span className="pt-1">Confirm, and ILTMC opens from its own icon.</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="mt-5 w-full min-h-[44px] rounded-md bg-red-600 hover:bg-red-500 active:bg-red-700 text-white text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  )
}
