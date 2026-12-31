'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { MemberDialog } from '@/components/SubscriptionManager'
import ScorecardTool, { CardDialog } from '@/components/ScorecardTool'
import { downloadExcel } from '@/components/RpExportTool'
import { MIN_RIDE_YEAR } from '@/lib/scorecardPolicy'
import {
  Search, UserCog, Plus, Minus, Calendar, Wallet, ClipboardList, Trophy,
  Save, CheckCircle, RefreshCw, MapPin, Phone, Mail, Award, Users, AlertTriangle,
  Download, FileSpreadsheet
} from 'lucide-react'

const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })
const asList = (x) => (Array.isArray(x) ? x : [])
const SESSION_LABELS = { sunday_ride: 'Sunday Ride', club_meeting: 'Club Meeting' }

const EMPTY_FORM = {
  name: '', roadName: '', rank: '', position: '', chapter: '', bike: '',
  status: 'active', phone: '', email: '', memberType: 'prospect', newPassword: ''
}

function MemberPicker({ members, selectedId, onSelect }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    const filtered = t
      ? members.filter((m) => [m.name, m.roadName, m.email, m.phone, m.rank].some((v) => String(v || '').toLowerCase().includes(t)))
      : members
    return filtered.slice(0, 60)
  }, [members, q])

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search member by name, road name, email or phone..."
          className="pl-9 bg-zinc-900 border-zinc-700"
          aria-label="Search members"
        />
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-800 divide-y divide-zinc-800">
        {list.length === 0 && <p className="p-3 text-sm text-gray-400">No members found</p>}
        {list.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onSelect(m.id)}
            className={`w-full text-left p-3 flex items-center justify-between gap-3 hover:bg-zinc-800/70 ${selectedId === m.id ? 'bg-zinc-800' : ''}`}
          >
            <div className="min-w-0">
              <p className="font-medium truncate">{m.name}</p>
              <p className="text-xs text-gray-400 break-words">
                {[m.roadName, m.position, m.chapter].filter(Boolean).join(' · ') || m.email || '—'}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-sm font-semibold text-red-400">{show(m.rankPoints)} RP</p>
              <p className="text-xs text-gray-400">{m.rank || 'No rank'}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

