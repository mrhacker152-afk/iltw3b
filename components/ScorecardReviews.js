'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CheckCircle, XCircle, ClipboardCheck } from 'lucide-react'
import { HISTORICAL_EVENT_RULES, isHistoricalScorecardYear } from '@/lib/scorecardPolicy'

const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })

export default function ScorecardReviews({ token, title = true, onChanged }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    const r = await fetch('/api/scorecard-review/pending', { headers: H })
    if (r.ok) setData(await r.json())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])
  useEffect(() => { load() }, [load])

  const act = async (sub, action) => {
    let body = {}
    if (action === 'reject') {
      const note = window.prompt('Reason for rejecting (the member will see this):', '')
      if (note === null) return
      body = { note }
    }
    setBusy(sub.id)
    try {
      const r = await fetch(`/api/scorecard-review/${sub.id}/${action}`, { method: 'POST', headers: H, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Failed')
      toast.success(j.message); await load(); onChanged && onChanged()
    } catch (e) { toast.error(e.message) }
    setBusy('')
  }

  if (!data) return title ? <p className="text-gray-400">Loading...</p> : null
  const rules = data.rules
  const subs = data.submissions

  return (
    <div className="space-y-4">
      {title && (
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Scorecard Approvals</h1>
          <p className="text-gray-400">Members submit counts and kilometres for the current year, a previous year or a future ride year. Admins, the President and the Secretary can approve; approving adds the points to RP and updates the rank.</p>
        </div>
      )}
      {subs.length === 0 && <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-6 text-center text-gray-400"><CheckCircle className="inline mr-1 text-green-500" size={16} />No scorecards are waiting for approval.</CardContent></Card>}
      {subs.map((s) => (
        <Card key={s.id} className="bg-zinc-900/50 border-zinc-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex flex-wrap items-center gap-2">
              <ClipboardCheck size={16} className="text-yellow-500" />{s.member.name}
              <span className="text-gray-400 text-sm font-normal">{s.member.position || 'Member'} · {s.member.rank || 'No rank'} · {show(s.member.rankPoints)} RP</span>
              <Badge className="bg-red-600 ml-auto">Ride year {s.year}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {isHistoricalScorecardYear(s.year) && s.modes ? HISTORICAL_EVENT_RULES.map((row) => {
                if (row.attendance) {
                  const pts = s.partsA[row.key] ?? 0
                  return (
                    <div key={row.key} className="flex justify-between gap-2">
                      <span className="text-gray-400">{row.name} · {show(s.counts?.[row.key] || 0)} attended</span>
                      <span className={pts < 0 ? 'text-red-500' : pts > 0 ? 'text-green-500' : 'text-gray-400'}>{show(pts)}</span>
                    </div>
                  )
                }
                const mode = s.modes[row.key] === 'riding' || s.modes[row.key] === 'attending' ? s.modes[row.key] : ''
                if (!mode) return null
                const pts = s.partsA[row.key] ?? s.partsB[row.key] ?? 0
                return (
                  <div key={row.key} className="flex justify-between gap-2">
                    <span className="text-gray-400">{row.name} · {mode === 'riding' ? 'By Riding' : 'Just Attending'}{row.perKms ? ` · ${show(s.km?.[row.key] || 0)} km` : ''}</span>
                    <span className={pts < 0 ? 'text-red-500' : pts > 0 ? 'text-green-500' : 'text-gray-400'}>{show(pts)}</span>
                  </div>
                )
              }) : (
                <>
                  {rules.milestones.map((r) => (
                    <div key={r.key} className="flex justify-between"><span className="text-gray-400">{r.name} x {s.counts?.[r.key] || 0}</span><span className={s.partsA[r.key] < 0 ? 'text-red-500' : s.partsA[r.key] > 0 ? 'text-green-500' : 'text-gray-400'}>{show(s.partsA[r.key])}</span></div>
                  ))}
                  {rules.distance.map((d) => (
                    <div key={d.key} className="flex justify-between"><span className="text-gray-400">{d.name}: {show(s.km?.[d.key] || 0)} km</span><span className="text-green-500">{show(s.partsB[d.key])}</span></div>
                  ))}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-zinc-800/60">
              <span className="text-sm">Total ride point <strong className={s.total < 0 ? 'text-red-500' : 'text-green-500'}>{show(s.total)}</strong>{s.previousTotal !== null ? <span className="text-gray-400"> (previously counted {show(s.previousTotal)})</span> : <span className="text-gray-400"> (new)</span>}</span>
              <span className="text-xs text-gray-400">Submitted {new Date(s.submittedAt).toLocaleDateString()}</span>
            </div>
            {s.own ? <p className="text-xs text-yellow-500">This is your own scorecard, another reviewer must approve it.</p> : (
              <div className="flex gap-2">
                <Button onClick={() => act(s, 'approve')} disabled={busy === s.id} className="flex-1 bg-green-700 hover:bg-green-800"><CheckCircle size={15} className="mr-1" />Approve and add points</Button>
                <Button variant="outline" onClick={() => act(s, 'reject')} disabled={busy === s.id} className="border-red-800 text-red-400"><XCircle size={15} className="mr-1" />Reject</Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
