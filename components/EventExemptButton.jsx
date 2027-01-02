'use client'

import { ShieldCheck, ShieldOff } from 'lucide-react'

export default function EventExemptButton({ eventName, year, exempt, onToggle, className = '' }) {
  const label = exempt ? 'Exempted' : 'Exempt'
  return (
    <button
      type="button"
      aria-pressed={exempt}
      aria-label={exempt ? `Remove exemption for ${eventName} in ${year}` : `Exempt ${eventName} in ${year} and set its RP to 0`}
      title={exempt ? 'Exempted: this event gives 0 RP. Click to count it again.' : 'Exempt this event: set its RP to 0'}
      onClick={onToggle}
      className={`inline-flex h-11 min-w-[5.25rem] shrink-0 items-center justify-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none sm:h-8 ${exempt ? 'border-amber-400 bg-amber-500 text-black hover:bg-amber-400' : 'border-zinc-700 bg-zinc-900 text-gray-300 hover:border-amber-500 hover:text-amber-300'} ${className}`}
    >
      {exempt ? <ShieldCheck size={14} aria-hidden="true" /> : <ShieldOff size={14} aria-hidden="true" />}
      {label}
    </button>
  )
}