export default function MemberManager({ token }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [members, setMembers] = useState([])
  const [ranks, setRanks] = useState([])
  const [positions, setPositions] = useState([])
  const [chapters, setChapters] = useState([])
  const [categories, setCategories] = useState([])
  const [sessions, setSessions] = useState([])
  const [subSettings, setSubSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState('')
  const [changing, setChanging] = useState(false)

  const selected = members.find((m) => m.id === selectedId) || null

  const loadMembers = useCallback(async () => {
    const r = await fetch('/api/admin/members', { headers: H })
    if (r.ok) {
      const list = asList(await r.json())
      setMembers(list)
      setSelectedId((cur) => cur || list[0]?.id || '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const loadSessions = useCallback(async () => {
    const [a, b] = await Promise.all([
      fetch('/api/admin/attendance-sessions?type=sunday_ride', { headers: H }),
      fetch('/api/admin/attendance-sessions?type=club_meeting', { headers: H })
    ])
    const sa = a.ok ? asList(await a.json()) : []
    const sb = b.ok ? asList(await b.json()) : []
    setSessions([...sa, ...sb].sort((x, y) => String(y.date).localeCompare(String(x.date))).slice(0, 30))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [rk, ps, ch, cats, st] = await Promise.all([
          fetch('/api/ranks').then((r) => (r.ok ? r.json() : [])),
          fetch('/api/positions').then((r) => (r.ok ? r.json() : [])),
          fetch('/api/chapters').then((r) => (r.ok ? r.json() : [])),
          fetch('/api/admin/rp/categories', { headers: H }).then((r) => (r.ok ? r.json() : [])),
          fetch('/api/subscriptions/settings', { headers: H }).then((r) => (r.ok ? r.json() : null))
        ])
        if (!alive) return
        setRanks(asList(rk)); setPositions(asList(ps)); setChapters(asList(ch))
        setCategories(asList(cats)); setSubSettings(st)
        await Promise.all([loadMembers(), loadSessions()])
      } catch (e) {
        console.error(e)
      }
      if (alive) setLoading(false)
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refreshAll = async () => {
    await Promise.all([loadMembers(), loadSessions()])
  }

  const pick = (id) => {
    setSelectedId(id)
    setChanging(false)
  }

  if (loading) return <p className="text-gray-400">Loading members...</p>

  return (
    <div className="space-y-5 max-w-6xl">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Member Manager</h1>
        <p className="text-gray-400">Pick a member and manage everything for them in one place: RP points, rank, membership status, event and attendance points, club subscription, exemptions, and yearly scorecards.</p>
      </div>

      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2"><UserCog size={18} className="text-red-500" />Select member</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {selected && !changing ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <p className="text-xl font-bold">{selected.name}{selected.roadName ? ` (“${selected.roadName}”)` : ''}</p>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge className="bg-red-600">{selected.rank || 'No rank'}</Badge>
                  <span className="text-red-400 font-semibold">{show(selected.rankPoints)} RP</span>
                  <span className="text-gray-400">{selected.position || 'Member'}</span>
                  <span className="text-gray-400">{selected.memberType === 'member' ? 'Full Member' : 'Prospect'}</span>
                  <span className="text-gray-400 capitalize">{selected.status || 'active'}</span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400 pt-1">
                  {selected.email && <span className="inline-flex items-center gap-1"><Mail size={12} />{selected.email}</span>}
                  {selected.phone && <span className="inline-flex items-center gap-1"><Phone size={12} />{selected.phone}</span>}
                  {selected.chapter && <span className="inline-flex items-center gap-1"><MapPin size={12} />{selected.chapter}</span>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <ExportMemberButton token={token} member={selected} />
                <Button variant="outline" className="border-zinc-700" onClick={() => setChanging(true)}>Change member</Button>
              </div>
            </div>
          ) : (
            <MemberPicker members={members} selectedId={selectedId} onSelect={pick} />
          )}
        </CardContent>
      </Card>

      {selected && (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <ManualRpCard token={token} member={selected} onDone={loadMembers} />
            <EditMemberCard token={token} member={selected} ranks={ranks} positions={positions} chapters={chapters} onSaved={loadMembers} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <EventPointsCard token={token} member={selected} categories={categories} onDone={loadMembers} />
            <AttendanceSessionsCard token={token} member={selected} sessions={sessions} onDone={refreshAll} />
          </div>

          <MemberDialog key={`sub-${selected.id}`} H={H} memberId={selected.id} year={new Date().getFullYear()} settings={subSettings} inline onClose={() => {}} />

          <YearlyScorecardCard token={token} member={selected} onDone={loadMembers} />

          <RpToolsCard token={token} />

          <RulesReference ranks={ranks} />
        </>
      )}
    </div>
  )
}

function ExportMemberButton({ token, member }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await downloadExcel(`/api/admin/rp-export?memberId=${encodeURIComponent(member.id)}`, token, `ILTMC-RP-${member.name}.xlsx`)
      toast.success('Excel downloaded')
    } catch (e) { toast.error(e.message) }
    setBusy(false)
  }
  return (
    <Button variant="outline" className="border-zinc-700" onClick={run} disabled={busy}>
      <FileSpreadsheet size={14} className="mr-1" />{busy ? 'Exporting...' : 'Export Excel'}
    </Button>
  )
}

function RpToolsCard({ token }) {
  const [busy, setBusy] = useState(false)
  const [showScorecard, setShowScorecard] = useState(false)
  const exportAll = async () => {
    setBusy(true)
    try {
      await downloadExcel('/api/admin/rp-export', token, 'ILTMC-RP-Sheet-All-Members.xlsx')
      toast.success('Excel downloaded')
    } catch (e) { toast.error(e.message) }
    setBusy(false)
  }
  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardContent className="p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">RP sheets &amp; club-wide scorecard</h2>
          <p className="text-sm text-gray-400">Download every member&apos;s RP sheet as Excel, or open the yearly scorecard for all members and edit the scoring rules.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={exportAll} disabled={busy} className="bg-green-700 hover:bg-green-800">
            <Download size={14} className="mr-1" />{busy ? 'Exporting...' : 'Export all members to Excel'}
          </Button>
          <Button variant="outline" className="border-zinc-700" onClick={() => setShowScorecard((v) => !v)}>
            <Award size={14} className="mr-1" />{showScorecard ? 'Hide' : 'Open'} yearly scorecard &amp; rules
          </Button>
        </div>
        {showScorecard && <div className="pt-2"><ScorecardTool token={token} /></div>}
      </CardContent>
    </Card>
  )
}

