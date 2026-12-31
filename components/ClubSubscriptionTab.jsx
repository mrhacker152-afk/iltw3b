'use client'

import { useEffect, useMemo, useState, useCallback } from 'react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const COLOR = {
  paid: 'bg-green-600/80 border-green-500',
  late: 'bg-yellow-600/80 border-yellow-500',
  overdue: 'bg-red-600/80 border-red-500',
  exempt: 'bg-blue-600/70 border-blue-500',
  upcoming: 'bg-zinc-800 border-zinc-700 text-gray-400',
  untracked: 'bg-zinc-900 border-zinc-800 text-gray-400',
}
const STATUS = {
  pending: ['bg-yellow-700', 'Waiting for Treasurer'],
  approved: ['bg-green-700', 'Approved'],
  rejected: ['bg-zinc-700', 'Rejected'],
}
const today = () => new Date().toISOString().slice(0, 10)

export default function ClubSubscriptionTab({ token }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [d, setD] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sel, setSel] = useState([])
  const [utr, setUtr] = useState('')
  const [paidOn, setPaidOn] = useState(today())
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch(`/api/member/subscription?year=${year}`, { headers: { Authorization: `Bearer ${token}` } })
    if (r.ok) setD(await r.json())
    setLoading(false)
  }, [token, year])

  useEffect(() => { setLoading(true); setSel([]); load() }, [load])

  const curMonth = today().slice(0, 7)
  const pendingMonths = useMemo(() => new Set((d?.claims || []).filter((c) => c.status === 'pending').map((c) => c.month)), [d])
  const selectable = useMemo(() => (d?.grid || []).filter((c) => (c.status === 'overdue' || c.status === 'upcoming') && c.month <= curMonth && !pendingMonths.has(c.month)).map((c) => c.month), [d, curMonth, pendingMonths])
  const claimsForYear = (d?.claims || []).filter((c) => String(c.month).startsWith(String(year)))

  const years = []
  const startYear = Number(String(d?.trackFrom || `${now.getFullYear()}-01`).slice(0, 4))
  for (let y = Math.min(startYear, now.getFullYear()); y <= now.getFullYear(); y++) years.push(y)

  const toggle = (m) => setSel((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]))

  const submit = async (e) => {
    e.preventDefault()
    if (!sel.length) return toast.error('Select the month(s) you paid')
    setBusy(true)
    try {
      const r = await fetch('/api/member/subscription/claims', { method: 'POST', headers: H, body: JSON.stringify({ months: sel, utr, paidOn, amount, note }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not submit')
      toast.success(j.message)
      setSel([]); setUtr(''); setNote(''); setAmount(''); setPaidOn(today())
      load()
    } catch (err) { toast.error(err.message || 'Could not submit') }
    setBusy(false)
  }

  const cancel = async (id) => {
    setBusy(true)
    try {
      const r = await fetch(`/api/member/subscription/claims/${id}`, { method: 'DELETE', headers: H })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not cancel')
      toast.success(j.message || 'Cancelled'); load()
    } catch (err) { toast.error(err.message || 'Could not cancel') }
    setBusy(false)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Club Subscription</h1>
          <p className="text-gray-400">Mark the months you paid with the UTR ID. The Treasurer verifies each payment and Road Points are awarded on approval.</p>
        </div>
        {d && (
          <div className="flex gap-2 flex-wrap">
            {years.map((y) => (
              <Button key={y} size="sm" variant={y === year ? 'default' : 'outline'} className={y === year ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setYear(y)}>{y}</Button>
            ))}
          </div>
        )}
      </div>

      {loading && !d && <p className="text-gray-400">Loading...</p>}
      {d && !d.tracked && <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4 text-gray-400">Club subscription is not tracked for inactive members.</CardContent></Card>}

      {d && d.tracked && (
        <>
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-lg flex flex-wrap items-center gap-2">Club subscription - {d.year}
                {d.pendingCount > 0 ? <Badge className="bg-red-600">{d.pendingCount} month(s) pending</Badge> : <Badge className="bg-green-700">Up to date</Badge>}
                {d.onTimeAwarded && <Badge className="bg-yellow-700">+1 on-time point earned</Badge>}
                {d.frozen && <Badge className="bg-purple-700">Road Points frozen</Badge>}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                {d.grid.map((c) => (
                  <div key={c.month} className={`rounded border text-center text-xs py-1.5 ${COLOR[c.status]}`} title={c.status}>{MN[Number(c.month.slice(5)) - 1]}</div>
                ))}
              </div>
              <p className="text-xs text-gray-400">
                Pay by day {d.dueDay} of each month. Paying every month on time earns 1 Road Point for the year.
                {d.monthlyAmount > 0 ? ` Monthly amount: ${d.monthlyAmount}.` : ''}
                {d.pendingCount > 0 && d.tier ? ` Penalty applies: ${d.tier.demote ? 'demotion' : `${d.tier.points} pts`}.` : ''}
                {d.pendingCount > 0 && !d.tier && d.monthsToNextTier > 0 ? ` A penalty starts after ${d.monthsToNextTier} more pending month(s).` : ''}
              </p>
            </CardContent>
          </Card>

          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardHeader><CardTitle className="text-lg">Mark your paid months</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <div>
                  <Label>Months paid</Label>
                  {selectable.length === 0 ? (
                    <p className="text-sm text-gray-400 mt-2">No unpaid months left to mark for {year}.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {selectable.map((m) => (
                        <button key={m} type="button" onClick={() => toggle(m)} aria-pressed={sel.includes(m)}
                          className={`px-3 py-2 rounded-md border text-sm transition-colors ${sel.includes(m) ? 'bg-red-600 border-red-500 text-white' : 'bg-zinc-800 border-zinc-700 text-gray-300 hover:border-red-500'}`}>
                          {MN[Number(m.slice(5)) - 1]} {m.slice(0, 4)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="cs-utr">UTR / Transaction ID *</Label>
                    <Input id="cs-utr" value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="e.g. 123456789012" maxLength={30} required className="bg-zinc-800 border-zinc-700 mt-1" />
                  </div>
                  <div>
                    <Label htmlFor="cs-date">Payment date *</Label>
                    <Input id="cs-date" type="date" value={paidOn} max={today()} onChange={(e) => setPaidOn(e.target.value)} required className="bg-zinc-800 border-zinc-700 mt-1" />
                  </div>
                  <div>
                    <Label htmlFor="cs-amount">Amount (optional)</Label>
                    <Input id="cs-amount" type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={d.monthlyAmount ? String(d.monthlyAmount) : ''} className="bg-zinc-800 border-zinc-700 mt-1" />
                  </div>
                  <div>
                    <Label htmlFor="cs-note">Note (optional)</Label>
                    <Input id="cs-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. UPI to Treasurer" className="bg-zinc-800 border-zinc-700 mt-1" />
                  </div>
                </div>
                <Button type="submit" disabled={busy || !sel.length} className="bg-red-600 hover:bg-red-700">{busy ? 'Submitting...' : 'Submit for Treasurer review'}</Button>
              </form>
            </CardContent>
          </Card>

          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardHeader><CardTitle className="text-lg">My payment requests - {year}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {claimsForYear.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-800/60 flex-wrap">
                  <div className="min-w-0">
                    <p className="font-medium text-sm">{MN[Number(c.month.slice(5)) - 1]} {c.month.slice(0, 4)} <span className="text-gray-400 font-normal">· UTR {c.utr}</span></p>
                    <p className="text-xs text-gray-400">Paid on {c.paidOn}{c.amount > 0 ? ` · ${c.amount}` : ''}{c.reviewedByName ? ` · reviewed by ${c.reviewedByName}` : ''}{c.rejectReason ? ` · ${c.rejectReason}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={STATUS[c.status]?.[0] || 'bg-zinc-700'}>{STATUS[c.status]?.[1] || c.status}</Badge>
                    {c.status === 'pending' && <Button size="sm" variant="outline" disabled={busy} onClick={() => cancel(c.id)} className="border-zinc-700">Cancel</Button>}
                  </div>
                </div>
              ))}
              {claimsForYear.length === 0 && <p className="text-center text-gray-400 py-4 text-sm">No payment requests yet for {year}.</p>}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
