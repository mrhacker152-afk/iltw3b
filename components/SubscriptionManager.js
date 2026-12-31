'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Wallet, AlertTriangle, CheckCircle, Search, Trash2, Lock } from 'lucide-react'

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const CHIP = {
  paid: 'bg-green-600/80 border-green-500 text-white',
  late: 'bg-yellow-600/80 border-yellow-500 text-white',
  overdue: 'bg-red-600/80 border-red-500 text-white',
  exempt: 'bg-blue-600/70 border-blue-500 text-white',
  upcoming: 'bg-zinc-800 border-zinc-600 text-gray-300',
  untracked: 'bg-zinc-900 border-zinc-800 text-gray-400',
}
const STATUS_TEXT = { paid: 'Paid on time', late: 'Paid late', overdue: 'Overdue', exempt: 'Exempt', upcoming: 'Not yet due', untracked: 'Not tracked' }
const CHIP_TEXT = { overdue: 'Overdue', exempt: 'Exempt', upcoming: 'Due', untracked: '-' }
const DEFAULT_EXEMPTION_TYPES = [
  { key: 'marriage', label: 'Marriage', duration: '6 months', anchorLabel: 'Month of marriage', openEnded: false },
  { key: 'death_family', label: 'Death / Hospitalization in Family', duration: 'Till specified', anchorLabel: 'Start month', openEnded: true },
  { key: 'parenthood', label: 'Parenthood', duration: '9 months', anchorLabel: 'Month of delivery', openEnded: false },
  { key: 'accident', label: 'Accidents / Hospitalization', duration: 'Until recovery', anchorLabel: 'Start month', openEnded: true },
  { key: 'armed_services', label: 'Armed Services', duration: 'Till specified', anchorLabel: 'Start month', openEnded: true },
  { key: 'exams', label: 'Exams', duration: '3 months', anchorLabel: 'Month of exam', openEnded: false },
  { key: 'new_joinee', label: 'New Joinee', duration: 'Till 31 December of joining year', dateOnly: true, dateLabel: 'Date of joining', openEnded: false },
]
const EX_STATUS = {
  pending: ['bg-yellow-600', 'Pending approval'],
  approved: ['bg-green-700', 'Approved'],
  rejected: ['bg-zinc-700', 'Rejected'],
}
const today = () => new Date().toISOString().slice(0, 10)
const fmt = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })

