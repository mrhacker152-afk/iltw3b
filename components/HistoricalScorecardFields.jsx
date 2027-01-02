'use client'

import { Input } from '@/components/ui/input'
import EventExemptButton from '@/components/EventExemptButton'
import { HISTORICAL_EVENT_RULES } from '@/lib/scorecardPolicy'

const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })

export default function HistoricalScorecardFields({ year, counts, setCounts, modes, setModes, km, setKm, calc, exempt = false, exemptEvents = [], onToggleExempt }) {
  const toggle = (key, mode) => {
    const next = { ...(modes || {}) }
    if (next[key] === mode) delete next[key]
    else next[key] = mode
    setModes(next)
  }

  return (
    <div className="rounded-lg border border-zinc-800 overflow-hidden">
      <div className="hidden md:grid grid-cols-[minmax(0,1fr)_13rem_6.5rem_4.5rem] gap-2 px-3 py-2 text-[11px] uppercase tracking-wide text-gray-400 bg-zinc-900/70">
        <span>Events</span><span>By Riding / Just Attending</span><span className="text-center">KMS</span><span className="text-right">RP&apos;s</span>
      </div>
      {exempt && <p className="px-3 py-2 text-xs text-green-300 border-t border-zinc-800">Exempt year: events stay 0 RP; kilometres still count.</p>}
      {onToggleExempt && <p className="px-3 py-2 text-xs text-gray-400 border-t border-zinc-800">Exempt beside an event sets only that event to 0 RP. Kilometre rows are never manually exempted.</p>}
      {HISTORICAL_EVENT_RULES.map((row) => {
        const mode = modes?.[row.key] === 'riding' || modes?.[row.key] === 'attending' ? modes[row.key] : ''
        const isExempt = !row.perKms && exemptEvents.includes(row.key)
        const pts = calc?.partsA?.[row.key] ?? calc?.partsB?.[row.key] ?? 0
        const rate = row.attendance
          ? row.flat
            ? `${row.pointsPerBlock} RP once ${row.minRequired} attendances are reached, ${row.penalty} if fewer than ${row.minRequired}`
            : `${row.pointsPerBlock} RP per ${row.blockSize} attendances (max ${row.maxCounted}), ${row.penalty} if fewer than ${row.minRequired}`
          : row.perKms
            ? `By riding ${row.riding} RP / ${row.perKms / 1000}K km · Just attending ${row.attending} RP / ${row.perKms / 1000}K km`
            : `By riding ${row.riding} RP · Just attending ${row.attending} RP`
        return (
          <div key={row.key} className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_13rem_6.5rem_4.5rem] gap-2 md:items-center px-3 py-2 border-t border-zinc-800">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-sm font-medium leading-tight">{row.name}</p>
                {!row.perKms && onToggleExempt && <EventExemptButton eventName={row.name} year={year} exempt={isExempt} onToggle={() => onToggleExempt(row.key)} />}
              </div>
              <p className="text-[11px] text-gray-400 mt-0.5">{isExempt ? 'Exempted: 0 RP for this event.' : rate}</p>
            </div>
            {row.attendance ? (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-gray-400 md:hidden">Attended</span>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  aria-label={`${row.name} attendance count`}
                  value={counts?.[row.key] ?? ''}
                  placeholder="0"
                  disabled={isExempt}
                  onChange={(e) => setCounts({ ...(counts || {}), [row.key]: e.target.value })}
                  className="bg-zinc-900 border-zinc-700 h-9 text-center disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>
            ) : (
            <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={mode === 'riding'}
                  disabled={isExempt}
                  onClick={() => toggle(row.key, 'riding')}
                  className={`h-8 px-2.5 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${mode === 'riding' ? 'bg-amber-500 border-amber-400 text-black' : 'bg-zinc-900 border-zinc-700 text-gray-300 hover:border-zinc-500'}`}
                >
                  By Riding {mode === 'riding' ? 'Y' : 'N'}
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'attending'}
                  disabled={isExempt}
                  onClick={() => toggle(row.key, 'attending')}
                  className={`h-8 px-2.5 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${mode === 'attending' ? 'bg-sky-500 border-sky-400 text-black' : 'bg-zinc-900 border-zinc-700 text-gray-300 hover:border-zinc-500'}`}
                >
                  Just Attending {mode === 'attending' ? 'Y' : 'N'}
                </button>
            </div>
            )}
            <div className="flex items-center gap-2">
              {row.perKms ? (
                <>
                  <span className="md:hidden text-[11px] text-gray-400">KMS</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    aria-label={`${row.name} kilometres`}
                    value={km?.[row.key] ?? ''}
                    placeholder="0"
                    onChange={(e) => setKm({ ...(km || {}), [row.key]: e.target.value })}
                    className="bg-zinc-900 border-zinc-700 h-9 text-center"
                  />
                </>
              ) : <span className="hidden md:block text-center text-gray-500">—</span>}
            </div>
            <span className={`text-right text-sm font-semibold ${pts < 0 ? 'text-red-500' : pts > 0 ? 'text-green-500' : 'text-gray-400'}`}>{show(pts)}</span>
          </div>
        )
      })}
    </div>
  )
}
