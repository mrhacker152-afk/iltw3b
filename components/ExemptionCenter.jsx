'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Shield, CheckCircle, XCircle, Clock, AlertTriangle, RefreshCw, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ROLE_LABELS = { admin: 'Admin', president: 'President', vice_president: 'Vice President', secretary: 'Secretary' }
const STATUS_LABELS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' }
const STATUS_STYLES = {
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  approved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  rejected: 'bg-red-500/15 text-red-300 border-red-500/30',
}

function monthIndex(value) {
  const [y, m] = String(value || '').split('-').map(Number)
  return Number.isFinite(y) && Number.isFinite(m) ? y * 12 + (m - 1) : null
}
function addMonths(value, delta) {
  const i = monthIndex(value)
  if (i == null) return ''
  const shifted = i + delta
  const y = Math.floor(shifted / 12)
  return `${y}-${String(((shifted % 12) + 12) % 12 + 1).padStart(2, '0')}`
}
function formatMonth(value) {
  const [y, m] = String(value || '').split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return '—'
  return `${MONTH_NAMES[m - 1]} ${y}`
}
function formatDate(value) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}
function StatusBadge({ status }) {
  return <Badge variant="outline" className={STATUS_STYLES[status] || 'border-zinc-700 text-gray-300'}>{STATUS_LABELS[status] || status}</Badge>
}

function RulesTable({ types }) {
  return (
    <Card className="bg-zinc-900/70 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-base text-white">Exemption rules</CardTitle>
        <CardDescription className="text-gray-400">
          For an exempted year, RP always stays 0: points are neither awarded nor cut, and rank points update automatically once approved. Club subscription has no exemption and must be paid on time for every month. Members who join in December get no negative RP for their joining year. New joinees can choose &quot;New Joinee&quot; and enter their date of joining: negative RP marks are then cancelled from the joining month to 31 December of that year, and rank points update automatically once approved.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-zinc-800 text-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Exceptions</th>
                <th className="px-4 py-3 text-left font-semibold">Duration</th>
                <th className="px-4 py-3 text-left font-semibold">Start</th>
                <th className="px-4 py-3 text-left font-semibold">End</th>
                <th className="px-4 py-3 text-left font-semibold">Condition</th>
              </tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.key} className="border-t border-zinc-800 align-top">
                  <td className="px-4 py-3 font-medium text-white bg-zinc-800/50">{t.label}</td>
                  <td className="px-4 py-3 text-gray-200 whitespace-nowrap">{t.duration}</td>
                  <td className="px-4 py-3 text-gray-300">{t.startText}</td>
                  <td className="px-4 py-3 text-gray-300">{t.endText}</td>
                  <td className="px-4 py-3 text-gray-300 whitespace-nowrap">{t.condition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  )
}