export default function SubscriptionManager({ token, isAdmin }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [view, setView] = useState('members')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState(null)
  const [year, setYear] = useState(new Date().getFullYear())

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/subscriptions/overview?year=${year}`, { headers: H })
      if (r.ok) setData(await r.json())
      else toast.error((await r.json().catch(() => ({}))).error || 'Could not load subscriptions')
    } catch (e) { toast.error('Could not load subscriptions') }
    setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, year])

  useEffect(() => { load() }, [load])

  const runOnTime = async () => {
    const r = await fetch('/api/subscriptions/sync-on-time', { method: 'POST', headers: H, body: JSON.stringify({ year }) })
    const d = await r.json().catch(() => ({}))
    if (r.ok) { toast.success(d.message); load() } else toast.error(d.error || 'Failed')
  }

  const list = (data?.members || []).filter((m) => `${m.name} ${m.roadName}`.toLowerCase().includes(search.toLowerCase()))
  const t = data?.totals

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Club Subscriptions</h1>
          <p className="text-gray-400">Monthly dues. Paying every month on time earns 1 Road Point a year; pending dues bring penalties (3m -0.25, 6m -0.50, 9m -5, 12m -15 + year RP cancelled, 18m RP set to 0).</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {[['members', 'Members'], ['claims', 'Payment Claims'], ['penalties', 'Penalties'], ...(isAdmin ? [['settings', 'Settings']] : [])].map(([k, l]) => (
            <Button key={k} size="sm" variant={view === k ? 'default' : 'outline'} className={view === k ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setView(k)}>{l}</Button>
          ))}
        </div>
      </div>

      {loading && <p className="text-gray-400">Loading...</p>}

      {data && view === 'members' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">Members tracked</p><p className="text-2xl font-bold">{t.members}</p></CardContent></Card>
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">Paid this month</p><p className="text-2xl font-bold text-green-500">{t.paidThisMonth}</p></CardContent></Card>
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">Behind on dues</p><p className="text-2xl font-bold text-red-500">{t.behind}</p></CardContent></Card>
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">On-time point earned ({year})</p><p className="text-2xl font-bold text-yellow-500">{t.onTime}</p></CardContent></Card>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="relative sm:w-72">
              <Search size={16} className="absolute left-3 top-3 text-gray-400" />
              <Input placeholder="Search member..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 bg-zinc-900 border-zinc-700" />
            </div>
            <div className="flex gap-2 items-center flex-wrap">
              <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => setYear(year - 1)}>{year - 1}</Button>
              <Badge className="bg-red-600">{year}</Badge>
              {year < new Date().getFullYear() && <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => setYear(year + 1)}>{year + 1}</Button>}
              <Button size="sm" variant="outline" className="border-zinc-700" onClick={runOnTime}><CheckCircle size={14} className="mr-1" />Run on-time check</Button>
            </div>
          </div>
          <div className="space-y-2">
            {list.map((m) => (
              <button key={m.id} type="button" onClick={() => setOpenId(m.id)} className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 hover:border-red-600/60 transition-colors">
                <div className="min-w-0">
                  <p className="font-medium truncate">{m.name}{m.roadName ? <span className="text-gray-400 text-sm"> · {m.roadName}</span> : null}</p>
                  <p className="text-xs text-gray-400">{m.rank || 'No rank'} · paid {m.paidThisYear}/12 in {year}{m.lastPaidMonth ? ` · last paid ${m.lastPaidMonth}` : ''}</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {m.frozen && <Badge className="bg-purple-700"><Lock size={12} className="mr-1" />RP frozen</Badge>}
                  {m.onTimeAwarded && <Badge className="bg-yellow-600">+1 on time</Badge>}
                  {m.exemptNow && <Badge className="bg-blue-600">Exempt</Badge>}
                  {m.pendingCount > 0 ? <Badge className={m.pendingCount > 3 ? 'bg-red-700 text-white' : 'bg-orange-700 text-white'}>{m.pendingCount} pending</Badge> : <Badge className="bg-green-700">Up to date</Badge>}
                </div>
              </button>
            ))}
            {list.length === 0 && <p className="text-center text-gray-400 py-8">No members found.</p>}
          </div>
        </>
      )}

      {data && view === 'claims' && <ClaimsView H={H} onChanged={load} />}
      {data && view === 'penalties' && <PenaltyView H={H} onChanged={load} />}
      {data && view === 'settings' && isAdmin && <SettingsView H={H} settings={data.settings} onSaved={load} />}

      <MemberDialog H={H} memberId={openId} year={year} settings={data?.settings} onClose={() => { setOpenId(null); load() }} />
    </div>
  )
}

export function MemberDialog({ H, memberId, year: startYear, settings, onClose, inline }) {
  const [year, setYear] = useState(startYear)
  const [d, setD] = useState(null)
  const [sel, setSel] = useState([])
  const [paidOn, setPaidOn] = useState(today())
  const [amount, setAmount] = useState('')
  const [backdated, setBackdated] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [ex, setEx] = useState({ type: 'marriage', anchorMonth: '', fromMonth: '', toMonth: '', joiningDate: '', note: '' })

  const load = useCallback(async (y) => {
    if (!memberId) return
    const r = await fetch(`/api/subscriptions/member/${memberId}?year=${y}`, { headers: H })
    if (r.ok) setD(await r.json())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId])

  useEffect(() => { if (memberId) { setYear(startYear); setD(null); setSel([]); setNote(''); setBackdated(false); setPaidOn(today()); load(startYear) } }, [memberId, startYear, load])
  useEffect(() => { if (settings && amount === '' && settings.monthlyAmount) setAmount(String(settings.monthlyAmount)) }, [settings]) // eslint-disable-line

  const act = async (fn) => { setBusy(true); try { await fn() } catch (e) { toast.error(e.message || 'Failed') } setBusy(false) }

  const record = () => act(async () => {
    if (!sel.length) return toast.error('Tap the months being paid')
    const r = await fetch('/api/subscriptions/payments', { method: 'POST', headers: H, body: JSON.stringify({ memberId, months: sel, paidOn, amount, note, markOnTime: backdated }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Could not record')
    toast.success(j.message); setSel([]); setNote(''); load(year)
  })
  const removePay = (c) => act(async () => {
    if (!window.confirm(`Remove the payment for ${c.month}?`)) return
    const r = await fetch(`/api/subscriptions/payments/${c.paymentId}`, { method: 'DELETE', headers: H })
    if (!r.ok) throw new Error('Could not remove')
    toast.success('Payment removed'); load(year)
  })
  const addEx = () => act(async () => {
    const r = await fetch('/api/subscriptions/exemptions', { method: 'POST', headers: H, body: JSON.stringify({ memberId, ...ex }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Could not add')
    toast.success(j.message || (j.needsApproval ? 'Exemption request submitted' : 'Exemption added'))
    setEx({ type: ex.type, anchorMonth: '', fromMonth: '', toMonth: '', joiningDate: '', note: '' }); load(year)
  })
  const delEx = (id) => act(async () => {
    if (!window.confirm('Remove this exemption?')) return
    const r = await fetch(`/api/subscriptions/exemptions/${id}`, { method: 'DELETE', headers: H })
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not remove')
    load(year)
  })
  const reviewEx = (id, decision) => act(async () => {
    const r = await fetch(`/api/subscriptions/exemptions/${id}/${decision}`, { method: 'POST', headers: H })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Could not update')
    toast.success(j.message || (decision === 'approve' ? 'Exemption approved' : 'Exemption rejected'))
    load(year)
  })
  const unfreeze = () => act(async () => {
    const r = await fetch('/api/subscriptions/unfreeze', { method: 'POST', headers: H, body: JSON.stringify({ memberId }) })
    if (!r.ok) throw new Error('Failed')
    toast.success('Road Points enabled again'); load(year)
  })

  const tap = (c) => {
    if (c.status === 'paid' || c.status === 'late') return removePay(c)
    setSel((s) => (s.includes(c.month) ? s.filter((x) => x !== c.month) : [...s, c.month]))
  }
  const selectOwed = () => setSel((d?.grid || []).filter((c) => c.status === 'overdue').map((c) => c.month))
  const changeYear = (y) => { setYear(y); setSel([]); load(y) }

  const inner = (
    <>
        {!d && <p className="text-gray-400">Loading...</p>}
        {d && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => changeYear(year - 1)}>{year - 1}</Button>
              <Badge className="bg-red-600">{year}</Badge>
              {year < new Date().getFullYear() && <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => changeYear(year + 1)}>{year + 1}</Button>}
              {d.pendingCount > 0 ? <Badge className="bg-red-600 ml-auto"><AlertTriangle size={12} className="mr-1" />{d.pendingCount} month(s) pending</Badge> : <Badge className="bg-green-700 ml-auto">Up to date</Badge>}
              {d.eligibleOnTime && <Badge className="bg-yellow-600">On-time point earned</Badge>}
            </div>
            {d.member.frozen && (
              <div className="p-3 rounded-lg bg-purple-900/30 border border-purple-700 text-sm flex items-center justify-between gap-2">
                <span><Lock size={14} className="inline mr-1" />Road Points are frozen this year because of 12+ pending months.</span>
                <Button size="sm" variant="outline" className="border-purple-600" onClick={unfreeze} disabled={busy}>Enable again</Button>
              </div>
            )}

            <div>
              <p className="text-sm font-semibold mb-2">Tap the months being paid (tap a paid month to remove it)</p>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {d.grid.map((c) => {
                  const m = Number(c.month.slice(5)) - 1
                  const picked = sel.includes(c.month)
                  return (
                    <button key={c.month} type="button" onClick={() => tap(c)} disabled={busy}
                      title={`${STATUS_TEXT[c.status]}${c.paidOn ? ` - paid ${c.paidOn}` : ''}`}
                      className={`rounded-lg border p-2 text-center text-xs transition-all ${CHIP[c.status]} ${picked ? 'ring-2 ring-white scale-95' : ''}`}>
                      <div className="font-bold text-sm">{MONTH_NAMES[m]}</div>
                      <div className="opacity-80 truncate">{c.status === 'paid' || c.status === 'late' ? (c.paidOn || '').slice(5) : CHIP_TEXT[c.status]}</div>
                    </button>
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-3 mt-2 text-xs text-gray-400">
                {['paid', 'late', 'overdue', 'exempt', 'upcoming'].map((k) => (<span key={k} className="flex items-center gap-1"><span className={`inline-block w-3 h-3 rounded border ${CHIP[k]}`} />{STATUS_TEXT[k]}</span>))}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-zinc-800/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Record payment ({sel.length} month{sel.length === 1 ? '' : 's'} selected)</p>
                <Button size="sm" variant="ghost" onClick={selectOwed}>Select all overdue</Button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label className="text-xs">Paid on</Label><Input type="date" max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className="bg-zinc-900 border-zinc-700" /></div>
                <div><Label className="text-xs">Amount per month</Label><Input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className="bg-zinc-900 border-zinc-700" /></div>
              </div>
              <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="bg-zinc-900 border-zinc-700" />
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={backdated} onCheckedChange={(v) => setBackdated(!!v)} />
                Count as on time (use for older months entered now)
              </label>
              <p className="text-xs text-gray-400">Otherwise a month counts as on time when paid on or before day {settings?.dueDay || 10} of that month.</p>
              <Button onClick={record} disabled={busy || !sel.length} className="w-full bg-green-700 hover:bg-green-800">Record payment</Button>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold">Exemptions (cancel negative RP for these months)</p>
              <p className="text-xs text-gray-400">Club subscription has no exemption: every month must still be paid. Approved exemptions cancel negative RP marks for the selected months.</p>
              {d.exemptionOk === false && (
                <div className="p-3 rounded-lg bg-red-950/40 border border-red-800 text-sm text-red-300 flex items-start gap-2">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <span>{d.exemptionBlock || 'Exemption cannot be applied until the negative RP and pending CS are cleared.'}</span>
                </div>
              )}
              {d.exemptions.map((e) => {
                const st = e.status || 'approved'
                const [badgeCls, badgeText] = EX_STATUS[st] || EX_STATUS.approved
                return (
                  <div key={e.id} className="flex items-start justify-between gap-2 text-sm p-2 rounded bg-blue-900/20 border border-blue-900">
                    <span>
                      <span className="font-medium">{e.type && e.type !== 'other' ? (DEFAULT_EXEMPTION_TYPES.find((t) => t.key === e.type)?.label || e.reason) : e.reason}</span>
                      {' '}<Badge className={`${badgeCls} ml-1`}>{badgeText}</Badge>
                      <span className="block text-gray-400 text-xs">{e.type === 'new_joinee' && e.joiningDate ? `Joined ${e.joiningDate} · ${e.fromMonth} to ${e.toMonth}` : `${e.fromMonth} to ${e.toMonth || 'until removed'}`}{e.note ? ` · ${e.note}` : ''}{e.approvedByName ? ` · Approved by ${e.approvedByName}` : ''}{e.requestedByName ? ` · Requested by ${e.requestedByName}` : ''}</span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {st === 'pending' && d.canApproveExemptions && (
                        <>
                          <Button size="sm" className="h-7 bg-green-600 hover:bg-green-700" onClick={() => reviewEx(e.id, 'approve')} disabled={busy}>Approve</Button>
                          <Button size="sm" variant="outline" className="h-7 border-zinc-700" onClick={() => reviewEx(e.id, 'reject')} disabled={busy}>Reject</Button>
                        </>
                      )}
                      {(d.canApproveExemptions || d.actorRole === 'admin') && (
                        <button type="button" onClick={() => delEx(e.id)} className="text-gray-400 hover:text-red-500 p-1" aria-label="Remove"><Trash2 size={14} /></button>
                      )}
                    </span>
                  </div>
                )
              })}
              {(() => {
                const exTypes = d.exemptionTypes?.length ? d.exemptionTypes : DEFAULT_EXEMPTION_TYPES
                const cur = exTypes.find((t) => t.key === ex.type) || exTypes[0]
                const ready = cur.dateOnly ? ex.joiningDate : (cur.openEnded ? (ex.fromMonth && ex.toMonth) : ex.anchorMonth)
                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <Label className="text-xs">Exemption type</Label>
                        <select value={ex.type} onChange={(e) => setEx({ ...ex, type: e.target.value, anchorMonth: '', fromMonth: '', toMonth: '', joiningDate: '' })}
                          className="mt-1 w-full h-10 rounded-md bg-zinc-800 border border-zinc-700 px-3 text-sm">
                          {exTypes.map((t) => <option key={t.key} value={t.key}>{t.label} ({t.duration})</option>)}
                        </select>
                      </div>
                      {cur.dateOnly ? (
                        <div><Label className="text-xs">{cur.dateLabel || 'Date of joining'}</Label><Input type="date" value={ex.joiningDate} onChange={(e) => setEx({ ...ex, joiningDate: e.target.value })} className="bg-zinc-800 border-zinc-700 [color-scheme:dark]" /></div>
                      ) : cur.openEnded ? (
                        <div className="grid grid-cols-2 gap-2">
                          <div><Label className="text-xs">From</Label><Input type="month" value={ex.fromMonth} onChange={(e) => setEx({ ...ex, fromMonth: e.target.value })} className="bg-zinc-800 border-zinc-700" /></div>
                          <div><Label className="text-xs">To</Label><Input type="month" value={ex.toMonth} onChange={(e) => setEx({ ...ex, toMonth: e.target.value })} className="bg-zinc-800 border-zinc-700" /></div>
                        </div>
                      ) : (
                        <div><Label className="text-xs">{cur.anchorLabel || 'Month'}</Label><Input type="month" value={ex.anchorMonth} onChange={(e) => setEx({ ...ex, anchorMonth: e.target.value })} className="bg-zinc-800 border-zinc-700" /></div>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                      <div className="sm:col-span-2"><Label className="text-xs">Note (optional)</Label><Input placeholder="Details, documents..." value={ex.note} onChange={(e) => setEx({ ...ex, note: e.target.value })} className="bg-zinc-800 border-zinc-700" /></div>
                      <Button variant="outline" className="border-zinc-700" onClick={addEx} disabled={busy || d.exemptionOk === false || !ready}>
                        {d.canApproveExemptions ? 'Add exemption' : 'Request exemption'}
                      </Button>
                    </div>
                    {!cur.openEnded && (
                      <p className="text-xs text-gray-400">
                        {cur.key === 'new_joinee' && 'Exempts negative RP from the joining month through 31 December of that year.'}
                        {cur.key === 'marriage' && 'Applies 3 months before to 3 months after the marriage month (6 months).'}
                        {cur.key === 'parenthood' && 'Applies 3 months before to 6 months after the delivery month (9 months).'}
                        {cur.key === 'exams' && 'Applies 2 months before and the month of the exam (3 months).'}
                      </p>
                    )}
                  </>
                )
              })()}
            </div>

            {d.penalties.length > 0 && (
              <div className="space-y-1">
                <p className="text-sm font-semibold">Penalty history</p>
                {d.penalties.map((p) => (
                  <div key={p.id} className="flex justify-between text-sm p-2 rounded bg-zinc-800/60">
                    <span>{p.kind === 'demotion' ? 'Demotion' : p.kind === 'cancel' ? `Year RP cancelled (${p.tier || '12m'})` : p.kind === 'zero' ? 'RP set to 0' : `Pending dues (${p.tier})`} <span className="text-gray-400 text-xs">{p.year}</span></span>
                    <strong className="text-red-500">{fmt(p.points)} pts</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
    </>
  )
  if (inline) return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Wallet size={18} />{d?.member?.name || 'Member'} - subscription</CardTitle></CardHeader>
      <CardContent>{inner}</CardContent>
    </Card>
  )
  return (
    <Dialog open={!!memberId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-zinc-900 border-zinc-800 max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Wallet size={18} />{d?.member?.name || 'Member'} - subscription</DialogTitle></DialogHeader>
        {inner}
      </DialogContent>
    </Dialog>
  )
}

function ClaimsView({ H, onChanged }) {
  const [status, setStatus] = useState('pending')
  const [claims, setClaims] = useState(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [busyId, setBusyId] = useState(null)
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const load = useCallback(async () => {
    const r = await fetch(`/api/subscriptions/claims?status=${status}`, { headers: H })
    if (r.ok) { const j = await r.json(); setClaims(j.claims); setPendingCount(j.pendingCount) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, H.Authorization])
  useEffect(() => { load() }, [load])
  const review = async (c, decision) => {
    let reason = ''
    if (decision === 'reject') {
      const ans = window.prompt(`Why is the payment for ${c.month} being rejected? (optional)`)
      if (ans === null) return
      reason = ans
    }
    setBusyId(c.id)
    const r = await fetch(`/api/subscriptions/claims/${c.id}/${decision}`, { method: 'POST', headers: H, body: JSON.stringify({ reason }) })
    const j = await r.json().catch(() => ({}))
    setBusyId(null)
    if (r.ok) { toast.success(j.message || 'Done'); load(); onChanged() } else toast.error(j.error || 'Failed')
  }
  const monthLabel = (m) => `${MN[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-400">Payments marked by members with their UTR ID. Approving records the payment and awards Road Points; rejecting leaves the month unpaid.</p>
        <div className="flex gap-2">
          {[['pending', `Pending${pendingCount ? ` (${pendingCount})` : ''}`], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']].map(([k, l]) => (
            <Button key={k} size="sm" variant={status === k ? 'default' : 'outline'} className={status === k ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setStatus(k)}>{l}</Button>
          ))}
        </div>
      </div>
      {!claims && <p className="text-gray-400">Loading...</p>}
      <div className="space-y-2">
        {(claims || []).map((c) => (
          <div key={c.id} className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium truncate">{c.memberName || 'Member'}{c.roadName ? <span className="text-gray-400 text-sm"> · {c.roadName}</span> : null} <span className="text-gray-400 font-normal">· {monthLabel(c.month)}</span></p>
              <p className="text-xs text-gray-400 break-all">UTR {c.utr} · paid {c.paidOn}{c.amount ? ` · ${fmt(c.amount)}` : ''}{c.note ? ` · ${c.note}` : ''}{c.reviewedByName ? ` · reviewed by ${c.reviewedByName}` : ''}{c.rejectReason ? ` · ${c.rejectReason}` : ''}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {c.status === 'pending' ? (
                <>
                  <Button size="sm" disabled={busyId === c.id} onClick={() => review(c, 'approve')} className="bg-green-700 hover:bg-green-600"><CheckCircle size={14} className="mr-1" />Approve</Button>
                  <Button size="sm" variant="outline" disabled={busyId === c.id} onClick={() => review(c, 'reject')} className="border-zinc-700">Reject</Button>
                </>
              ) : (
                <Badge className={c.status === 'approved' ? 'bg-green-700' : 'bg-zinc-700'}>{c.status === 'approved' ? 'Approved' : 'Rejected'}</Badge>
              )}
            </div>
          </div>
        ))}
        {claims && claims.length === 0 && <p className="text-center text-gray-400 py-8"><CheckCircle className="inline mr-1 text-green-500" size={16} />No payment claims here.</p>}
      </div>
    </div>
  )
}

