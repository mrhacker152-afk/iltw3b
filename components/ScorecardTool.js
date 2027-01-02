'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import ScorecardReviews from '@/components/ScorecardReviews'
import { Search, Trash2, ChevronDown, ChevronUp } from 'lucide-react'
import { calcScorecard, isHistoricalScorecardYear, MIN_RIDE_YEAR, HISTORICAL_EVENT_RULES } from '@/lib/scorecardPolicy'
import HistoricalScorecardFields from '@/components/HistoricalScorecardFields'
import EventExemptButton from '@/components/EventExemptButton'
import { clubYear } from '@/lib/clubDate'

const r5 = (n) => Math.round(Number(n) * 100000) / 100000
const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })

export default function ScorecardTool({ token }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [year, setYear] = useState(clubYear())
  const [data, setData] = useState(null)
  const [search, setSearch] = useState('')
  const [edit, setEdit] = useState(null)
  const [showRules, setShowRules] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/scorecard?year=${year}`, { headers: H })
    if (r.ok) setData(await r.json())
    else toast.error('Could not load scorecards')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, year])
  useEffect(() => { load() }, [load])

  const list = (data?.members || []).filter((m) => `${m.name} ${m.roadName}`.toLowerCase().includes(search.toLowerCase()))
  const done = (data?.members || []).filter((m) => m.card).length

  return (
    <div className="space-y-5">
      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-5 space-y-3">
          <p className="text-sm text-gray-400">
            Enter each member&apos;s event counts and kilometres for one ride year (1 Jan - 31 Dec). The points for that year are worked out with the same rules as your Google Sheet and added to the member&apos;s Total Accumulated RP, and their rank and badge update. Every year has its own fields and its own points; saving a year again only adds the difference.
          </p>
          <p className="text-xs text-yellow-500">Use this OR the event/attendance award tools for the same year, not both, or points will be counted twice.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Label className="mr-1">Ride year</Label>
            <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => setYear(year - 1)} disabled={year <= MIN_RIDE_YEAR}>{year - 1}</Button>
            <Badge className="bg-red-600 text-base px-3">{year}</Badge>
            <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => setYear(year + 1)}>{year + 1}</Button>
            {data && <span className="text-sm text-gray-400 ml-2">{done} of {data.members.length} members entered</span>}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <p className="text-sm font-semibold">Member submissions waiting for approval (current, previous and future ride years)</p>
        <ScorecardReviews token={token} title={false} onChanged={load} />
      </div>

      <div className="relative sm:w-80">
        <Search size={16} className="absolute left-3 top-3 text-gray-400" />
        <Input placeholder="Search member..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 bg-zinc-900 border-zinc-700" />
      </div>

      <div className="space-y-2">
        {!data && <p className="text-gray-400">Loading...</p>}
        {list.map((m) => (
          <button key={m.id} type="button" onClick={() => setEdit(m)} className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 hover:border-red-600/60 transition-colors">
            <div className="min-w-0">
              <p className="font-medium break-words">{m.name}{m.roadName ? <span className="text-gray-400 text-sm"> · {m.roadName}</span> : null}</p>
              <p className="text-xs text-gray-400">{m.position || 'Member'}{m.status ? ` · ${m.status}` : ''}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end text-sm">
              {m.exempted && <Badge className="bg-green-700">Exempt year: events 0 RP, km counts</Badge>}
              {m.card ? <Badge className="bg-green-700">{year}: {show(m.card.total)} pts</Badge> : <Badge variant="outline" className="border-zinc-600 text-gray-400">{year}: not entered</Badge>}
              <span className="text-gray-300"><strong className="text-red-400">{show(m.rankPoints)}</strong> RP</span>
              <Badge className="bg-zinc-700">{m.rank || 'No rank'}</Badge>
            </div>
          </button>
        ))}
        {data && list.length === 0 && <p className="text-center text-gray-400 py-8">No members found.</p>}
      </div>

      {data && (
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader className="cursor-pointer" onClick={() => setShowRules(!showRules)}>
            <CardTitle className="text-base flex items-center justify-between">Scoring rules (copied from the sheet, editable){showRules ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</CardTitle>
          </CardHeader>
          {showRules && <CardContent><RulesEditor H={H} rules={data.rules} onSaved={load} /></CardContent>}
        </Card>
      )}

      <CardDialog H={H} member={edit} year={year} rules={data?.rules} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />
    </div>
  )
}

export function CardDialog({ H, member, year, rules, onClose, onSaved, inline }) {
  const [counts, setCounts] = useState({})
  const [km, setKm] = useState({})
  const [modes, setModes] = useState({})
  const [exemptEvents, setExemptEvents] = useState([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (member) {
      const baseModes = member.card?.modes ? { ...member.card.modes } : {}
      if (isHistoricalScorecardYear(year) && !member.card?.modes) {
        for (const row of HISTORICAL_EVENT_RULES) {
          if (row.attendance) continue
          if (row.perKms && Number(member.card?.km?.[row.key]) > 0) baseModes[row.key] = 'riding'
          else if (!row.perKms && Number(member.card?.counts?.[row.key]) > 0) baseModes[row.key] = 'attending'
        }
      }
      setCounts({ ...(member.card?.counts || {}) }); setKm({ ...(member.card?.km || {}) }); setModes(baseModes)
      setExemptEvents([...(member.card?.exemptEvents || [])])
    }
  }, [member, year])

  if (!member || !rules) return null
  const historical = isHistoricalScorecardYear(year)
  const c = calcScorecard(rules, counts, km, year, !!member.exempted, historical ? modes : undefined, exemptEvents)
  const old = member.card?.total || 0
  const accumulated = Math.max(0, r5(member.rankPoints - old + c.total))
  const eventRows = historical ? HISTORICAL_EVENT_RULES.filter((row) => !row.perKms) : rules.milestones
  const exemptNames = eventRows.filter((row) => exemptEvents.includes(row.key)).map((row) => row.name)
  const toggleExempt = (key) => setExemptEvents((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))

  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/scorecard/${member.id}`, {
        method: 'PUT', headers: H,
        body: JSON.stringify(historical ? { year, counts, km, modes, exemptEvents } : { year, counts, km, exemptEvents }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save')
      toast.success(j.message); onSaved()
    } catch (e) { toast.error(e.message) }
    setBusy(false)
  }
  const remove = async () => {
    if (!window.confirm(`Remove the ${year} scorecard of ${member.name} and take back ${show(old)} points?`)) return
    setBusy(true)
    const r = await fetch(`/api/admin/scorecard/${member.id}?year=${year}`, { method: 'DELETE', headers: H })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (r.ok) { toast.success(j.message); onSaved() } else toast.error(j.error || 'Failed')
  }

  const inner = (
        <div className="space-y-5">
          {member.exempted && <p className="text-xs text-green-300">Approved exemption for {year}: events stay 0 RP; kilometres still count.</p>}
          {exemptNames.length > 0 && <p className="text-xs text-amber-300">Manual exemptions: {exemptNames.join(', ')}. Those events give 0 RP; kilometres still count.</p>}
          {historical ? (
            <>
              <p className="text-xs text-gray-400">2013–2024 events are counted By Riding or Just Attending with separate rates; charity rides and club meetings use the number attended (0.5 RP once 5 charity rides, 1 RP once 5 club meetings, no extra at 10; penalty below 5). Add kilometres for the three ride-distance rows.</p>
              <HistoricalScorecardFields year={year} counts={counts} setCounts={setCounts} modes={modes} setModes={setModes} km={km} setKm={setKm} calc={c} exempt={!!member.exempted} exemptEvents={exemptEvents} onToggleExempt={toggleExempt} />
            </>
          ) : (
            <>
              <div>
                <div className="grid grid-cols-[minmax(0,1fr)_4.25rem_2.75rem] sm:grid-cols-[minmax(0,1fr)_5rem_4.5rem] gap-2 text-xs text-gray-400 px-1 mb-1"><span>MILESTONES</span><span className="text-center">X TIMES</span><span className="text-right">RP(a)</span></div>
                {rules.milestones.map((r) => {
                  const isExempt = exemptEvents.includes(r.key)
                  return (
                    <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_4.25rem_2.75rem] sm:grid-cols-[minmax(0,1fr)_5rem_4.5rem] gap-2 items-center py-1">
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <span className="min-w-0 text-sm leading-tight">{r.name}</span>
                        <EventExemptButton eventName={r.name} year={year} exempt={isExempt} onToggle={() => toggleExempt(r.key)} />
                      </div>
                      <Input type="number" min="0" step="1" aria-label={`${r.name} count`} value={counts[r.key] ?? ''} placeholder="0" disabled={isExempt} onChange={(e) => setCounts({ ...counts, [r.key]: e.target.value })} className="bg-zinc-800 border-zinc-700 h-9 text-center disabled:cursor-not-allowed disabled:opacity-50" />
                      <span className={`text-right text-sm font-semibold ${c.partsA[r.key] < 0 ? 'text-red-500' : c.partsA[r.key] > 0 ? 'text-green-500' : 'text-gray-400'}`}>{show(c.partsA[r.key])}</span>
                    </div>
                  )
                })}
              </div>
              <div>
                <div className="grid grid-cols-[1fr_6rem_3.75rem] sm:grid-cols-[1fr_7rem_4.5rem] gap-2 text-xs text-gray-400 px-1 mb-1"><span>DISTANCE CONQUERED</span><span className="text-center">TOTAL KM</span><span className="text-right">RP(b)</span></div>
                {rules.distance.map((d) => (
                  <div key={d.key} className="grid grid-cols-[1fr_6rem_3.75rem] sm:grid-cols-[1fr_7rem_4.5rem] gap-2 items-center py-1">
                    <span className="text-sm">{d.name}</span>
                    <Input type="number" min="0" step="1" aria-label={`${d.name} km`} value={km[d.key] ?? ''} placeholder="0" onChange={(e) => setKm({ ...km, [d.key]: e.target.value })} className="bg-zinc-800 border-zinc-700 h-9 text-center" />
                    <span className="text-right text-sm font-semibold text-green-500">{show(c.partsB[d.key])}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="rounded-lg bg-zinc-800/70 p-3 space-y-1 text-sm">
            <div className="flex justify-between"><span>Total ride point {year}</span><strong className={c.total < 0 ? 'text-red-500' : 'text-green-500'}>{show(c.total)}</strong></div>
            <div className="flex justify-between text-gray-400"><span>Current Total Accumulated RP</span><span>{show(member.rankPoints)}</span></div>
            <div className="flex justify-between"><span>Total Accumulated RP after saving</span><strong className="text-yellow-400">{show(accumulated)}</strong></div>
            {member.card && <p className="text-xs text-gray-400">This year was saved before ({show(old)}). Only the difference is added.</p>}
          </div>
          <div className="flex gap-2">
            <Button onClick={save} disabled={busy} className="flex-1 bg-green-700 hover:bg-green-800">{busy ? 'Saving...' : `Save ${year} points and update rank`}</Button>
            {member.card && <Button variant="outline" onClick={remove} disabled={busy} className="border-red-800 text-red-400" aria-label="Remove year"><Trash2 size={16} /></Button>}
          </div>
        </div>
  )
  if (inline) return inner
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-zinc-900 border-zinc-800 max-w-xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{member.name} - Ride Year {year}</DialogTitle></DialogHeader>
        {inner}
      </DialogContent>
    </Dialog>
  )
}

function RulesEditor({ H, rules, onSaved }) {
  const [r, setR] = useState(JSON.parse(JSON.stringify(rules)))
  const [busy, setBusy] = useState(false)
  const upM = (key, field, val) => setR({ ...r, milestones: r.milestones.map((m) => (m.key === key ? { ...m, [field]: val } : m)) })
  const upD = (key, val) => setR({ ...r, distance: r.distance.map((d) => (d.key === key ? { ...d, per5k: val } : d)) })
  const save = async () => {
    setBusy(true)
    const res = await fetch('/api/admin/scorecard/rules', { method: 'PUT', headers: H, body: JSON.stringify(r) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (res.ok) { toast.success(j.message); onSaved() } else toast.error(j.error || 'Failed')
  }
  const reset = async () => {
    if (!window.confirm('Reset all scoring rules to the sheet values?')) return
    const res = await fetch('/api/admin/scorecard/rules/reset', { method: 'POST', headers: H })
    if (res.ok) { toast.success('Reset'); onSaved() }
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-400">&quot;Per event&quot; = points x number of events (up to the max counted). &quot;Flat&quot; = one fixed amount when the minimum is reached. Below the minimum the penalty applies, except for ride years 2013–2024 where negative RP is not applied. ILT Charity / Club Rides score a flat 0.5 RP once 5 attendances are reached and Club Meeting Attendance a flat 1 RP once 5 attendances are reached (10 still gives the same), with their penalty below 5. Saved scorecards keep their points; only new saves use changed rules.</p>
      <div className="hidden sm:grid grid-cols-[1.6fr_6rem_5rem_5rem_5rem_5rem] gap-2 text-xs text-gray-400"><span>Milestone</span><span>Type</span><span>Points</span><span>Minimum</span><span>Penalty</span><span>Max counted</span></div>
      {r.milestones.map((m) => (
        <div key={m.key} className="grid grid-cols-2 sm:grid-cols-[1.6fr_6rem_5rem_5rem_5rem_5rem] gap-2 items-center p-2 sm:p-0 rounded bg-zinc-800/40 sm:bg-transparent">
          <span className="text-sm col-span-2 sm:col-span-1">{m.name}</span>
          <select value={m.mode} onChange={(e) => upM(m.key, 'mode', e.target.value)} className="h-9 rounded-md bg-zinc-800 border border-zinc-700 text-sm px-2"><option value="each">Per event</option><option value="flat">Flat</option></select>
          <Input type="number" step="0.01" value={m.pointsEach} onChange={(e) => upM(m.key, 'pointsEach', e.target.value)} className="bg-zinc-800 border-zinc-700 h-9" />
          <Input type="number" step="1" min="0" value={m.minRequired} onChange={(e) => upM(m.key, 'minRequired', e.target.value)} className="bg-zinc-800 border-zinc-700 h-9" />
          <Input type="number" step="0.01" value={m.penalty} onChange={(e) => upM(m.key, 'penalty', e.target.value)} className="bg-zinc-800 border-zinc-700 h-9" />
          <Input type="number" step="1" min="0" value={m.maxCounted} onChange={(e) => upM(m.key, 'maxCounted', e.target.value)} className="bg-zinc-800 border-zinc-700 h-9" />
        </div>
      ))}
      <div className="pt-2 border-t border-zinc-800 space-y-2">
        {r.distance.map((d) => (
          <div key={d.key} className="flex items-center justify-between gap-3 text-sm">
            <span>{d.name}</span>
            <Input type="number" step="0.01" value={d.per5k} onChange={(e) => upD(d.key, e.target.value)} className="bg-zinc-800 border-zinc-700 h-9 w-24" />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between p-3 rounded-lg bg-zinc-800/60">
        <div><p className="font-medium text-sm">President and Secretary can review member scorecards</p><p className="text-xs text-gray-400">They get a Scorecard Approvals tab in the member portal, next to the admins. They cannot approve their own.</p></div>
        <Switch checked={r.reviewersEnabled !== false} onCheckedChange={(v) => setR({ ...r, reviewersEnabled: v })} />
      </div>
      <div className="flex gap-2">
        <Button onClick={save} disabled={busy} className="bg-red-600 hover:bg-red-700">Save rules</Button>
        <Button variant="outline" className="border-zinc-700" onClick={reset}>Reset to sheet values</Button>
      </div>
    </div>
  )
}