function ReviewQueue({ token, onChanged, onCount }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [status, setStatus] = useState('pending')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [rejectId, setRejectId] = useState('')
  const [rejectNote, setRejectNote] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const r = await fetch(`/api/exemptions?status=${status}&limit=100`, { headers: H })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not load exemptions')
      setData(j)
      onCount && onCount(j.counts?.pending || 0)
    } catch (e) {
      setError(e.message)
      setData(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, status])
  useEffect(() => { load() }, [load])

  const act = async (id, action, note = '') => {
    setBusy(id + action)
    try {
      const r = await fetch(`/api/exemptions/${id}/${action}`, { method: 'POST', headers: H, body: JSON.stringify({ note }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Failed to update exemption')
      toast.success(j.message || 'Exemption updated')
      setRejectId(''); setRejectNote('')
      await load(); onChanged && onChanged()
    } catch (e) {
      toast.error(e.message)
    }
    setBusy('')
  }

  if (!data && !error) return <p className="text-gray-400">Loading exemption requests...</p>
  if (!data) {
    return (
      <div className="text-sm text-red-400">
        {error}{' '}
        <button type="button" onClick={load} className="underline">Retry</button>
      </div>
    )
  }

  const counts = data.counts || {}
  const requests = data.requests || []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Exemption request status">
        {['pending', 'approved', 'rejected', 'all'].map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => { setStatus(s); setRejectId(''); setRejectNote('') }}
            className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${status === s ? 'bg-red-600 border-red-600 text-white' : 'bg-zinc-900 border-zinc-700 text-gray-300 hover:bg-zinc-800'}`}
          >
            {s === 'all' ? 'All' : STATUS_LABELS[s]}
            {s !== 'all' && <span className="ml-1.5 opacity-75">{counts[s] ?? 0}</span>}
          </button>
        ))}
      </div>

      {requests.length === 0 ? (
        <Card className="bg-zinc-900/70 border-zinc-800">
          <CardContent className="py-10 text-center text-gray-400">
            No {status === 'all' ? '' : STATUS_LABELS[status].toLowerCase()} exemption requests.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((ex) => (
            <Card key={ex.id} className="bg-zinc-900/70 border-zinc-800">
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-white">{ex.memberName}</p>
                    <p className="text-xs text-gray-400">
                      {[ex.memberPosition, `Requested by ${ex.requestedByName || 'Member'} (${ex.requestedByRole || 'Member'})`, formatDate(ex.createdAt)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {ex.memberRankPoints != null && (
                      <span className={`text-xs ${ex.memberRankPoints < 0 ? 'text-red-400' : 'text-gray-400'}`}>{ex.memberRankPoints} RP</span>
                    )}
                    <StatusBadge status={ex.status} />
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 text-sm">
                  <div><span className="text-gray-400">Reason: </span><span className="text-gray-200">{ex.typeLabel || ex.reason || 'Exemption'}</span></div>
                  <div>
                    <span className="text-gray-400">{ex.type === 'new_joinee' ? 'Date of joining: ' : 'Period: '}</span>
                    <span className="text-gray-200">
                      {ex.type === 'new_joinee' && ex.joiningDate ? `${formatDate(ex.joiningDate)} · exempt ${formatMonth(ex.fromMonth)} – ${formatMonth(ex.toMonth)}` : `${formatMonth(ex.fromMonth)} – ${formatMonth(ex.toMonth)}`}
                    </span>
                  </div>
                  {ex.note && <div className="sm:col-span-2"><span className="text-gray-400">Member note: </span><span className="text-gray-200">{ex.note}</span></div>}
                </div>

                {ex.status !== 'pending' && (
                  <div className="rounded-md bg-zinc-950/60 border border-zinc-800 px-3 py-2 text-xs text-gray-300 space-y-0.5">
                    <p>
                      {ex.status === 'approved' ? 'Approved' : 'Rejected'} by {ex.approvedByName || ex.rejectedByName || ex.reviewedByName || 'Approver'}
                      {(ex.approvedByRole || ex.rejectedByRole || ex.reviewedByRole) ? ` (${ROLE_LABELS[ex.approvedByRole || ex.rejectedByRole || ex.reviewedByRole] || ex.reviewedByRole})` : ''}
                      {' '}on {formatDate(ex.approvedAt || ex.rejectedAt || ex.reviewedAt)}
                    </p>
                    {ex.decisionNote && <p>Note: {ex.decisionNote}</p>}
                  </div>
                )}

                {ex.status === 'pending' && ex.isOwn && (
                  <p className="text-xs text-amber-300">Your own request — another approver must review it.</p>
                )}

                {ex.status === 'pending' && ex.canDecide && rejectId !== ex.id && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" disabled={!!busy} onClick={() => act(ex.id, 'approve')}>
                      <CheckCircle size={15} className="mr-1.5" />{busy === ex.id + 'approve' ? 'Approving...' : 'Approve'}
                    </Button>
                    <Button size="sm" variant="outline" className="border-red-700 text-red-300 hover:bg-red-950" disabled={!!busy} onClick={() => { setRejectId(ex.id); setRejectNote('') }}>
                      <XCircle size={15} className="mr-1.5" />Reject
                    </Button>
                  </div>
                )}

                {ex.status === 'pending' && ex.canDecide && rejectId === ex.id && (
                  <div className="space-y-2 rounded-lg border border-red-900/60 bg-red-950/20 p-3">
                    <Label htmlFor={`reject-${ex.id}`} className="text-xs text-gray-300">Reason for rejection (optional, shown to the member)</Label>
                    <Input id={`reject-${ex.id}`} value={rejectNote} maxLength={300} onChange={(e) => setRejectNote(e.target.value)} placeholder="Add a short reason" className="bg-zinc-900 border-zinc-700" />
                    <div className="flex gap-2">
                      <Button size="sm" className="bg-red-600 hover:bg-red-700" disabled={!!busy} onClick={() => act(ex.id, 'reject', rejectNote.trim())}>
                        {busy === ex.id + 'reject' ? 'Rejecting...' : 'Confirm reject'}
                      </Button>
                      <Button size="sm" variant="outline" className="border-zinc-700" disabled={!!busy} onClick={() => { setRejectId(''); setRejectNote('') }}>Cancel</Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

function MemberRequestView({ token, onChanged }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloading, setReloading] = useState(false)
  const [typeKey, setTypeKey] = useState('')
  const [anchorMonth, setAnchorMonth] = useState('')
  const [fromMonth, setFromMonth] = useState('')
  const [toMonth, setToMonth] = useState('')
  const [joiningDate, setJoiningDate] = useState('')
  const [note, setNote] = useState('')
  const todayDate = new Date().toISOString().slice(0, 10)
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(async (soft = false) => {
    if (soft) setReloading(true)
    else setLoading(true)
    setError('')
    try {
      const r = await fetch('/api/member/exemptions', { headers: H })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not load exemptions')
      setData(j)
    } catch (e) {
      setError(e.message)
      setData(null)
    }
    setLoading(false)
    setReloading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])
  useEffect(() => { load() }, [load])

  if (loading) return <p className="text-gray-400">Loading exemptions...</p>
  if (!data) {
    return (
      <div className="text-sm text-red-400">
        {error}{' '}
        <button type="button" onClick={() => load()} className="underline">Retry</button>
      </div>
    )
  }

  const types = data.types || []
  const selected = types.find((t) => t.key === typeKey)
  const eligibility = data.eligibility || { ok: true, points: 0, pendingCount: 0 }
  let previewFrom = '', previewTo = ''
  if (selected && selected.dateOnly && joiningDate) {
    previewFrom = joiningDate.slice(0, 7)
    previewTo = `${joiningDate.slice(0, 4)}-12`
  } else if (selected && !selected.openEnded && anchorMonth) {
    previewFrom = addMonths(anchorMonth, -selected.monthsBefore)
    previewTo = addMonths(anchorMonth, selected.monthsAfter)
  } else if (selected && selected.openEnded && fromMonth && toMonth && toMonth >= fromMonth) {
    previewFrom = fromMonth
    previewTo = toMonth
  }
  const missingFields = !typeKey || (selected ? (selected.dateOnly ? !joiningDate : (selected.openEnded ? (!fromMonth || !toMonth) : !anchorMonth)) : true)
  const canSubmit = eligibility.ok && !missingFields && !submitting

  const resetForm = () => {
    setTypeKey(''); setAnchorMonth(''); setFromMonth(''); setToMonth(''); setJoiningDate(''); setNote('')
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!canSubmit) return
    const body = { type: typeKey }
    if (selected.dateOnly) body.joiningDate = joiningDate
    else if (selected.openEnded) { body.fromMonth = fromMonth; body.toMonth = toMonth }
    else body.anchorMonth = anchorMonth
    if (note.trim()) body.note = note.trim()
    setSubmitting(true)
    try {
      const r = await fetch('/api/member/exemptions', { method: 'POST', headers: H, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        if (j.code === 'EXEMPTION_BLOCKED_NEGATIVE_RP') await load(true)
        throw new Error(j.error || 'Could not submit exemption request')
      }
      toast.success(j.message || 'Exemption request submitted')
      resetForm()
      await load(true)
      onChanged && onChanged()
    } catch (err) {
      toast.error(err.message)
    }
    setSubmitting(false)
  }

  const history = data.requests || []

  return (
    <div className="space-y-5">
      <div className={`rounded-xl border p-4 flex flex-wrap items-start justify-between gap-3 ${eligibility.ok ? 'border-emerald-800/60 bg-emerald-950/20' : 'border-red-800/60 bg-red-950/25'}`}>
        <div className="flex items-start gap-3">
          {eligibility.ok ? <CheckCircle className="text-emerald-400 mt-0.5 shrink-0" size={20} /> : <AlertTriangle className="text-red-400 mt-0.5 shrink-0" size={20} />}
          <div>
            <p className={`font-medium ${eligibility.ok ? 'text-emerald-300' : 'text-red-300'}`}>
              {eligibility.ok ? 'You can request an exemption' : 'Exemption requests are currently blocked'}
            </p>
            <p className="text-sm text-gray-300 mt-0.5">
              {eligibility.ok ? 'Requests need approval from an admin, President, Vice President or Secretary. Approved months are exempt: negative RP marks for those months are cancelled.' : eligibility.message}
            </p>
          </div>
        </div>
        <div className="flex gap-2 text-xs">
          <span className={`px-2.5 py-1 rounded-full border ${eligibility.points < 0 ? 'border-red-800 text-red-300' : 'border-zinc-700 text-gray-300'}`}>RP: {eligibility.points}</span>
        </div>
      </div>

      <Card className="bg-zinc-900/70 border-zinc-800">
        <CardHeader className="pb-3">
          <CardTitle className="text-base text-white flex items-center gap-2"><Shield size={18} className="text-red-500" />Request an exemption</CardTitle>
          <CardDescription className="text-gray-400">Choose the reason from the club exemption table, then enter the relevant month or date of joining.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="exemption-type" className="text-gray-200">Reason</Label>
                <Select value={typeKey} onValueChange={setTypeKey} disabled={!eligibility.ok || submitting}>
                  <SelectTrigger id="exemption-type" className="bg-zinc-900 border-zinc-700 text-white">
                    <SelectValue placeholder="Select a reason" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-zinc-700 text-white">
                    {types.map((t) => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {selected && selected.dateOnly && (
                <div className="space-y-2">
                  <Label htmlFor="exemption-joining" className="text-gray-200">{selected.dateLabel || 'Date of joining'}</Label>
                  <Input id="exemption-joining" type="date" max={todayDate} value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} disabled={!eligibility.ok || submitting} className="bg-zinc-900 border-zinc-700 [color-scheme:dark]" />
                </div>
              )}
              {selected && !selected.openEnded && !selected.dateOnly && (
                <div className="space-y-2">
                  <Label htmlFor="exemption-anchor" className="text-gray-200">{selected.anchorLabel}</Label>
                  <Input id="exemption-anchor" type="month" value={anchorMonth} onChange={(e) => setAnchorMonth(e.target.value)} disabled={!eligibility.ok || submitting} className="bg-zinc-900 border-zinc-700 [color-scheme:dark]" />
                </div>
              )}
              {selected && selected.openEnded && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="exemption-from" className="text-gray-200">Start month</Label>
                    <Input id="exemption-from" type="month" value={fromMonth} onChange={(e) => setFromMonth(e.target.value)} disabled={!eligibility.ok || submitting} className="bg-zinc-900 border-zinc-700 [color-scheme:dark]" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="exemption-to" className="text-gray-200">End month</Label>
                    <Input id="exemption-to" type="month" value={toMonth} min={fromMonth || undefined} onChange={(e) => setToMonth(e.target.value)} disabled={!eligibility.ok || submitting} className="bg-zinc-900 border-zinc-700 [color-scheme:dark]" />
                  </div>
                </div>
              )}
            </div>

            {selected && (
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/50 px-3 py-2 text-sm text-gray-300">
                {previewFrom && previewTo ? (
                  <p>
                    <span className="text-gray-400">{selected.dateOnly ? 'Date of joining: ' : 'Period: '}</span>
                    <span className="text-white font-medium">{selected.dateOnly ? `${formatDate(joiningDate)} (exempt ${formatMonth(previewFrom)} – ${formatMonth(previewTo)})` : `${formatMonth(previewFrom)} – ${formatMonth(previewTo)}`}</span>
                    {' '}<span className="text-gray-400">· Duration: {selected.duration} · Condition: {selected.condition}</span>
                  </p>
                ) : (
                  <p className="text-gray-400">Duration: {selected.duration} · {selected.dateOnly ? '' : `Start: ${selected.startText} · End: ${selected.endText} · `}Condition: {selected.condition}</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="exemption-note" className="text-gray-200">Supporting note (optional)</Label>
              <Textarea id="exemption-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} disabled={!eligibility.ok || submitting} placeholder="Briefly describe the situation; the approver will see this." className="bg-zinc-900 border-zinc-700 min-h-[80px]" />
              <p className="text-xs text-gray-400">{note.length}/500</p>
            </div>

            <Button type="submit" disabled={!canSubmit} className="bg-red-600 hover:bg-red-700 w-full sm:w-auto">
              <Send size={16} className="mr-2" />{submitting ? 'Submitting...' : 'Submit exemption request'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <RulesTable types={types} />

      <Card className="bg-zinc-900/70 border-zinc-800">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base text-white">My exemption requests</CardTitle>
            <Button type="button" size="sm" variant="outline" className="border-zinc-700 text-gray-300" disabled={reloading} onClick={() => load(true)}>
              <RefreshCw size={14} className={`mr-1.5 ${reloading ? 'animate-spin' : ''}`} />Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-gray-400 py-6 text-center">You have not requested an exemption yet.</p>
          ) : (
            <div className="space-y-3">
              {history.map((ex) => {
                const typeLabel = ex.typeLabel || types.find((t) => t.key === ex.type)?.label || ex.reason || 'Exemption'
                const reviewer = ex.approvedByName || ex.rejectedByName || ex.reviewedByName
                const reviewerRole = ex.approvedByRole || ex.rejectedByRole || ex.reviewedByRole
                return (
                  <div key={ex.id} className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-white">{typeLabel}</p>
                        <p className="text-sm text-gray-300">
                          {ex.type === 'new_joinee' && ex.joiningDate ? `Date of joining: ${formatDate(ex.joiningDate)} · ` : ''}
                          {formatMonth(ex.fromMonth)} – {formatMonth(ex.toMonth)}
                        </p>
                      </div>
                      <StatusBadge status={ex.status} />
                    </div>
                    {ex.note && <p className="text-sm text-gray-300"><span className="text-gray-400">Your note: </span>{ex.note}</p>}
                    {ex.status === 'pending' && (
                      <p className="text-xs text-amber-300 flex items-center gap-1.5"><Clock size={13} />Awaiting approval by an admin, President, Vice President or Secretary.</p>
                    )}
                    {ex.status !== 'pending' && reviewer && (
                      <p className="text-xs text-gray-400">
                        {ex.status === 'approved' ? 'Approved' : 'Rejected'} by {reviewer}{reviewerRole ? ` (${ROLE_LABELS[reviewerRole] || reviewerRole})` : ''} on {formatDate(ex.approvedAt || ex.rejectedAt || ex.reviewedAt)}
                      </p>
                    )}
                    {ex.decisionNote && <p className="text-xs text-gray-300"><span className="text-gray-400">Approver note: </span>{ex.decisionNote}</p>}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function ExemptionCenter({ token, mode = 'member', onChanged }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [view, setView] = useState('request')
  const [canApprove, setCanApprove] = useState(false)
  const [queueCount, setQueueCount] = useState(0)
  const [approverRole, setApproverRole] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (mode !== 'member' || !token) return
    let cancelled = false
    fetch('/api/member/exemptions', { headers: H })
      .then((r) => r.json().catch(() => ({})))
      .then((j) => {
        if (cancelled) return
        setCanApprove(!!j.canApprove)
        setApproverRole(j.approverRole || null)
        if (j.canApprove) {
          return fetch('/api/exemptions?status=pending&limit=1', { headers: H })
            .then((r) => r.json().catch(() => ({})))
            .then((q) => { if (!cancelled && q?.counts) setQueueCount(q.counts.pending || 0) })
        }
      })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, token, refreshKey])

  const handleReviewChanged = () => {
    setRefreshKey((k) => k + 1)
    onChanged && onChanged()
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold text-white" style={{ fontFamily: 'Oswald, sans-serif' }}>Exemptions</h2>
        <p className="text-gray-400 text-sm mt-1">
          {mode === 'admin'
            ? 'Review member exemption requests. Approving cancels the negative RP marks for the selected months.'
            : 'Request an RP exemption from negative RP for the reasons below. Approvals are handled by an admin, President, Vice President or Secretary. Club subscription must still be paid.'}
        </p>
      </div>

      {mode === 'member' && canApprove && (
        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-1 gap-1" role="tablist" aria-label="Exemption views">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'request'}
            onClick={() => setView('request')}
            className={`px-3 py-1.5 rounded-md text-sm transition-colors ${view === 'request' ? 'bg-red-600 text-white' : 'text-gray-300 hover:bg-zinc-800'}`}
          >
            Request Exemption
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'approvals'}
            onClick={() => setView('approvals')}
            className={`px-3 py-1.5 rounded-md text-sm transition-colors flex items-center gap-1.5 ${view === 'approvals' ? 'bg-red-600 text-white' : 'text-gray-300 hover:bg-zinc-800'}`}
          >
            Approvals
            {queueCount > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-amber-400 text-black text-xs font-semibold inline-flex items-center justify-center">{queueCount}</span>}
          </button>
        </div>
      )}

      {mode === 'admin' ? (
        <ReviewQueue token={token} onChanged={handleReviewChanged} />
      ) : view === 'approvals' && canApprove ? (
        <div className="space-y-3">
          <p className="text-xs text-gray-400">Signed in as {ROLE_LABELS[approverRole] || 'Approver'}. You cannot review your own request.</p>
          <ReviewQueue token={token} onChanged={handleReviewChanged} onCount={setQueueCount} />
        </div>
      ) : (
        <MemberRequestView token={token} onChanged={handleReviewChanged} />
      )}
    </div>
  )
}
