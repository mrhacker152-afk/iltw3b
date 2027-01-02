'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { ChevronDown, ChevronUp, ClipboardList, Download } from 'lucide-react'
import { downloadExcel } from '@/components/RpExportTool'
import { calcScorecard, isHistoricalScorecardYear, scorecardAllowsNegativeRp, isAttendanceBlockKey, ATTENDANCE_BLOCK_RULES, MIN_RIDE_YEAR, HISTORICAL_EVENT_RULES } from '@/lib/scorecardPolicy'
import HistoricalScorecardFields from '@/components/HistoricalScorecardFields'

const FUTURE_YEARS_AHEAD = 10
const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })

function ruleHint(r, year, exempt = false, manualExempt = false) {
  if (manualExempt) return 'Exempted by admin: 0 RP for this event'
  if (exempt) return 'Exempt year: this event stays 0 RP; kilometres still count'
  if (isAttendanceBlockKey(r.key)) {
    const b = { ...r, ...ATTENDANCE_BLOCK_RULES[r.key] }
    if (b.flat) return `${b.pointsPerBlock} RP once ${b.minRequired} attendances are reached, ${b.penalty} if fewer than ${b.minRequired}`
    return `${b.pointsPerBlock} RP per ${b.blockSize} attendances (max ${b.maxCounted}), ${b.penalty} if fewer than ${b.minRequired}`
  }
  const penalty = scorecardAllowsNegativeRp(year) ? (r.penalty || 0) : 0
  if (r.mode === 'flat') return `${r.pointsEach} pts once you reach ${r.minRequired || 1}${penalty ? `, otherwise ${penalty}` : ''}`
  return `${r.pointsEach} pts each${r.maxCounted > 0 ? ` (max ${r.maxCounted})` : ''}${r.minRequired > 0 && penalty ? `, ${penalty} if fewer than ${r.minRequired}` : ''}`
}

function Breakdown({ rules, card, exempt = false }) {
  const c = calcScorecard(rules, card.counts || {}, card.km || {}, card.year, exempt, card.modes || undefined, card.exemptEvents || [])
  if (isHistoricalScorecardYear(card.year) && card.modes) {
    return (
      <div className="space-y-1 text-sm">
        {HISTORICAL_EVENT_RULES.map((row) => {
          const mode = card.modes[row.key] === 'riding' || card.modes[row.key] === 'attending' ? card.modes[row.key] : ''
          if (!mode) return null
          const pts = c.partsA[row.key] ?? c.partsB[row.key] ?? 0
          return (
            <div key={row.key} className="flex justify-between gap-2">
              <span className="text-gray-400">{row.name} <span className="text-gray-400">· {mode === 'riding' ? 'By Riding' : 'Just Attending'}{row.perKms ? ` · ${show(card.km?.[row.key] || 0)} km` : ''}{(card.exemptEvents || []).includes(row.key) ? ' · Exempted' : ''}</span></span>
              <span className={pts > 0 ? 'text-green-500' : 'text-gray-400'}>{show(pts)}</span>
            </div>
          )
        })}
        <div className="flex justify-between font-semibold pt-1 border-t border-zinc-800"><span>Total ride point</span><span className={c.total < 0 ? 'text-red-500' : 'text-green-500'}>{show(c.total)}</span></div>
      </div>
    )
  }
  return (
    <div className="space-y-1 text-sm">
      {rules.milestones.map((r) => (
        <div key={r.key} className="flex justify-between gap-2"><span className="text-gray-400">{r.name} <span className="text-gray-400">x {card.counts?.[r.key] || 0}{(card.exemptEvents || []).includes(r.key) ? ' · Exempted' : ''}</span></span><span className={c.partsA[r.key] < 0 ? 'text-red-500' : c.partsA[r.key] > 0 ? 'text-green-500' : 'text-gray-400'}>{show(c.partsA[r.key])}</span></div>
      ))}
      <div className="border-t border-zinc-800 my-1" />
      {rules.distance.map((d) => (
        <div key={d.key} className="flex justify-between gap-2"><span className="text-gray-400">{d.name} <span className="text-gray-400">{show(card.km?.[d.key] || 0)} km</span></span><span className="text-green-500">{show(c.partsB[d.key])}</span></div>
      ))}
      <div className="flex justify-between font-semibold pt-1 border-t border-zinc-800"><span>Total ride point</span><span className={c.total < 0 ? 'text-red-500' : 'text-green-500'}>{show(c.total)}</span></div>
    </div>
  )
}