function ManualRpCard({ token, member, onDone }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [direction, setDirection] = useState('increase')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const n = Number(value)
    if (!Number.isFinite(n) || n <= 0) return toast.error('Enter a number of points greater than 0')
    if (!reason.trim()) return toast.error('Enter a reason')
    setBusy(true)
    try {
      const res = await fetch('/api/admin/rank-points/manual', {
        method: 'POST',
        headers: H,
        body: JSON.stringify({ memberId: member.id, delta: direction === 'increase' ? n : -n, reason: reason.trim() })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not update RP points')
      toast.success(data.message || `RP points ${direction === 'increase' ? 'added' : 'reduced'}`)
      setValue(''); setReason('')
      await onDone()
    } catch (e) {
      toast.error(e.message)
    }
    setBusy(false)
  }

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><Award size={18} className="text-yellow-500" />Manual RP adjustment</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-gray-400">Current: <strong className="text-white">{show(member.rankPoints)} RP</strong> · {member.rank || 'No rank'}</p>
        <div className="flex gap-2">
          <Button
            type="button"
            onClick={() => setDirection('increase')}
            className={direction === 'increase' ? 'bg-green-700 hover:bg-green-800 text-white' : 'bg-zinc-800 text-gray-300 hover:bg-zinc-700'}
          ><Plus size={14} className="mr-1" />Increase</Button>
          <Button
            type="button"
            onClick={() => setDirection('decrease')}
            className={direction === 'decrease' ? 'bg-red-700 hover:bg-red-800 text-white' : 'bg-zinc-800 text-gray-300 hover:bg-zinc-700'}
          ><Minus size={14} className="mr-1" />Reduce</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="mm-rp-value">Points</Label>
            <Input id="mm-rp-value" type="number" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} className="bg-zinc-900 border-zinc-700" placeholder="e.g. 2.5" />
          </div>
          <div>
            <Label htmlFor="mm-rp-reason">Reason</Label>
            <Input id="mm-rp-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="bg-zinc-900 border-zinc-700" placeholder="Why is RP changed?" />
          </div>
        </div>
        <Button onClick={submit} disabled={busy} className="bg-green-700 hover:bg-green-800 text-white">
          {busy ? 'Saving...' : `${direction === 'increase' ? 'Add' : 'Reduce'} RP for ${member.name}`}
        </Button>
      </CardContent>
    </Card>
  )
}