function PenaltyView({ H, onChanged }) {
  const [rep, setRep] = useState(null)
  const [picked, setPicked] = useState([])
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch('/api/subscriptions/penalty-report', { headers: H })
    if (r.ok) { const j = await r.json(); setRep(j); setPicked(j.rows.map((x) => x.memberId)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const apply = async () => {
    if (!picked.length) return toast.error('Select at least one member')
    if (!window.confirm(`Apply CS RP to ${picked.length} member(s)? 12+ months pending also cancels this year's RP, and 18+ months sets the member's total RP straight to 0.`)) return
    setBusy(true)
    const r = await fetch('/api/subscriptions/penalty-apply', { method: 'POST', headers: H, body: JSON.stringify({ memberIds: picked }) })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (r.ok) { toast.success(j.message); load(); onChanged() } else toast.error(j.error || 'Failed')
  }
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader>
        <CardTitle className="text-lg">Pending-dues penalties - {rep?.year}</CardTitle>
        <p className="text-sm text-gray-400">On time: +1 point a year. Pending dues: 3 months -0.25, 6 months -0.50, 9 months -5, 12 months -15 and the current year's RP cancelled, 18 months straight 0 RP. Each level is applied once per year; exempt months are never counted. Handled by Admin, Treasurer, President and Secretary.</p>
      </CardHeader>
      <CardContent className="space-y-2">
        {!rep && <p className="text-gray-400">Loading...</p>}
        {rep?.rows.map((r) => (
          <label key={r.memberId} className="flex items-center gap-3 p-3 rounded-lg bg-zinc-800/60 cursor-pointer">
            <Checkbox checked={picked.includes(r.memberId)} onCheckedChange={() => toggle(r.memberId)} />
            <div className="flex-1 min-w-0">
              <p className="font-medium truncate">{r.name}<span className="text-gray-400 text-sm"> · {r.rank || 'No rank'} · {fmt(r.points)} pts</span></p>
              <p className="text-xs text-gray-400">{r.pendingCount} months pending ({r.overdue.slice(0, 3).join(', ')}{r.overdue.length > 3 ? '...' : ''}) · {r.tierLabel}</p>
            </div>
            <div className="text-right text-sm">
              {r.delta < 0 && <p className="text-red-500 font-bold">{fmt(r.delta)} pts</p>}
              {r.cancelYear && <p className="text-orange-400 font-bold">Cancel {rep.year} RP</p>}
              {r.zero && <p className="text-red-400 font-bold">Set RP to 0</p>}
              {r.demote && <p className="text-purple-400 font-bold">Demote</p>}
            </div>
          </label>
        ))}
        {rep && rep.rows.length === 0 && (<p className="text-center text-gray-400 py-8"><CheckCircle className="inline mr-1 text-green-500" size={16} />Nobody has a new penalty due right now.</p>)}
        {rep?.rows.length > 0 && <Button onClick={apply} disabled={busy} className="w-full bg-red-600 hover:bg-red-700 mt-2">{busy ? 'Applying...' : `Apply to ${picked.length} selected`}</Button>}
      </CardContent>
    </Card>
  )
}

function SettingsView({ H, settings, onSaved }) {
  const [f, setF] = useState({ trackFrom: settings.trackFrom, dueDay: settings.dueDay, monthlyAmount: settings.monthlyAmount || 0, treasurerEnabled: !!settings.treasurerEnabled })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const r = await fetch('/api/subscriptions/settings', { method: 'PUT', headers: H, body: JSON.stringify(f) })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (r.ok) { toast.success(j.message); onSaved() } else toast.error(j.error || 'Failed')
  }
  return (
    <Card className="bg-zinc-900/50 border-zinc-800 max-w-xl">
      <CardHeader><CardTitle className="text-lg">Subscription settings</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label>Start counting dues from</Label>
          <Input type="month" value={f.trackFrom} onChange={(e) => setF({ ...f, trackFrom: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" />
          <p className="text-xs text-gray-400 mt-1">Months before this are never treated as pending. Set it to the month you begin using this system (a new member counts from their joining month). Pick the January of this year only after entering earlier payments, or everyone will look overdue.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Due by day of month</Label><Input type="number" min="1" max="28" value={f.dueDay} onChange={(e) => setF({ ...f, dueDay: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
          <div><Label>Monthly amount (optional)</Label><Input type="number" min="0" value={f.monthlyAmount} onChange={(e) => setF({ ...f, monthlyAmount: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
        </div>
        <div className="flex items-center justify-between p-3 rounded-lg bg-zinc-800/60">
          <div><p className="font-medium text-sm">Treasurer manages subscriptions</p><p className="text-xs text-gray-400">The member with the Treasurer position gets a Subscriptions tab in the member portal to record payments, exemptions and apply penalties.</p></div>
          <Switch checked={f.treasurerEnabled} onCheckedChange={(v) => setF({ ...f, treasurerEnabled: v })} />
        </div>
        <Button onClick={save} disabled={busy} className="bg-red-600 hover:bg-red-700">Save settings</Button>
      </CardContent>
    </Card>
  )
}
