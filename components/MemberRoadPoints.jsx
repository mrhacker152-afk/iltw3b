'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { ArrowLeft, Award, Bike, Calendar, ChevronRight, Edit, FileText, Pencil, Search, ShieldCheck, Users, Wallet, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { CardDialog } from '@/components/ScorecardTool'
import HistoricalScorecardFields from '@/components/HistoricalScorecardFields'
import EventExemptButton from '@/components/EventExemptButton'
import { calcScorecard, HISTORICAL_EVENT_RULES, isHistoricalScorecardYear, MIN_RIDE_YEAR } from '@/lib/scorecardPolicy'
import { clubYear } from '@/lib/clubDate'

const show = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 5 })
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '-')
const fieldClass = 'bg-zinc-900 border-zinc-700 h-9'
const MAX_YEAR = clubYear() + 10

const statusBadge = (status) => {
  if (status === 'approved') return <Badge className="bg-green-700 hover:bg-green-700">Approved</Badge>
  if (status === 'rejected') return <Badge className="bg-red-800 hover:bg-red-800">Rejected</Badge>
  return <Badge className="bg-amber-600 hover:bg-amber-600 text-black">Pending</Badge>
}

export default function MemberRoadPoints({ token }) {
  const H = useMemo(() => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }), [token])
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('points')
  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailError, setDetailError] = useState('')
  const [section, setSection] = useState('scorecards')
  const [editYear, setEditYear] = useState('')

  const loadList = useCallback(async () => {
    setError('')
    try {
      const r = await fetch('/api/admin/member-road-points', { headers: H, cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not load member road points')
      setData(j)
    } catch (e) { setError(e.message); }
  }, [H])

  const loadDetail = useCallback(async (memberId) => {
    setDetail(null)
    setDetailError('')
    try {
      const r = await fetch(`/api/admin/member-road-points/${encodeURIComponent(memberId)}`, { headers: H, cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not load member records')
      setDetail(j)
    } catch (e) { setDetailError(e.message); }
  }, [H])

  useEffect(() => { loadList() }, [loadList])
  useEffect(() => {
    if (selected) {
      setEditYear('')
      loadDetail(selected)
    }
  }, [selected, loadDetail])

  const refresh = () => {
    loadList()
    if (selected) loadDetail(selected)
  }

  const members = useMemo(() => {
    const list = [...(data?.members || [])]
    const q = search.trim().toLowerCase()
    const filtered = q ? list.filter(m => `${m.name} ${m.roadName} ${m.position} ${m.rank}`.toLowerCase().includes(q)) : list
    if (sort === 'name') return filtered.sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'records') return filtered.sort((a, b) => b.recordsTotal - a.recordsTotal || a.name.localeCompare(b.name))
    if (sort === 'pending') return filtered.sort((a, b) => b.pendingTotal - a.pendingTotal || b.rankPoints - a.rankPoints)
    return filtered.sort((a, b) => b.rankPoints - a.rankPoints || a.name.localeCompare(b.name))
  }, [data, search, sort])

  if (selected) {
    const m = detail?.member
    const listRow = data?.members?.find(x => x.id === selected)
    const rules = detail?.rules
    const exemptYears = new Set(detail?.exemptYears || [])
    const scorecards = detail?.scorecards || []
    const submissions = detail?.submissions || []
    const kmEntries = detail?.kmEntries || []
    const claims = detail?.claims || []
    const exemptions = detail?.exemptions || []
    const awards = detail?.awards || []
    const history = detail?.history || []
    const yearCards = Object.fromEntries(scorecards.map(c => [String(c.year), c]))
    const pickYear = String(editYear || clubYear())
    const pickCard = yearCards[pickYear] || null

    const sections = [
      { id: 'scorecards', label: 'Yearly scorecards', count: scorecards.length, icon: FileText },
      { id: 'submissions', label: 'Submitted scorecards', count: submissions.length, icon: Pencil },
      { id: 'km', label: 'Kilometres', count: kmEntries.length, icon: Bike },
      { id: 'claims', label: 'Subscription payments', count: claims.length, icon: Wallet },
      { id: 'exemptions', label: 'Exemptions', count: exemptions.length, icon: ShieldCheck },
      { id: 'awards', label: 'Awards & history', count: awards.length + history.length, icon: Award },
    ]

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)} className="-ml-2 mb-1 text-gray-300 hover:text-white hover:bg-zinc-800">
              <ArrowLeft size={16} className="mr-1" /> All members
            </Button>
            <h1 className="text-2xl sm:text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>
              {m?.name || listRow?.name || 'Member'}
            </h1>
            <p className="text-sm text-gray-400">
              {[m?.roadName, m?.position || 'Member', m?.rank].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-right">
            <p className="text-xs uppercase tracking-wide text-gray-400">Total Road Points</p>
            <p className="text-3xl font-bold text-red-400 tabular-nums">{show(m ? m.rankPoints : listRow?.rankPoints)}</p>
            <p className="text-xs text-gray-400">{[m?.rank || listRow?.rank || 'No rank']}</p>
          </div>
        </div>

        {detailError && (
          <Card className="bg-zinc-900/50 border-red-900">
            <CardContent className="p-4 flex items-center justify-between gap-3">
              <p className="text-red-400 text-sm">{detailError}</p>
              <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => loadDetail(selected)}>Retry</Button>
            </CardContent>
          </Card>
        )}
        {!detail && !detailError && <p className="text-gray-400">Loading member records...</p>}

        {detail && rules && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Stat label="Scorecard years saved" value={scorecards.length} sub={`${show(scorecards.reduce((s, c) => s + (Number(c.total) || 0), 0))} RP from scorecards`} />
              <Stat label="Submitted scorecards" value={submissions.length} sub={`${submissions.filter(s => s.status === 'pending').length} pending review`} />
              <Stat label="Kilometres logged" value={kmEntries.length} sub={`${show(kmEntries.reduce((s, e) => s + (Number(e.km) || 0), 0))} km recorded`} />
              <Stat label="Payment requests" value={claims.length} sub={`${claims.filter(c => c.status === 'pending').length} pending`} />
            </div>

            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">Edit yearly scorecard</h2>
                  <span className="text-xs text-gray-400">Add or change any year of this member&apos;s original RP sheet.</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="rp-year" className="text-sm text-gray-300">Ride year</label>
                  <select
                    id="rp-year"
                    value={pickYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    className="h-9 rounded-md bg-zinc-900 border border-zinc-700 text-sm px-2"
                  >
                    {Array.from({ length: MAX_YEAR - MIN_RIDE_YEAR + 1 }, (_, i) => MAX_YEAR - i).map(y => (
                      <option key={y} value={String(y)}>{y}{yearCards[String(y)] ? ` · saved ${show(yearCards[String(y)].total)} RP` : ' · not entered'}</option>
                    ))}
                  </select>
                  {exemptYears.has(Number(pickYear)) && <Badge className="bg-green-700 hover:bg-green-700">Exempt year: 0 RP</Badge>}
                  {pickCard ? <Badge variant="outline" className="border-zinc-600 text-gray-300">Saved: {show(pickCard.total)} RP</Badge> : <Badge variant="outline" className="border-zinc-600 text-gray-400">Not entered yet</Badge>}
                </div>
                <CardDialog
                  key={`${m.id}-${pickYear}-${pickCard?.total ?? 'new'}`}
                  inline
                  H={H}
                  member={{ id: m.id, name: m.name, rankPoints: m.rankPoints, exempted: exemptYears.has(Number(pickYear)), card: pickCard }}
                  year={Number(pickYear)}
                  rules={rules}
                  onSaved={refresh}
                />
              </CardContent>
            </Card>

            <div className="flex flex-wrap gap-2">
              {sections.map(s => {
                const Icon = s.icon
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSection(s.id)}
                    className={`flex items-center gap-1.5 h-10 px-3 rounded-lg border text-sm transition-colors ${section === s.id ? 'bg-red-600 border-red-500 text-white' : 'bg-zinc-900 border-zinc-800 text-gray-300 hover:border-zinc-600'}`}
                  >
                    <Icon size={15} /> {s.label} <span className="text-xs opacity-80">({s.count})</span>
                  </button>
                )
              })}
            </div>

            {section === 'scorecards' && (
              <RecordList
                empty="No yearly scorecard saved yet. Use Edit yearly scorecard above to add one."
                items={scorecards}
                render={(c) => (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-zinc-900/60 border border-zinc-800">
                    <div className="min-w-0">
                      <p className="font-medium">Ride year {c.year} {c.exempted && <Badge className="bg-green-700 hover:bg-green-700 ml-1">Exempt</Badge>}</p>
                      <p className="text-xs text-gray-400 break-words">{recordPreview(c.counts, c.km, c.modes, rules)}</p>
                      <p className="text-xs text-gray-500 mt-0.5">Updated {fmtDate(c.updatedAt)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`tabular-nums font-semibold ${Number(c.total) < 0 ? 'text-red-400' : 'text-green-400'}`}>{show(c.total)} RP</span>
                      <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => { setEditYear(String(c.year)); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
                        <Edit size={14} className="mr-1" /> Edit
                      </Button>
                    </div>
                  </div>
                )}
              />
            )}

            {section === 'submissions' && (
              <RecordList
                empty="This member has not submitted any scorecard yet."
                items={submissions}
                render={(s) => (
                  <SubmissionRecord key={s.id} sub={s} memberId={m.id} rules={rules} exemptYears={exemptYears} H={H} onSaved={refresh} />
                )}
              />
            )}

            {section === 'km' && (
              <RecordList
                empty="No kilometres submitted by this member."
                items={kmEntries}
                render={(e) => <KmRecord key={e.id} entry={e} H={H} onSaved={refresh} />}
              />
            )}

            {section === 'claims' && (
              <RecordList
                empty="No club subscription payment requests from this member."
                items={claims}
                render={(c) => <ClaimRecord key={c.id} claim={c} memberId={m.id} H={H} onSaved={refresh} />}
              />
            )}

            {section === 'exemptions' && (
              <RecordList
                empty="No exemptions for this member."
                items={exemptions}
                note="Exemptions are approved or rejected from the Exemptions tab."
                render={(ex) => (
                  <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-zinc-900/60 border border-zinc-800">
                    <div>
                      <p className="font-medium">{ex.reason || ex.type || 'Exemption'}</p>
                      <p className="text-xs text-gray-400">{ex.fromMonth || '-'} to {ex.toMonth || 'open'} {ex.note ? `· ${ex.note}` : ''}</p>
                    </div>
                    {statusBadge(ex.status)}
                  </div>
                )}
              />
            )}

            {section === 'awards' && (
              <div className="space-y-4">
                <RecordList
                  empty="No road point awards recorded."
                  items={awards}
                  note="Event and manual awards are added or removed from the Road Points tab."
                  render={(a) => (
                    <div key={a.id || `${a.date}-${a.categoryKey}-${a.kind}`} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-zinc-900/60 border border-zinc-800">
                      <div className="min-w-0">
                        <p className="font-medium break-words">{a.categoryName || a.categoryKey || a.reason || 'Award'}</p>
                        <p className="text-xs text-gray-400">{fmtDate(a.date)} {a.eventName ? `· ${a.eventName}` : ''} {a.note ? `· ${a.note}` : ''}</p>
                      </div>
                      <span className={`tabular-nums font-semibold ${Number(a.points) < 0 ? 'text-red-400' : 'text-green-400'}`}>{show(a.points)} RP</span>
                    </div>
                  )}
                />
                <div>
                  <h3 className="text-sm font-semibold text-gray-300 mb-2">Points history ({history.length})</h3>
                  <RecordList
                    empty="No points history yet."
                    items={history}
                    render={(h, i) => (
                      <div key={h.id || i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-900/40 border border-zinc-800/70 text-sm">
                        <div className="min-w-0">
                          <p className="break-words">{h.reason || h.type || 'Points change'}</p>
                          <p className="text-xs text-gray-500">{fmtDate(h.appliedAt || h.createdAt)}</p>
                        </div>
                        <div className="text-right">
                          <span className={`tabular-nums font-semibold ${Number(h.delta) < 0 ? 'text-red-400' : 'text-green-400'}`}>{Number(h.delta) > 0 ? '+' : ''}{show(h.delta)} RP</span>
                          <p className="text-xs text-gray-500">Total {show(h.after)}</p>
                        </div>
                      </div>
                    )}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Member Road Points</h1>
        <p className="text-sm text-gray-400">
          Every member&apos;s total Road Points together with all records they submitted - scorecards, kilometres, payments and exemptions. Open a member to check and edit any record.
        </p>
      </div>

      {error && (
        <Card className="bg-zinc-900/50 border-red-900">
          <CardContent className="p-4 flex items-center justify-between gap-3">
            <p className="text-red-400 text-sm">{error}</p>
            <Button size="sm" variant="outline" className="border-zinc-700" onClick={loadList}>Retry</Button>
          </CardContent>
        </Card>
      )}

      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Members" value={data.summary.members} icon={Users} />
          <Stat label="Total Road Points" value={show(data.summary.totalRP)} />
          <Stat label="Records submitted" value={data.summary.records} />
          <Stat label="Waiting for review" value={data.summary.pending} />
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-3 text-gray-400" />
          <Input
            aria-label="Search members"
            placeholder="Search by name, road name, position or rank..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-zinc-900 border-zinc-700 h-10"
          />
        </div>
        <select
          aria-label="Sort members"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="h-10 rounded-md bg-zinc-900 border border-zinc-700 text-sm px-3"
        >
          <option value="points">Sort: Highest Road Points</option>
          <option value="name">Sort: Name A-Z</option>
          <option value="records">Sort: Most records</option>
          <option value="pending">Sort: Pending review</option>
        </select>
      </div>

      {!data && !error && (
        <div className="space-y-2" aria-hidden="true">
          {[0, 1, 2, 3].map(i => <div key={i} className="h-20 rounded-lg bg-zinc-900/60 border border-zinc-800 animate-pulse" />)}
        </div>
      )}

      {data && (
        <div className="space-y-2">
          {members.map(m => (
            <button
              key={m.id}
              type="button"
              onClick={() => { setSelected(m.id); setSection('scorecards') }}
              className="w-full text-left p-3 sm:p-4 rounded-lg bg-zinc-900/60 border border-zinc-800 hover:border-red-600/60 active:border-red-500 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium break-words">
                    {m.name}
                    {m.roadName ? <span className="text-gray-400 text-sm"> · {m.roadName}</span> : null}
                  </p>
                  <p className="text-xs text-gray-400">{m.position || 'Member'} · {m.rank || 'No rank'}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <Badge variant="outline" className="border-zinc-700 text-gray-300">{m.years} scorecard{m.years === 1 ? '' : 's'}</Badge>
                    <Badge variant="outline" className="border-zinc-700 text-gray-300">{m.submissions} submitted</Badge>
                    <Badge variant="outline" className="border-zinc-700 text-gray-300">{m.kmEntries} km entr{m.kmEntries === 1 ? 'y' : 'ies'}</Badge>
                    <Badge variant="outline" className="border-zinc-700 text-gray-300">{m.claims} payment{m.claims === 1 ? '' : 's'}</Badge>
                    {m.pendingTotal > 0 && <Badge className="bg-amber-600 hover:bg-amber-600 text-black">{m.pendingTotal} pending</Badge>}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <p className="text-lg sm:text-xl font-bold text-red-400 tabular-nums">{show(m.rankPoints)}</p>
                    <p className="text-[11px] text-gray-400">RP</p>
                  </div>
                  <ChevronRight size={18} className="text-gray-500" />
                </div>
              </div>
            </button>
          ))}
          {members.length === 0 && <p className="text-center text-gray-400 py-8">No members found.</p>}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, sub, icon: Icon }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4">
      <p className="text-xs uppercase tracking-wide text-gray-400 flex items-center gap-1.5">{Icon && <Icon size={13} />}{label}</p>
      <p className="text-xl sm:text-2xl font-bold tabular-nums mt-1">{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
  )
}

function RecordList({ items, render, empty, note }) {
  if (!items.length) {
    return (
      <Card className="bg-zinc-900/40 border-zinc-800">
        <CardContent className="p-6 text-center text-sm text-gray-400">
          {empty}
          {note ? <p className="text-xs text-gray-500 mt-1">{note}</p> : null}
        </CardContent>
      </Card>
    )
  }
  return (
    <div className="space-y-2">
      {note && <p className="text-xs text-gray-500">{note}</p>}
      {items.map(render)}
    </div>
  )
}

function recordPreview(counts = {}, km = {}, modes = null, rules) {
  const parts = []
  for (const m of rules?.milestones || []) {
    const n = Number(counts?.[m.key]) || 0
    if (n) parts.push(`${m.name}: ${n}`)
  }
  for (const d of rules?.distance || []) {
    const n = Number(km?.[d.key]) || 0
    if (n) parts.push(`${d.name}: ${show(n)} km`)
  }
  if (!parts.length && modes) {
    for (const row of HISTORICAL_EVENT_RULES || []) {
      const mode = modes?.[row.key]
      if (mode === 'riding') parts.push(`${row.name}: Riding${Number(km?.[row.key]) ? ` (${show(km[row.key])} km)` : ''}`)
      else if (mode === 'attending') parts.push(`${row.name}: Attending`)
      else if (row.attendance && Number(counts?.[row.key])) parts.push(`${row.name}: ${counts[row.key]}`)
    }
  }
  return parts.length ? parts.join(' · ') : 'No entries recorded'
}

function SubmissionRecord({ sub, memberId, rules, exemptYears, H, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [counts, setCounts] = useState({})
  const [km, setKm] = useState({})
  const [modes, setModes] = useState({})
  const [exemptEvents, setExemptEvents] = useState([])
  const [busy, setBusy] = useState(false)
  const year = Number(sub.year)
  const historical = isHistoricalScorecardYear(year)
  const exempt = exemptYears.has(year)
  const eventRows = historical ? HISTORICAL_EVENT_RULES.filter((row) => !row.perKms) : (rules?.milestones || [])
  const exemptNames = eventRows.filter((row) => exemptEvents.includes(row.key)).map((row) => row.name)
  const toggleExempt = (key) => setExemptEvents((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))

  const start = () => {
    setCounts({ ...(sub.counts || {}) })
    setKm({ ...(sub.km || {}) })
    const baseModes = sub.modes ? { ...sub.modes } : {}
    if (historical && !sub.modes) {
      for (const row of HISTORICAL_EVENT_RULES) {
        if (row.attendance) continue
        if (row.perKms && Number(sub.km?.[row.key]) > 0) baseModes[row.key] = 'riding'
        else if (!row.perKms && Number(sub.counts?.[row.key]) > 0) baseModes[row.key] = 'attending'
      }
    }
    setModes(baseModes)
    setExemptEvents([...(sub.exemptEvents || [])])
    setEditing(true)
  }

  const calc = editing ? calcScorecard(rules, counts, km, year, exempt, historical ? modes : undefined, exemptEvents) : null

  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/member-road-points/${encodeURIComponent(memberId)}/submissions/${encodeURIComponent(sub.id)}`, {
        method: 'PUT', headers: H,
        body: JSON.stringify(historical ? { counts, km, modes, exemptEvents } : { counts, km, exemptEvents }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save record')
      toast.success(j.message || 'Record updated')
      setEditing(false)
      onSaved()
    } catch (e) { toast.error(e.message) }
    setBusy(false)
  }

  return (
    <div className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium flex items-center gap-2 flex-wrap">
            Ride year {sub.year} {statusBadge(sub.status)}
          </p>
          <p className="text-xs text-gray-400 break-words">{recordPreview(sub.counts, sub.km, sub.modes, rules)}</p>
          {(sub.exemptEvents || []).length > 0 && (
            <p className="text-xs text-amber-300 mt-0.5">
              Manually exempted: {[...(rules?.milestones || []), ...HISTORICAL_EVENT_RULES].filter((row, i, all) => all.findIndex((x) => x.key === row.key) === i && (sub.exemptEvents || []).includes(row.key)).map((row) => row.name).join(', ')} (0 RP each)
            </p>
          )}
          <p className="text-xs text-gray-500 mt-0.5">
            Submitted {fmtDate(sub.submittedAt)}
            {sub.reviewedByName ? ` · reviewed by ${sub.reviewedByName}` : ''}
            {sub.note ? ` · note: ${sub.note}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`tabular-nums font-semibold ${Number(sub.total) < 0 ? 'text-red-400' : 'text-green-400'}`}>{show(sub.total)} RP</span>
          {!editing && (
            <Button size="sm" variant="outline" className="border-zinc-700" onClick={start}>
              <Edit size={14} className="mr-1" /> Edit
            </Button>
          )}
        </div>
      </div>

      {editing && (
        <div className="space-y-4 border-t border-zinc-800 pt-3">
          {exempt && <p className="text-xs text-green-300">Exempt year: events stay 0 RP; kilometres still count.</p>}
          {exemptNames.length > 0 && <p className="text-xs text-amber-300">Manual exemptions: {exemptNames.join(', ')}. Those events give 0 RP; kilometres still count.</p>}
          {historical ? (
            <HistoricalScorecardFields year={year} counts={counts} setCounts={setCounts} modes={modes} setModes={setModes} km={km} setKm={setKm} calc={calc} exempt={exempt} exemptEvents={exemptEvents} onToggleExempt={toggleExempt} />
          ) : (
            <>
              <div>
                <div className="grid grid-cols-[minmax(0,1fr)_4.25rem_2.75rem] sm:grid-cols-[minmax(0,1fr)_5rem_4.5rem] gap-2 text-xs text-gray-400 px-1 mb-1">
                  <span>MILESTONES</span><span className="text-center">X TIMES</span><span className="text-right">RP(a)</span>
                </div>
                {(rules?.milestones || []).map((r) => {
                  const isExempt = exemptEvents.includes(r.key)
                  return (
                    <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_4.25rem_2.75rem] sm:grid-cols-[minmax(0,1fr)_5rem_4.5rem] gap-2 items-center py-1">
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <span className="min-w-0 text-sm leading-tight">{r.name}</span>
                        <EventExemptButton eventName={r.name} year={year} exempt={isExempt} onToggle={() => toggleExempt(r.key)} />
                      </div>
                      <Input type="number" min="0" step="1" aria-label={`${r.name} count`} value={counts[r.key] ?? ''} placeholder="0" disabled={isExempt} onChange={(e) => setCounts({ ...counts, [r.key]: e.target.value })} className={`${fieldClass} text-center disabled:cursor-not-allowed disabled:opacity-50`} />
                      <span className={`text-right text-sm font-semibold ${calc.partsA[r.key] < 0 ? 'text-red-500' : calc.partsA[r.key] > 0 ? 'text-green-500' : 'text-gray-400'}`}>{show(calc.partsA[r.key])}</span>
                    </div>
                  )
                })}
              </div>
              <div>
                <div className="grid grid-cols-[1fr_6rem_3.75rem] sm:grid-cols-[1fr_7rem_4.5rem] gap-2 text-xs text-gray-400 px-1 mb-1">
                  <span>DISTANCE CONQUERED</span><span className="text-center">TOTAL KM</span><span className="text-right">RP(b)</span>
                </div>
                {(rules?.distance || []).map((d) => (
                  <div key={d.key} className="grid grid-cols-[1fr_6rem_3.75rem] sm:grid-cols-[1fr_7rem_4.5rem] gap-2 items-center py-1">
                    <span className="text-sm">{d.name}</span>
                    <Input type="number" min="0" step="1" aria-label={`${d.name} km`} value={km[d.key] ?? ''} placeholder="0" onChange={(e) => setKm({ ...km, [d.key]: e.target.value })} className={`${fieldClass} text-center`} />
                    <span className="text-right text-sm font-semibold text-green-500">{show(calc.partsB[d.key])}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="rounded-lg bg-zinc-800/70 p-3 flex items-center justify-between text-sm">
            <span>Recalculated total for {sub.year}</span>
            <strong className={calc.total < 0 ? 'text-red-400' : 'text-green-400'}>{show(calc.total)} RP</strong>
          </div>
          {sub.status === 'approved' && (
            <p className="text-xs text-gray-400">This record is already approved, so saving will also update the member&apos;s total Road Points by the difference.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={busy} className="bg-green-700 hover:bg-green-800">{busy ? 'Saving...' : 'Save changes'}</Button>
            <Button variant="outline" className="border-zinc-700" onClick={() => setEditing(false)} disabled={busy}><X size={14} className="mr-1" /> Cancel</Button>
          </div>
        </div>
      )}
    </div>
  )
}

function KmRecord({ entry, H, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [km, setKm] = useState(entry.km)
  const [date, setDate] = useState(String(entry.date || '').slice(0, 10))
  const [note, setNote] = useState(entry.note || '')
  const [status, setStatus] = useState(entry.status || 'pending')
  const [busy, setBusy] = useState(false)

  const start = () => {
    setKm(entry.km); setDate(String(entry.date || '').slice(0, 10)); setNote(entry.note || ''); setStatus(entry.status || 'pending')
    setEditing(true)
  }

  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/km/${encodeURIComponent(entry.id)}`, {
        method: 'PUT', headers: H, body: JSON.stringify({ km, date, note, status }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save entry')
      toast.success(j.message || 'Entry updated')
      setEditing(false)
      onSaved()
    } catch (e) { toast.error(e.message) }
    setBusy(false)
  }

  return (
    <div className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium tabular-nums">{show(entry.km)} km <span className="text-gray-400 text-sm font-normal">· {fmtDate(entry.date)}</span></p>
          {entry.note && <p className="text-xs text-gray-400 break-words">{entry.note}</p>}
        </div>
        <div className="flex items-center gap-2">
          {statusBadge(entry.status)}
          {!editing && (
            <Button size="sm" variant="outline" className="border-zinc-700" onClick={start}><Edit size={14} className="mr-1" /> Edit</Button>
          )}
        </div>
      </div>
      {editing && (
        <div className="grid grid-cols-1 sm:grid-cols-[7rem_9rem_1fr_8rem] gap-2 border-t border-zinc-800 pt-2">
          <Input type="number" min="0" step="0.1" aria-label="Kilometres" value={km} onChange={(e) => setKm(e.target.value)} className={fieldClass} />
          <Input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldClass} />
          <Input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} className={fieldClass} placeholder="Note" />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-md bg-zinc-900 border border-zinc-700 text-sm px-2">
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
          <div className="flex flex-wrap gap-2 sm:col-span-4">
            <Button size="sm" onClick={save} disabled={busy} className="bg-green-700 hover:bg-green-800">{busy ? 'Saving...' : 'Save changes'}</Button>
            <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  )
}

function ClaimRecord({ claim, memberId, H, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [month, setMonth] = useState(claim.month || '')
  const [utr, setUtr] = useState(claim.utr || '')
  const [paidOn, setPaidOn] = useState(String(claim.paidOn || '').slice(0, 10))
  const [amount, setAmount] = useState(claim.amount ?? '')
  const [note, setNote] = useState(claim.note || '')
  const [busy, setBusy] = useState(false)
  const pending = claim.status === 'pending'

  const start = () => {
    setMonth(claim.month || ''); setUtr(claim.utr || ''); setPaidOn(String(claim.paidOn || '').slice(0, 10))
    setAmount(claim.amount ?? ''); setNote(claim.note || '')
    setEditing(true)
  }

  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/member-road-points/${encodeURIComponent(memberId)}/claims/${encodeURIComponent(claim.id)}`, {
        method: 'PUT', headers: H, body: JSON.stringify({ month, utr, paidOn, amount, note }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save payment request')
      toast.success(j.message || 'Payment request updated')
      setEditing(false)
      onSaved()
    } catch (e) { toast.error(e.message) }
    setBusy(false)
  }

  return (
    <div className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium flex items-center gap-2 flex-wrap">{month} {statusBadge(claim.status)}</p>
          <p className="text-xs text-gray-400 break-words">
            UTR {claim.utr || '-'} · paid {fmtDate(claim.paidOn)}{Number(claim.amount) ? ` · ₹${show(claim.amount)}` : ''}
          </p>
          {claim.note && <p className="text-xs text-gray-500 break-words">{claim.note}</p>}
        </div>
        {pending && !editing && (
          <Button size="sm" variant="outline" className="border-zinc-700" onClick={start}><Edit size={14} className="mr-1" /> Edit</Button>
        )}
      </div>
      {pending && editing && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-zinc-800 pt-2">
          <label className="text-xs text-gray-400 space-y-1">
            <span>Month</span>
            <Input type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} className={fieldClass} />
          </label>
          <label className="text-xs text-gray-400 space-y-1">
            <span>UTR / transaction ID</span>
            <Input aria-label="UTR" value={utr} onChange={(e) => setUtr(e.target.value)} className={fieldClass} />
          </label>
          <label className="text-xs text-gray-400 space-y-1">
            <span>Payment date</span>
            <Input type="date" aria-label="Payment date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={fieldClass} />
          </label>
          <label className="text-xs text-gray-400 space-y-1">
            <span>Amount (₹)</span>
            <Input type="number" min="0" step="1" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className={fieldClass} />
          </label>
          <label className="text-xs text-gray-400 space-y-1 sm:col-span-2">
            <span>Note</span>
            <Input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} className={fieldClass} />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button size="sm" onClick={save} disabled={busy} className="bg-green-700 hover:bg-green-800">{busy ? 'Saving...' : 'Save changes'}</Button>
            <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
          </div>
          <p className="text-xs text-gray-500 sm:col-span-2">Approve or reject this request from the Subscriptions tab. Approved and rejected requests cannot be edited.</p>
        </div>
      )}
    </div>
  )
}