function EditMemberCard({ token, member, ranks, positions, chapters, onSaved }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [form, setForm] = useState(EMPTY_FORM)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setForm({
      name: member.name || '', roadName: member.roadName || '', rank: member.rank || '',
      position: member.position || '', chapter: member.chapter || '', bike: member.bike || '',
      status: member.status || 'active', phone: member.phone || '', email: member.email || '',
      memberType: member.memberType || 'prospect', newPassword: ''
    })
  }, [member.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const save = async () => {
    if (!form.name.trim()) return toast.error('Member name is required')
    setBusy(true)
    try {
      const payload = { ...form }
      if (!payload.newPassword) delete payload.newPassword
      const res = await fetch(`/api/admin/members/${member.id}`, { method: 'PUT', headers: H, body: JSON.stringify(payload) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save member')
      toast.success('Member updated')
      set('newPassword', '')
      await onSaved()
    } catch (e) {
      toast.error(e.message)
    }
    setBusy(false)
  }

  const sel = 'h-10 w-full rounded-md bg-zinc-900 border border-zinc-700 px-3 text-sm text-white'

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><Users size={18} className="text-blue-400" />Profile, rank & membership status</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor="mm-name">Name</Label><Input id="mm-name" value={form.name} onChange={(e) => set('name', e.target.value)} className="bg-zinc-900 border-zinc-700" /></div>
          <div><Label htmlFor="mm-road">Road name</Label><Input id="mm-road" value={form.roadName} onChange={(e) => set('roadName', e.target.value)} className="bg-zinc-900 border-zinc-700" /></div>
          <div>
            <Label htmlFor="mm-type">Membership stage</Label>
            <select id="mm-type" value={form.memberType} onChange={(e) => set('memberType', e.target.value)} className={sel}>
              <option value="prospect">Prospect</option>
              <option value="member">Member</option>
            </select>
          </div>
          <div>
            <Label htmlFor="mm-status">Status</Label>
            <select id="mm-status" value={form.status} onChange={(e) => set('status', e.target.value)} className={sel}>
              <option value="active">Active</option>
              <option value="veteran">Veteran</option>
              <option value="inactive">Inactive</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
          <div>
            <Label htmlFor="mm-rank">Rank</Label>
            <select id="mm-rank" value={form.rank} onChange={(e) => set('rank', e.target.value)} className={sel}>
              <option value="">No rank</option>
              {ranks.map((r) => <option key={r.id || r.name} value={r.name}>{r.name}</option>)}
              {form.rank && !ranks.some((r) => r.name === form.rank) && <option value={form.rank}>{form.rank}</option>}
            </select>
          </div>
          <div>
            <Label htmlFor="mm-pos">Position</Label>
            <select id="mm-pos" value={form.position} onChange={(e) => set('position', e.target.value)} className={sel}>
              <option value="">Member</option>
              {positions.map((p) => <option key={p.id || p.name} value={p.name}>{p.name}</option>)}
              {form.position && !positions.some((p) => p.name === form.position) && <option value={form.position}>{form.position}</option>}
            </select>
          </div>
          <div>
            <Label htmlFor="mm-chapter">Chapter</Label>
            <select id="mm-chapter" value={form.chapter} onChange={(e) => set('chapter', e.target.value)} className={sel}>
              <option value="">—</option>
              {chapters.map((c) => <option key={c.id || c.name} value={c.name || c.title}>{c.name || c.title}</option>)}
              {form.chapter && !chapters.some((c) => (c.name || c.title) === form.chapter) && <option value={form.chapter}>{form.chapter}</option>}
            </select>
          </div>
          <div><Label htmlFor="mm-bike">Bike</Label><Input id="mm-bike" value={form.bike} onChange={(e) => set('bike', e.target.value)} className="bg-zinc-900 border-zinc-700" /></div>
          <div><Label htmlFor="mm-phone">Phone</Label><Input id="mm-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} className="bg-zinc-900 border-zinc-700" /></div>
          <div><Label htmlFor="mm-email">Email</Label><Input id="mm-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} className="bg-zinc-900 border-zinc-700" /></div>
          <div><Label htmlFor="mm-pw">New password (optional)</Label><Input id="mm-pw" type="password" value={form.newPassword} onChange={(e) => set('newPassword', e.target.value)} className="bg-zinc-900 border-zinc-700" placeholder="Leave blank to keep" /></div>
        </div>
        <Button onClick={save} disabled={busy} className="bg-red-600 hover:bg-red-700">
          <Save size={14} className="mr-1" />{busy ? 'Saving...' : 'Save member details'}
        </Button>
      </CardContent>
    </Card>
  )
}

function EventPointsCard({ token, member, categories, onDone }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [categoryKey, setCategoryKey] = useState('')
  const [units, setUnits] = useState('1')
  const [km, setKm] = useState('')
  const [busy, setBusy] = useState(false)
  const [yearAwards, setYearAwards] = useState([])
  const year = new Date().getFullYear()

  const cat = categories.find((c) => c.key === categoryKey)
  const sel = 'h-10 w-full rounded-md bg-zinc-900 border border-zinc-700 px-3 text-sm text-white'

  const loadMine = async (memberId) => {
    try {
      const r = await fetch(`/api/admin/rp/awards?year=${year}&memberId=${encodeURIComponent(memberId)}`, { headers: { Authorization: `Bearer ${token}` } })
      if (r.ok) setYearAwards(await r.json())
    } catch (e) { /* ignore */ }
  }
  useEffect(() => { setYearAwards([]); loadMine(member.id) }, [member.id, year])
  useEffect(() => { if (!categoryKey && categories.length) setCategoryKey(categories[0].key) }, [categories, categoryKey])

  const mine = yearAwards.filter((a) => a.categoryKey === categoryKey && a.kind === 'award')
  const counted = mine.length
  const pendingCount = mine.filter((a) => a.pendingMinimum).length
  const earned = Math.round(mine.reduce((s, a) => s + (Number(a.pointsApplied) || 0), 0) * 100) / 100
  const atLimit = cat && cat.maxPerYear > 0 && counted >= cat.maxPerYear
  const unitWord = cat?.key === 'ilt_charity' ? 'ride' : cat?.key === 'club_meeting' ? 'meeting' : 'event'
  const condition = cat
    ? (cat.minRequired > 1 ? `Attending < ${cat.minRequired}` : cat.minRequired === 1 ? 'Not attending' : 'No impact')
    : ''

  const submit = async () => {
    if (!categoryKey) return toast.error('Choose a points type')
    setBusy(true)
    try {
      const res = await fetch('/api/admin/rp/award', {
        method: 'POST', headers: H,
        body: JSON.stringify({ memberId: member.id, categoryKey, units: Number(units) || 1, km: cat?.perUnit ? km : undefined })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not award points')
      toast.success(data.message || 'Points awarded')
      await loadMine(member.id)
      await onDone()
    } catch (e) {
      toast.error(e.message)
    }
    setBusy(false)
  }

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><Trophy size={18} className="text-yellow-500" />Event Points</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-gray-400">Award event points (or a ride-distance award) to {member.name}.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="mm-cat">Points type</Label>
            <select id="mm-cat" value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)} className={sel}>
              {categories.map((c) => <option key={c.key} value={c.key}>{c.name} (+{c.points}{c.perUnit ? ' / 5,000 km' : ''})</option>)}
            </select>
          </div>
          {cat?.perUnit ? (
            <div><Label htmlFor="mm-km">Distance (km)</Label><Input id="mm-km" type="number" min="0" step="1" value={km} onChange={(e) => setKm(e.target.value)} className="bg-zinc-900 border-zinc-700" placeholder="Total kilometres" /></div>
          ) : (
            <div><Label htmlFor="mm-units">Times / units</Label><Input id="mm-units" type="number" min="1" step="1" value={units} onChange={(e) => setUnits(e.target.value)} className="bg-zinc-900 border-zinc-700" /><p className="text-xs text-gray-400 mt-1">How many {unitWord}s to add at once; each counts toward the yearly total.</p></div>
          )}
        </div>
        {cat && (
          <div className="rounded-md border border-zinc-800 bg-zinc-900/70 p-3 text-sm space-y-1.5">
            <p className="font-medium text-gray-200">Rule: {cat.name}</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-300">
              <span>Road points: <strong className="text-gray-100">+{cat.points}{cat.perUnit ? ' per 5,000 km' : ` per ${unitWord}`}</strong></span>
              <span>Negative impact: <strong className="text-gray-100">{Number(cat.penalty) ? cat.penalty : 'None'}</strong></span>
              <span>Total in ride year: <strong className="text-gray-100">{cat.maxPerYear > 0 ? cat.maxPerYear : 'No limit'}</strong></span>
              <span>Condition: <strong className="text-gray-100">{condition}</strong></span>
            </div>
            <p className="text-xs text-gray-300 pt-1 border-t border-zinc-800">
              {year}: <strong className="text-gray-100">{counted}{cat.maxPerYear > 0 ? ` of ${cat.maxPerYear}` : ''}</strong> counted · <strong className="text-gray-100">{earned} RP</strong> awarded
              {cat.minRequired > 1 && (pendingCount > 0
                ? <> · <span className="text-yellow-400">Pending — {cat.minRequired - counted > 0 ? `${cat.minRequired - counted} more ${unitWord}(s) needed for the first 0.5 RP` : 'minimum met'}</span></>
                : counted >= cat.minRequired
                  ? <> · <span className="text-green-400">Minimum reached, points applied</span></>
                  : null)}
              {cat.minRequired === 1 && counted === 0 && <> · <span className="text-red-400">Not attended yet — {cat.penalty} penalty applies at year end</span></>}
              {atLimit && <> · <span className="text-yellow-400">Yearly limit reached</span></>}
            </p>
            {cat.minRequired > 1 && pendingCount === 0 && counted < cat.minRequired && (
              <p className="text-xs text-yellow-400">{cat.key === 'ilt_charity'
                ? `${cat.points} RP once ${cat.minRequired} ${unitWord}s are attended (10 stays ${cat.points}); fewer than ${cat.minRequired} ${unitWord}s gets ${cat.penalty} RP instead.`
                : cat.key === 'club_meeting'
                  ? `${cat.points} RP once ${cat.minRequired} ${unitWord}s are attended (no extra at 10); fewer than ${cat.minRequired} ${unitWord}s gets ${cat.penalty} RP instead.`
                  : `Minimum ${cat.minRequired} attended per ride year before any of these points are applied.`}</p>
            )}
            <p className="text-xs text-gray-400">Negative impact is applied from Road Points → Year-end Penalties.</p>
          </div>
        )}
        <Button onClick={submit} disabled={busy || !categories.length} className="bg-green-700 hover:bg-green-800 text-white">
          {busy ? 'Awarding...' : `Award points to ${member.name}`}
        </Button>
      </CardContent>
    </Card>
  )
}

