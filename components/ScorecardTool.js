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
import { applyScorecardYearPolicy, MIN_RIDE_YEAR } from '@/lib/scorecardPolicy'

const r5 = (n) => Math.round(Number(n) * 100000) / 100000
const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })

// Same maths as the server (the server result is the one that is saved)
function calc(rules, counts, km, year, exempt = false) {
  let a = 0, b = 0
  const A = {}, B = {}
  if (exempt) {
    for (const r of rules.milestones) A[r.key] = 0
    for (const d of rules.distance) B[d.key] = 0
    return { A, B, a: 0, b: 0, total: 0 }
  }
  for (const r of rules.milestones) {
    const n = Math.min(Math.max(0, Math.floor(Number(counts[r.key]) || 0)), 1000)
    let p
    if (n < (r.minRequired || 0)) p = r.penalty || 0
    else if (r.mode === 'flat') p = n > 0 ? r.pointsEach : 0
    else p = (r.maxCounted > 0 ? Math.min(n, r.maxCounted) : n) * r.pointsEach
    p = applyScorecardYearPolicy(p, year)
    A[r.key] = r5(p); a += p
  }
  for (const d of rules.distance) {
    const p = ((Math.max(0, Number(km[d.key]) || 0)) / 5000) * d.per5k
    B[d.key] = r5(p); b += p
  }
  return { A, B, a: r5(a), b: r5(b), total: r5(a + b) }
}

export default function ScorecardTool({ token }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [year, setYear] = useState(new Date().getFullYear())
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
              {m.exempted && <Badge className="bg-green-700">Exempt: 0 RP (no award, no penalty)</Badge>}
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
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (member) { setCounts({ ...(member.card?.counts || {}) }); setKm({ ...(member.card?.km || {}) }) }
  }, [member])

  if (!member || !rules) return null
  const c = calc(rules, counts, km, year, !!member.exempted)
  const old = member.card?.total || 0
  const accumulated = Math.max(0, r5(member.rankPoints - old + c.total))

  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/scorecard/${member.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ year, counts, km }) })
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
          {member.exempted && <p className="text-xs text-green-300">Approved exemption for {year}: RP stays 0 (no award, no penalty).</p>}
          <div>
            <div className="grid grid-cols-[1fr_4.5rem_3.75rem] sm:grid-cols-[1fr_5rem_4.5rem] gap-2 text-xs text-gray-400 px-1 mb-1"><span>MILESTONES</span><span className="text-center">X TIMES</span><span className="text-right">RP(a)</span></div>
            {rules.milestones.map((r) => (
              <div key={r.key} className="grid grid-cols-[1fr_4.5rem_3.75rem] sm:grid-cols-[1fr_5rem_4.5rem] gap-2 items-center py-1">
                <span className="text-sm">{r.name}</span>
                <Input type="number" min="0" step="1" value={counts[r.key] ?? ''} placeholder="0" onChange={(e) => setCounts({ ...counts, [r.key]: e.target.value })} className="bg-zinc-800 border-zinc-700 h-9 text-center" />
                <span className={`text-right text-sm font-semibold ${c.A[r.key] < 0 ? 'text-red-500' : c.A[r.key] > 0 ? 'text-green-500' : 'text-gray-400'}`}>{show(c.A[r.key])}</span>
              </div>
            ))}
          </div>
          <div>
            <div className="grid grid-cols-[1fr_6rem_3.75rem] sm:grid-cols-[1fr_7rem_4.5rem] gap-2 text-xs text-gray-400 px-1 mb-1"><span>DISTANCE CONQUERED</span><span className="text-center">TOTAL KM</span><span className="text-right">RP(b)</span></div>
            {rules.distance.map((d) => (
              <div key={d.key} className="grid grid-cols-[1fr_6rem_3.75rem] sm:grid-cols-[1fr_7rem_4.5rem] gap-2 items-center py-1">
                <span className="text-sm">{d.name}</span>
                <Input type="number" min="0" step="1" value={km[d.key] ?? ''} placeholder="0" onChange={(e) => setKm({ ...km, [d.key]: e.target.value })} className="bg-zinc-800 border-zinc-700 h-9 text-center" />
                <span className="text-right text-sm font-semibold text-green-500">{show(c.B[d.key])}</span>
              </div>
            ))}
          </div>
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
      <p className="text-xs text-gray-400">&quot;Per event&quot; = points x number of events (up to the max counted). &quot;Flat&quot; = one fixed amount when the minimum is reached. Below the minimum the penalty applies, except for ride years 2013–2024 where negative RP is not applied. Saved scorecards keep their points; only new saves use changed rules.</p>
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
