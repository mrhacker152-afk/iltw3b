'use client'

import { Input } from '@/components/ui/input'
import { HISTORICAL_EVENT_RULES } from '@/lib/scorecardPolicy'

const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })

export default function HistoricalScorecardFields({ counts, setCounts, modes, setModes, km, setKm, calc, exempt = false }) {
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
      {exempt && <p className="px-3 py-2 text-xs text-green-300 border-t border-zinc-800">Exempt year: RP stays 0 (no award, no penalty).</p>}
      {HISTORICAL_EVENT_RULES.map((row) => {
        const mode = modes?.[row.key] === 'riding' || modes?.[row.key] === 'attending' ? modes[row.key] : ''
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
              <p className="text-sm font-medium leading-tight">{row.name}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{rate}</p>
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
                  onChange={(e) => setCounts({ ...(counts || {}), [row.key]: e.target.value })}
                  className="bg-zinc-900 border-zinc-700 h-9 text-center"
                />
              </div>
            ) : (
            <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={mode === 'riding'}
                  onClick={() => toggle(row.key, 'riding')}
                  className={`h-8 px-2.5 rounded-md border text-xs font-medium transition-colors ${mode === 'riding' ? 'bg-amber-500 border-amber-400 text-black' : 'bg-zinc-900 border-zinc-700 text-gray-300 hover:border-zinc-500'}`}
                >
                  By Riding {mode === 'riding' ? 'Y' : 'N'}
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'attending'}
                  onClick={() => toggle(row.key, 'attending')}
                  className={`h-8 px-2.5 rounded-md border text-xs font-medium transition-colors ${mode === 'attending' ? 'bg-sky-500 border-sky-400 text-black' : 'bg-zinc-900 border-zinc-700 text-gray-300 hover:border-zinc-500'}`}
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