function AttendanceSessionsCard({ token, member, sessions, onDone }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [busyId, setBusyId] = useState('')

  const toggle = async (s) => {
    const ids = asList(s.attendeeIds)
    const has = ids.includes(member.id)
    const nextIds = has ? ids.filter((x) => x !== member.id) : [...ids, member.id]
    setBusyId(s.id)
    try {
      const res = await fetch(`/api/admin/attendance-sessions/${s.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ memberIds: nextIds }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not update attendance')
      toast.success(has ? 'Attendance removed and points reversed' : 'Attendance marked and points awarded')
      await onDone()
    } catch (e) {
      toast.error(e.message)
    }
    setBusyId('')
  }

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><Calendar size={18} className="text-blue-400" />Ride & meeting attendance</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-gray-400">Mark {member.name} attended a Sunday ride or club meeting session; points are awarded or reversed automatically.</p>
        {sessions.length === 0 && <p className="text-sm text-gray-400">No attendance sessions yet.</p>}
        <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-800 divide-y divide-zinc-800">
          {sessions.map((s) => {
            const attended = asList(s.attendeeIds).includes(member.id)
            return (
              <div key={s.id} className="p-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{s.title || SESSION_LABELS[s.type] || s.type}</p>
                  <p className="text-xs text-gray-400">{SESSION_LABELS[s.type] || s.type} · {s.date} · {asList(s.attendeeIds).length} attended</p>
                </div>
                <Button
                  size="sm"
                  disabled={busyId === s.id}
                  onClick={() => toggle(s)}
                  className={attended ? 'bg-green-700 hover:bg-green-800 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-gray-200'}
                  aria-label={attended ? `Remove attendance for ${member.name}` : `Mark attendance for ${member.name}`}
                >
                  {attended ? <><CheckCircle size={14} className="mr-1" />Attended</> : 'Mark attended'}
                </Button>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function YearlyScorecardCard({ token, member, onDone }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  const [yearText, setYearText] = useState(String(currentYear))
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const r = await fetch(`/api/admin/scorecard?year=${year}`, { headers: H })
    if (r.ok) setData(await r.json())
    setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, token])

  useEffect(() => { load() }, [load])

  const row = data?.members?.find((m) => m.id === member.id) || null

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><ClipboardList size={18} className="text-green-400" />Yearly scorecard points</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-end gap-2">
          <div className="w-32">
            <Label htmlFor="mm-year">Ride year</Label>
            <Input
              id="mm-year"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              value={yearText}
              onChange={(e) => {
                const text = e.target.value.replace(/[^0-9]/g, '').slice(0, 4)
                setYearText(text)
                const v = parseInt(text, 10)
                if (Number.isFinite(v) && v >= MIN_RIDE_YEAR && v <= 2100) setYear(v)
              }}
              onBlur={() => {
                const v = parseInt(yearText, 10)
                const fixed = Number.isFinite(v) ? Math.min(2100, Math.max(MIN_RIDE_YEAR, v)) : year
                setYear(fixed)
                setYearText(String(fixed))
              }}
              className="bg-zinc-900 border-zinc-700"
            />
          </div>
          <Button variant="outline" className="border-zinc-700" onClick={load} aria-label="Reload scorecard"><RefreshCw size={14} /></Button>
        </div>
        {loading && <p className="text-sm text-gray-400">Loading scorecard...</p>}
        {!loading && !row && <p className="text-sm text-gray-400">Could not load the scorecard for {member.name}.</p>}
        {!loading && row && data?.rules && (
          <CardDialog
            key={`${member.id}-${year}`}
            H={H}
            inline
            member={row}
            year={year}
            rules={data.rules}
            onClose={() => {}}
            onSaved={async () => { await load(); await onDone() }}
          />
        )}
      </CardContent>
    </Card>
  )
}

function RulesReference({ ranks }) {
  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><AlertTriangle size={18} className="text-yellow-500" />Club rules quick reference</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-2 text-sm">
        <div className="space-y-1.5">
          <p className="font-semibold text-gray-200">Ranks by RP</p>
          <p className="text-gray-400">Rubble &lt; 10 · Rock 11–25 · Iron 26–35 · Iron Clad 36–50 · Boulder 51–75 · Shot Gun 76–100 · Gunner &gt; 100</p>
          <p className="font-semibold text-gray-200 pt-2">Process of membership</p>
          <p className="text-gray-400">Apply → Prospect → attend Moto events → earn at least 10 RP → complete 12-month riding period → Nomination Phases 1 &amp; 2 → member vote Yes → Membership approved.</p>
        </div>
        <div className="space-y-1.5">
          <p className="font-semibold text-gray-200">Event points</p>
          <p className="text-gray-400">RE Rider Mania / Moto Verse +5 (min 1) · BOBMC Rider Mania +5 (−2 if not attending) · Near NERM +4 (−2.5 if not attending) · International Moto Event +4 · National Moto Event +3 · NE Club Events +2 (−0.25 if not attending, max 6) · ILT Club Events +1 (−2 if not attending) · ILT Charity / Club Rides +0.5 once 5 rides are attended (10 stays 0.5; −0.5 if under 5) · International ride +0.5 per 5,000 km · Inter-state ride +0.25 per 5,000 km · Intra-state ride +0.15 per 5,000 km · Club meeting attendance +1 once 5 meetings are attended (10 stays 1; −1 if under 5).</p>
          <p className="font-semibold text-gray-200 pt-2">Subscription &amp; exceptions</p>
          <p className="text-gray-400">On-time club subscription +1. Pending over 3 / 6 / 12 months: −0.25 / −0.5 / demotion to previous rank with no current riding-year RP. Exceptions (marriage 6 months, death/hospitalisation, parenthood 9 months, accidents, armed services, exams 3 months) apply only when CS is paid on time.</p>
        </div>
        {ranks.length > 0 && (
          <div className="sm:col-span-2">
            <p className="font-semibold text-gray-200 mb-1">Configured ranks</p>
            <div className="flex flex-wrap gap-2">
              {ranks.map((r) => <Badge key={r.id || r.name} variant="outline" className="border-zinc-700 text-gray-300">{r.name}</Badge>)}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