export default function MemberScorecard({ token, onChanged }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [d, setD] = useState(null)
  const [counts, setCounts] = useState({})
  const [km, setKm] = useState({})
  const [modes, setModes] = useState({})
  const [exemptEvents, setExemptEvents] = useState([])
  const [editYear, setEditYear] = useState(null)
  const [prevYear, setPrevYear] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState({})

  const load = useCallback(async () => {
    const r = await fetch('/api/member/scorecard', { headers: H })
    if (r.ok) setD(await r.json())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])
  useEffect(() => { load() }, [load])

  if (!d) return null
  const subs = d.submissions || (d.submission ? [d.submission] : [])
  const subsByYear = Object.fromEntries(subs.map((s) => [s.year, s]))
  const cur = d.cards.find((c) => c.year === d.currentYear)
  const past = d.cards.filter((c) => c.year !== d.currentYear)
  const sub = subsByYear[d.currentYear] || d.submission
  const pending = sub?.status === 'pending'
  const prevRequests = subs.filter((s) => s.year !== d.currentYear)
  const editing = editYear !== null
  const activeYear = editing ? editYear : d.currentYear
  const yearOptions = []
  for (let y = d.currentYear + FUTURE_YEARS_AHEAD; y >= MIN_RIDE_YEAR; y--) {
    if (y !== d.currentYear) yearOptions.push(y)
  }
  const selectedPrevYear = Number(prevYear) || d.currentYear - 1
  const exemptYear = (y) => (d.exemptYears || []).includes(y) || !!(d.cards || []).find((c) => c.year === y)?.exempted
  const eventNameByKey = Object.fromEntries([...HISTORICAL_EVENT_RULES, ...(d.rules?.milestones || [])].map((row) => [row.key, row.name]))
  const manualExemptLabel = (list) => (list || []).map((key) => eventNameByKey[key]).filter(Boolean).join(', ')

  const startEdit = (year = d.currentYear) => {
    const targetYear = Number(year)
    const targetSub = subsByYear[targetYear]
    const targetCard = d.cards.find((c) => c.year === targetYear)
    const base = targetSub || targetCard
    const baseModes = base?.modes ? { ...base.modes } : {}
    if (isHistoricalScorecardYear(targetYear) && !base?.modes) {
      for (const row of HISTORICAL_EVENT_RULES) {
        if (row.attendance) continue
        if (row.perKms && Number(base?.km?.[row.key]) > 0) baseModes[row.key] = 'riding'
        else if (!row.perKms && Number(base?.counts?.[row.key]) > 0) baseModes[row.key] = 'attending'
      }
    }
    setCounts({ ...(base?.counts || {}) }); setKm({ ...(base?.km || {}) }); setModes(baseModes)
    setExemptEvents([...(base?.exemptEvents ?? targetCard?.exemptEvents ?? [])])
    setEditYear(targetYear)
  }
  const historical = isHistoricalScorecardYear(activeYear)
  const c = calcScorecard(d.rules, counts, km, activeYear, exemptYear(activeYear), historical ? modes : undefined, exemptEvents)

  const submit = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/member/scorecard', {
        method: 'POST', headers: H,
        body: JSON.stringify(historical ? { year: activeYear, counts, km, modes } : { year: activeYear, counts, km }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not submit')
      toast.success(j.message); setEditYear(null); load(); onChanged && onChanged()
    } catch (e) { toast.error(e.message) }
    setBusy(false)
  }

  const statusBadge = (status) => status === 'approved'
    ? <Badge className="bg-green-700">Approved</Badge>
    : status === 'rejected'
      ? <Badge className="bg-red-700">Rejected</Badge>
      : <Badge className="bg-yellow-700">Pending approval</Badge>

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader>
        <CardTitle className="text-lg flex flex-wrap items-center gap-2"><ClipboardList size={18} className="text-red-500" />My yearly scorecard
          <Badge className="bg-zinc-700">{show(d.rankPoints)} RP</Badge>
          <Button size="sm" variant="outline" className="border-zinc-700 ml-auto" onClick={async () => { try { await downloadExcel('/api/member/rp-export', token, 'RP-Sheet.xlsx'); toast.success('Excel downloaded') } catch (e) { toast.error(e.message) } }}>
            <Download size={14} className="mr-1" />My RP sheet (Excel)
          </Button>
        </CardTitle>
        <p className="text-xs text-gray-400">Your points for each ride year (1 Jan - 31 Dec) are worked out from your event counts and kilometres using the club&apos;s rules. You can fill in the current year or add points for another ride year (past or future); an admin, President or Secretary approves it before it counts.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* status banners */}
        {pending && <div className="p-3 rounded-lg bg-yellow-900/20 border border-yellow-700 text-sm">Waiting for approval: {d.currentYear} scorecard with <strong>{show(sub.total)}</strong> points. You can still change it.</div>}
        {sub?.status === 'rejected' && <div className="p-3 rounded-lg bg-red-900/20 border border-red-800 text-sm">Your last {d.currentYear} submission was not approved{sub.reviewedByName ? ` by ${sub.reviewedByName}` : ''}{sub.note ? `: ${sub.note}` : ''}. Please correct it and submit again.</div>}
        {sub?.status === 'approved' && <div className="p-3 rounded-lg bg-green-900/20 border border-green-800 text-sm">Your {d.currentYear} scorecard was approved{sub.reviewedByName ? ` by ${sub.reviewedByName}` : ''}.</div>}

        {/* current year */}
        {!editing && (
          <div className="rounded-lg bg-zinc-800/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="font-semibold">Ride year {d.currentYear}</p>
              <div className="flex items-center gap-2">
                {cur ? <Badge className="bg-green-700">{show(cur.total)} pts counted</Badge> : <Badge variant="outline" className="border-zinc-600 text-gray-400">Not entered yet</Badge>}
                <Button size="sm" onClick={() => startEdit(d.currentYear)} className="bg-red-600 hover:bg-red-700">{cur || pending ? 'Edit' : 'Fill in'}</Button>
              </div>
            </div>
            {exemptYear(d.currentYear) && <p className="text-xs text-green-300">Approved exemption for {d.currentYear}: events stay 0 RP; kilometres still count.</p>}
            {(cur?.exemptEvents || []).length > 0 && <p className="text-xs text-amber-300">Manually exempted: {manualExemptLabel(cur.exemptEvents)} (0 RP each). Kilometres still count.</p>}
            {cur && <Breakdown rules={d.rules} card={cur} exempt={exemptYear(d.currentYear)} />}
          </div>
        )}

        {/* add points for another year (past or future) */}
        {!editing && (
          <div className="rounded-lg bg-zinc-800/40 border border-zinc-800 p-4 space-y-3">
            <div>
              <p className="font-semibold">Add road points for another year</p>
              <p className="text-xs text-gray-400">Choose any ride year, past or future (for example 2027 or 2028), and fill in the RP sheet. The points are added after an admin, President or Secretary approves the request.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="previous-ride-year" className="sr-only">Ride year</label>
              <select
                id="previous-ride-year"
                value={selectedPrevYear}
                onChange={(e) => setPrevYear(e.target.value)}
                className="h-9 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
              >
                {yearOptions.map((y) => <option key={y} value={y}>Ride year {y}</option>)}
              </select>
              <Button size="sm" onClick={() => startEdit(selectedPrevYear)} className="bg-red-600 hover:bg-red-700">Add ride year</Button>
            </div>
          </div>
        )}

        {editing && (
          <div className="rounded-lg bg-zinc-800/50 p-4 space-y-4">
            <div>
              <p className="font-semibold">Ride year {activeYear} - enter your numbers</p>
              {activeYear !== d.currentYear && <p className="text-xs text-gray-400 mt-1">Ride year {activeYear} request: points are added to your total after approval by an admin, President or Secretary.</p>}
              {exemptYear(activeYear) && <p className="text-xs text-green-300 mt-1">Approved exemption for {activeYear}: events stay 0 RP; kilometres still count.</p>}
              {exemptEvents.length > 0 && <p className="text-xs text-amber-300 mt-1">Manually exempted: {manualExemptLabel(exemptEvents)} (0 RP each). Kilometres still count.</p>}
            </div>
            {historical ? (
              <>
                <p className="text-xs text-gray-400">For 2013–2024, pick By Riding or Just Attending for each event; charity rides and club meetings use the number attended (0.5 RP once 5 charity rides, 1 RP once 5 club meetings, no extra at 10; penalty below 5). Add kilometres for the three ride-distance rows.</p>
                <HistoricalScorecardFields year={activeYear} counts={counts} setCounts={setCounts} modes={modes} setModes={setModes} km={km} setKm={setKm} calc={c} exempt={exemptYear(activeYear)} exemptEvents={exemptEvents} />
              </>
            ) : (
              <>
                <div>
                  <div className="grid grid-cols-[1fr_4.5rem_4rem] gap-2 text-xs text-gray-400 px-1 mb-1"><span>MILESTONES</span><span className="text-center">X TIMES</span><span className="text-right">RP(a)</span></div>
                  {d.rules.milestones.map((r) => {
                    const isExempt = exemptEvents.includes(r.key)
                    return (
                      <div key={r.key} className="grid grid-cols-[1fr_4.5rem_4rem] gap-2 items-center py-1">
                        <div className="min-w-0"><p className="text-sm truncate">{r.name}</p><p className={`text-[11px] ${isExempt ? 'text-amber-300' : 'text-gray-400'}`}>{ruleHint(r, activeYear, exemptYear(activeYear), isExempt)}</p></div>
                        <Input type="number" min="0" step="1" value={counts[r.key] ?? ''} placeholder="0" disabled={isExempt} onChange={(e) => setCounts({ ...counts, [r.key]: e.target.value })} className="bg-zinc-900 border-zinc-700 h-9 text-center disabled:cursor-not-allowed disabled:opacity-50" />
                        <span className={`text-right text-sm font-semibold ${c.partsA[r.key] < 0 ? 'text-red-500' : c.partsA[r.key] > 0 ? 'text-green-500' : 'text-gray-400'}`}>{show(c.partsA[r.key])}</span>
                      </div>
                    )
                  })}
                </div>
                <div>
                  <div className="grid grid-cols-[1fr_6rem_4rem] gap-2 text-xs text-gray-400 px-1 mb-1"><span>DISTANCE CONQUERED</span><span className="text-center">TOTAL KM</span><span className="text-right">RP(b)</span></div>
                  {d.rules.distance.map((x) => (
                    <div key={x.key} className="grid grid-cols-[1fr_6rem_4rem] gap-2 items-center py-1">
                      <div className="min-w-0"><p className="text-sm truncate">{x.name}</p><p className="text-[11px] text-gray-400">{x.per5k} pts per 5000 km</p></div>
                      <Input type="number" min="0" step="1" value={km[x.key] ?? ''} placeholder="0" onChange={(e) => setKm({ ...km, [x.key]: e.target.value })} className="bg-zinc-900 border-zinc-700 h-9 text-center" />
                      <span className="text-right text-sm font-semibold text-green-500">{show(c.partsB[x.key])}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="flex justify-between p-3 rounded-lg bg-zinc-900"><span>Total ride point {activeYear}</span><strong className={c.total < 0 ? 'text-red-500' : 'text-green-500'}>{show(c.total)}</strong></div>
            <div className="flex gap-2">
              <Button onClick={submit} disabled={busy} className="flex-1 bg-green-700 hover:bg-green-800">{busy ? 'Submitting...' : 'Submit for approval'}</Button>
              <Button variant="outline" className="border-zinc-700" onClick={() => setEditYear(null)}>Cancel</Button>
            </div>
          </div>
        )}

        {/* other ride year requests */}
        {prevRequests.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Other ride year requests</p>
            {prevRequests.map((req) => (
              <div key={req.year} className="rounded-lg bg-zinc-800/30 border border-zinc-800 p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Ride year {req.year}</span>
                  {statusBadge(req.status)}
                  <Badge className="bg-zinc-700">{show(req.total)} pts</Badge>
                  {req.status === 'pending' && <Button size="sm" variant="outline" className="border-zinc-700 ml-auto" onClick={() => startEdit(req.year)}>Edit request</Button>}
                  {req.status === 'rejected' && <Button size="sm" variant="outline" className="border-zinc-700 ml-auto" onClick={() => startEdit(req.year)}>Correct and resubmit</Button>}
                </div>
                {req.status === 'rejected' && <p className="text-xs text-red-300">Not approved{req.reviewedByName ? ` by ${req.reviewedByName}` : ''}{req.note ? `: ${req.note}` : ''}</p>}
                {req.status === 'approved' && <p className="text-xs text-green-300">Approved{req.reviewedByName ? ` by ${req.reviewedByName}` : ''}; points added to your total.</p>}
                {req.status === 'pending' && <p className="text-xs text-yellow-300">Waiting for approval from an admin, President or Secretary.</p>}
              </div>
            ))}
          </div>
        )}

        {/* earlier years (read only) */}
        {past.map((card) => {
          const pastSub = subsByYear[card.year]
          return (
            <div key={card.year} className="rounded-lg bg-zinc-800/30 border border-zinc-800">
              <button type="button" className="w-full flex items-center justify-between p-3" onClick={() => setOpen({ ...open, [card.year]: !open[card.year] })}>
                <span className="font-medium">Ride year {card.year}</span>
                <span className="flex items-center gap-2">
                  {pastSub?.status === 'pending' && <Badge className="bg-yellow-700">Pending update</Badge>}
                  {(exemptYear(card.year) || card.exempted) && <Badge className="bg-green-700">Exempt</Badge>}
                  <Badge className="bg-zinc-700">{show(card.total)} pts</Badge>
                  {open[card.year] ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </span>
              </button>
              {open[card.year] && <div className="p-3 pt-0"><Breakdown rules={d.rules} card={card} exempt={exemptYear(card.year) || !!card.exempted} /></div>}
            </div>
          )
        })}
        {d.cards.length === 0 && !editing && prevRequests.length === 0 && <p className="text-xs text-gray-400">No scorecard has been entered for you yet.</p>}
      </CardContent>
    </Card>
  )
}
