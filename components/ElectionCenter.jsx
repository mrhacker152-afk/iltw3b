'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import {
  Vote, ShieldCheck, CheckCircle2, Clock, Loader2, Users, Eye, RefreshCw, Lock, Trophy, Search, X, Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatCountdown } from '@/lib/electionPolicy'

const PHASE_META = {
  draft: { label: 'Draft', cls: 'bg-zinc-700/40 text-gray-200 border-zinc-600' },
  upcoming: { label: 'Scheduled', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  open: { label: 'Voting open', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  ended: { label: 'Voting ended', cls: 'bg-zinc-700/40 text-gray-200 border-zinc-600' },
  closed: { label: 'Closed', cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
}

function PhaseBadge({ phase }) {
  const meta = PHASE_META[phase] || PHASE_META.draft
  return <Badge variant="outline" className={meta.cls}>{meta.label}</Badge>
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function dayLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
  if (!m) return '15 January'
  return `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}`
}

function istInput(iso, fallback = '') {
  const ms = new Date(iso || '').getTime()
  if (!Number.isFinite(ms)) return fallback
  const d = new Date(ms + 330 * 60000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

function istInputToIso(local) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(local || ''))) return null
  const ms = new Date(`${local}:00+05:30`).getTime()
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function phaseMessage(election, phase) {
  const start = election.votingStartLabel || dayLabel(election.votingDate)
  const end = election.votingEndLabel || dayLabel(election.votingDate)
  if (phase === 'upcoming') return `Voting opens ${start} and closes ${end}.`
  if (phase === 'open') return `Voting is open until ${end}. Choose any other registered member for each seat below. Results appear only after voting is closed.`
  if (phase === 'ended') return `Voting time ended ${end}. Results will be shown once the admin, President or Vice President closes voting.`
  if (phase === 'closed') return 'Voting has been closed. Results are now visible to all members.'
  return 'This election is still being arranged. Publish it to show voting to members.'
}

function ArrangePanel({ selected, busy, onStatus, onVotingWindow, onRefresh }) {
  const savedStart = istInput(selected.votingStartAt, `${selected.year}-01-15T00:00`)
  const savedEnd = istInput(selected.votingEndAt, `${selected.year}-01-15T23:59`)
  const [start, setStart] = useState(savedStart)
  const [end, setEnd] = useState(savedEnd)
  useEffect(() => { setStart(savedStart); setEnd(savedEnd) }, [savedStart, savedEnd])
  const dirty = start !== savedStart || end !== savedEnd
  const startIso = istInputToIso(start)
  const endIso = istInputToIso(end)
  const invalidRange = !startIso || !endIso || new Date(endIso).getTime() <= new Date(startIso).getTime()
  return (
    <Card className="bg-zinc-900/70 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-base text-white flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-red-400" /> Arrange election
        </CardTitle>
        <CardDescription className="text-gray-400">
          Only the admin, President and Vice President can arrange the election. There are no fixed candidates: every registered member can be voted for, and members cannot vote for themselves. Pick when voting starts and ends (IST); the default is the whole of 15 January. Results stay hidden and appear to members only after voting is closed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 sm:p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="election-voting-start" className="block text-sm font-medium text-white mb-2">
                Voting starts (IST)
              </label>
              <Input
                id="election-voting-start"
                type="datetime-local"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="bg-zinc-900 border-zinc-700 text-white min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="election-voting-end" className="block text-sm font-medium text-white mb-2">
                Voting ends (IST)
              </label>
              <Input
                id="election-voting-end"
                type="datetime-local"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="bg-zinc-900 border-zinc-700 text-white min-h-[44px]"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => onVotingWindow(startIso, endIso)}
              disabled={!!busy || !dirty || invalidRange}
              variant="outline"
              className="min-h-[44px] sm:min-h-0 border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700"
            >
              {busy === 'date' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null} Save times
            </Button>
          </div>
          <p className="text-xs text-gray-400">
            {invalidRange && dirty
              ? 'End time must be after the start time.'
              : `Members can vote from ${selected.votingStartLabel || savedStart} to ${selected.votingEndLabel || savedEnd}, within ${selected.year}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selected.status === 'draft' && (
            <Button type="button" onClick={() => onStatus('active')} disabled={!!busy} className="min-h-[44px] sm:min-h-0 bg-emerald-700 hover:bg-emerald-600 text-white">
              {busy === 'active' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null} Publish election
            </Button>
          )}
          {selected.status === 'active' && (
            <Button type="button" onClick={() => onStatus('closed')} disabled={!!busy} variant="outline" className="min-h-[44px] sm:min-h-0 border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20">
              {busy === 'closed' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null} Close voting
            </Button>
          )}
          {selected.status === 'closed' && (
            <Button type="button" onClick={() => onStatus('active')} disabled={!!busy} variant="outline" className="min-h-[44px] sm:min-h-0 border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700">
              Reopen voting
            </Button>
          )}
          <Button type="button" onClick={onRefresh} disabled={!!busy} variant="ghost" className="min-h-[44px] sm:min-h-0 text-gray-300 hover:text-white hover:bg-zinc-800" aria-label="Refresh election data">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Ballot({ selected, members, me, busyKey, onVote }) {
  const [query, setQuery] = useState('')
  const others = useMemo(() => members.filter((m) => m.id !== me.id), [members, me.id])
  const needle = query.trim().toLowerCase()
  const visible = needle ? others.filter((m) => String(m.name || '').toLowerCase().includes(needle)) : others

  return (
    <Card className="bg-zinc-900/70 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-base text-white flex items-center gap-2">
          <Vote className="h-4 w-4 text-red-400" /> Cast your vote
        </CardTitle>
        <CardDescription className="text-gray-400">
          Vote for any other registered member for each seat. No one can vote for themselves. You can change your vote until voting closes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {others.length === 0 ? (
          <p className="text-sm text-gray-400">There are no other registered members to vote for yet.</p>
        ) : (
          <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" aria-hidden="true" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search members by name..."
                aria-label="Search members by name"
                className="bg-zinc-900 border-zinc-700 text-white pl-9 pr-9 min-h-[44px]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 text-gray-400 hover:text-white hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {selected.positions.map((seat) => {
              const mine = selected.myBallot?.[seat.key] || ''
              return (
                <div key={seat.key} role="radiogroup" aria-label={seat.label} className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <p className="font-semibold text-white">{seat.label}</p>
                    {mine && <span className="text-xs text-emerald-300 inline-flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" /> Your vote is recorded</span>}
                  </div>
                  {visible.length === 0 ? (
                    <p className="text-sm text-gray-400">No members match &ldquo;{query}&rdquo;.</p>
                  ) : (
                    <div className="grid gap-2 max-h-80 overflow-y-auto pr-1">
                      {visible.map((m) => {
                        const chosen = mine === m.id
                        const key = `${seat.key}:${m.id}`
                        return (
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={chosen}
                            disabled={!!busyKey}
                            onClick={() => onVote(seat.key, m.id)}
                            className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                              chosen ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-zinc-700 bg-zinc-900 hover:bg-zinc-800'
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-white">{m.name}</span>
                              {(m.position || m.chapter) && (
                                <span className="block truncate text-xs text-gray-400">
                                  {[m.position, m.chapter].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-xs">
                              {busyKey === key ? (
                                <Loader2 className="h-4 w-4 animate-spin text-gray-300" />
                              ) : chosen ? (
                                <span className="text-emerald-300 font-medium">Voted</span>
                              ) : (
                                <span className="text-gray-300">Vote</span>
                              )}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Results({ selected, registeredVoters, me, mode, busyKey, onTiebreak, live = false }) {
  const results = selected.results || []
  const turnout = selected.turnout
  const canBreakTie = mode === 'member' && !!me?.isPresident && selected.status === 'closed'
  return (
    <Card className="bg-zinc-900/70 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-base text-white flex items-center gap-2">
          <Eye className="h-4 w-4 text-red-400" /> {live ? 'Live voting ratio — visible to admin, President and Vice President only' : 'Results — full transparency'}
        </CardTitle>
        <CardDescription className="text-gray-400">
          {live
            ? `Voting is still in progress; members cannot see these numbers until voting is closed. Each candidate's vote share and the name of every member who voted for them are shown below.`
            : `Voting closed ${selected.votingEndLabel || dayLabel(selected.votingDate)}. Every vote, count and voter is shown to all members.`}
          {' '}{registeredVoters > 0 ? `${registeredVoters} registered member${registeredVoters === 1 ? '' : 's'} could vote.` : ''}
          {turnout ? ` ${turnout.voted} of ${turnout.eligible} have voted so far (${turnout.percent}% turnout).` : ''}
          {!live ? ' If a seat is tied, the current President casts the deciding vote now that voting is closed.' : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {results.map((seat) => {
          const tiedNames = seat.candidates.filter((c) => seat.tiedIds?.includes(c.id)).map((c) => c.name)
          const tiebreakWinner = seat.tiebreak ? seat.candidates.find((c) => c.id === seat.tiebreak.candidateId) : null
          const canChoose = canBreakTie && seat.isTie && !seat.tiebreak
          return (
            <div key={seat.key} className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <p className="font-semibold text-white">{seat.label}</p>
                <span className="text-xs text-gray-400 inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> {seat.totalVotes} vote{seat.totalVotes === 1 ? '' : 's'} cast
                </span>
              </div>
              {seat.isTie && seat.tiebreak && (
                <div className="mb-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
                  Winner: <span className="font-semibold">{tiebreakWinner?.name || 'Tied member'}</span> — decided by the President&apos;s tie-break vote ({seat.tiebreak.byName}).
                </div>
              )}
              {seat.isTie && !seat.tiebreak && (
                <div className="mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
                  <p>Tie between {tiedNames.join(' and ')}. The current President casts the deciding vote.</p>
                  {canChoose && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {seat.candidates.filter((c) => seat.tiedIds?.includes(c.id) && c.id !== me.id).map((c) => {
                        const key = `tie:${seat.key}:${c.id}`
                        return (
                          <Button
                            key={c.id}
                            type="button"
                            onClick={() => onTiebreak(seat.key, c.id)}
                            disabled={!!busyKey}
                            className="min-h-[44px] sm:min-h-0 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold"
                          >
                            {busyKey === key ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Trophy className="h-4 w-4 mr-2" />}
                            Cast deciding vote for {c.name}
                          </Button>
                        )
                      })}
                    </div>
                  )}
                  {mode === 'member' && !me?.isPresident && (
                    <p className="mt-1 text-xs text-amber-200/80">Only the current President can break this tie.</p>
                  )}
                </div>
              )}
              {seat.candidates.length === 0 ? (
                <p className="text-sm text-gray-400">No votes cast for this seat yet.</p>
              ) : (
                <div className="space-y-3">
                  {seat.candidates.map((c) => (
                    <div key={c.id} className={`rounded-md border p-3 ${c.isWinner ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-zinc-800/80 bg-zinc-900/60'}`}>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-medium text-white break-words">
                          {c.isWinner && <Trophy className="inline h-3.5 w-3.5 mr-1 text-amber-400" />}
                          {c.name}
                          {c.isWinner && <span className="ml-2 text-xs font-semibold text-emerald-300">Winner</span>}
                          {c.isTied && !seat.tiebreak && <span className="ml-2 text-xs font-semibold text-amber-300">Tied</span>}
                        </span>
                        <span className="shrink-0 text-sm text-gray-200 tabular-nums">{c.votes} · {c.percent}%</span>
                      </div>
                      <div className="mt-2 h-2 rounded-full bg-zinc-800 overflow-hidden" aria-hidden="true">
                        <div className="h-full rounded-full bg-red-500 transition-[width] duration-300" style={{ width: `${c.percent}%` }} />
                      </div>
                      <p className="mt-2 text-xs text-gray-400 break-words">
                        Voted by: {c.voters.map((v) => v.name).join(', ')}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

function useNow(active) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return now
}

function ElectionTimers({ selected }) {
  const phase = selected.phase
  const endMs = new Date(selected.votingEndAt).getTime()
  const closedMs = selected.closedAt ? new Date(selected.closedAt).getTime() : 0
  const now = useNow(phase === 'upcoming' || phase === 'open' || phase === 'ended' || (phase === 'closed' && closedMs > 0))
  const boxes = []
  if (phase === 'upcoming') {
    boxes.push({ key: 'close', title: 'Voting closes in', value: formatCountdown(endMs - now), note: `Closes ${selected.votingEndLabel}` })
    boxes.push({ key: 'result', title: 'Results after voting closes', value: formatCountdown(endMs - now), note: 'Published once the admin, President or Vice President closes voting' })
  } else if (phase === 'open') {
    boxes.push({ key: 'close', title: 'Voting closes in', value: formatCountdown(endMs - now), note: `Closes ${selected.votingEndLabel}` })
    boxes.push({ key: 'result', title: 'Results expected in', value: formatCountdown(endMs - now), note: 'Shown after voting ends and a manager closes the election' })
  } else if (phase === 'ended') {
    boxes.push({ key: 'close', title: 'Voting closed', value: `${formatCountdown(now - endMs)} ago`, note: selected.votingEndLabel })
    boxes.push({ key: 'result', title: 'Results pending', value: `${formatCountdown(now - endMs)} elapsed`, note: 'Waiting for the admin, President or Vice President to close voting' })
  } else if (phase === 'closed') {
    const since = closedMs > 0 ? `${formatCountdown(now - closedMs)} ago` : 'Closed'
    boxes.push({ key: 'close', title: 'Voting closed', value: since, note: selected.votingEndLabel })
    boxes.push({ key: 'result', title: 'Results published', value: since, note: selected.closedAt ? new Date(selected.closedAt).toLocaleString() : '' })
  }
  if (!boxes.length) return null
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {boxes.map((b) => (
        <div key={b.key} className="rounded-lg border border-zinc-700 bg-zinc-950/60 px-3 py-2">
          <p className="text-xs uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" /> {b.title}
          </p>
          <p className="text-lg font-semibold text-white tabular-nums" aria-live="off">{b.value}</p>
          {b.note && <p className="text-xs text-gray-400 break-words">{b.note}</p>}
        </div>
      ))}
    </div>
  )
}

function ElectionHistory({ history }) {
  if (!history || !history.length) return null
  return (
    <Card className="bg-zinc-900/70 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-base text-white flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" /> Past winners, year by year
        </CardTitle>
        <CardDescription className="text-gray-400">
          Every election that has been closed is kept here with its winners and vote counts, for all members to see.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {history.map((rec) => (
          <div key={rec.year} className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-white">{rec.year} election</p>
              {rec.closedAt && (
                <p className="text-xs text-gray-400">Results published {new Date(rec.closedAt).toLocaleString()}</p>
              )}
            </div>
            {rec.winners?.length ? (
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {rec.winners.map((w) => (
                  <li key={w.position} className="text-sm text-gray-200 break-words">
                    <span className="text-gray-400">{w.label}:</span>{' '}
                    <span className="font-semibold text-amber-300">{w.name}</span>
                    <span className="text-gray-400"> · {w.votes} vote{w.votes === 1 ? '' : 's'}{w.tiebreak ? ' · tie decided by the President' : ''}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-gray-400">No winners were recorded for this year.</p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function YearWiseElections({ elections, selectedYear, busy, thisYear, onView, onDelete, onCreate }) {
  const [newYear, setNewYear] = useState('')
  const effectiveYear = Number(newYear) || thisYear
  return (
    <Card className="bg-zinc-900/70 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg text-white flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-red-400" /> Elections by year
        </CardTitle>
        <CardDescription className="text-gray-400">
          View any year&apos;s voting or delete a year to remove its election, votes and winner records.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="new-election-year" className="block text-xs text-gray-400 mb-1">Election year</label>
            <Input
              id="new-election-year"
              type="number"
              min={2000}
              max={2100}
              inputMode="numeric"
              value={newYear}
              onChange={(e) => setNewYear(e.target.value)}
              placeholder={String(thisYear)}
              className="w-32 bg-zinc-900 border-zinc-700 text-white"
            />
          </div>
          <Button
            type="button"
            onClick={() => onCreate(effectiveYear)}
            disabled={busy === 'create' || !Number.isInteger(effectiveYear) || effectiveYear < 2000 || effectiveYear > 2100}
            className="min-h-[44px] bg-red-600 hover:bg-red-500 text-white"
          >
            {busy === 'create' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Vote className="h-4 w-4 mr-2" />}
            Start {effectiveYear} election
          </Button>
        </div>
        {!elections.length ? (
          <p className="text-sm text-gray-400">No elections have been set up yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
            {elections.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white tabular-nums">{e.year}</span>
                  <PhaseBadge phase={e.phase} />
                  <span className="text-xs text-gray-400">{e.votes || 0} vote{e.votes === 1 ? '' : 's'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onView(e.year)}
                    disabled={String(selectedYear) === String(e.year)}
                    className="border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700"
                  >
                    <Eye className="h-4 w-4 mr-1.5" /> {String(selectedYear) === String(e.year) ? 'Viewing' : 'View'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onDelete(e)}
                    disabled={busy === `delete:${e.id}`}
                    className="border-red-700 text-red-400 hover:bg-red-950/50 hover:text-red-300"
                  >
                    {busy === `delete:${e.id}` ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1.5" />}
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export default function ElectionCenter({ token, mode = 'member' }) {
  const H = useMemo(() => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }), [token])
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [year, setYear] = useState('')
  const [busy, setBusy] = useState('')
  const [busyKey, setBusyKey] = useState('')

  const load = useCallback(async (y) => {
    setError('')
    try {
      const r = await fetch(`/api/elections${y ? `?year=${encodeURIComponent(y)}` : ''}`, { headers: H })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not load elections')
      setData(j)
    } catch (e) {
      setError(e.message)
    }
  }, [H])

  useEffect(() => { load(year) }, [load, year])

  const selected = data?.selected || null
  const canManage = !!data?.canManage
  const me = data?.me || {}
  const members = data?.ballotMembers || []

  const startElection = async (chosenYear) => {
    const targetYear = Number(chosenYear) || Number(String(data?.today || '').slice(0, 4)) || new Date().getFullYear()
    setBusy('create')
    try {
      const r = await fetch('/api/elections', { method: 'POST', headers: H, body: JSON.stringify({ year: targetYear }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not start the election')
      toast.success(j.message || 'Election created')
      setYear(String(targetYear))
      await load(targetYear)
    } catch (e) {
      toast.error(e.message)
    }
    setBusy('')
  }

  const deleteElection = async (election) => {
    if (!window.confirm(`Delete the ${election.year} election along with all its votes and winner records? This cannot be undone.`)) return
    setBusy(`delete:${election.id}`)
    try {
      const r = await fetch(`/api/elections/${election.id}`, { method: 'DELETE', headers: H })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not delete the election')
      toast.success(j.message || `${election.year} election deleted`)
      if (String(selected?.year) === String(election.year)) {
        setYear('')
        await load('')
      } else {
        await load(year)
      }
    } catch (err) {
      toast.error(err.message)
    }
    setBusy('')
  }

  const setStatus = async (status) => {
    if (!selected) return
    setBusy(status)
    try {
      const r = await fetch(`/api/elections/${selected.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ status }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not update the election')
      toast.success(j.message || 'Election updated')
      await load(String(selected.year))
    } catch (e) {
      toast.error(e.message)
    }
    setBusy('')
  }

  const setVotingWindow = async (votingStartAt, votingEndAt) => {
    if (!selected || !votingStartAt || !votingEndAt) return
    setBusy('date')
    try {
      const r = await fetch(`/api/elections/${selected.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ votingStartAt, votingEndAt }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save the voting times')
      toast.success(j.message || 'Voting times saved')
      await load(String(selected.year))
    } catch (e) {
      toast.error(e.message)
    }
    setBusy('')
  }

  const castVote = async (seatKey, candidateId) => {
    if (!selected) return
    setBusyKey(`${seatKey}:${candidateId}`)
    try {
      const r = await fetch(`/api/elections/${selected.id}/vote`, { method: 'POST', headers: H, body: JSON.stringify({ position: seatKey, candidateId }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not record your vote')
      toast.success(j.message || 'Vote recorded')
      await load(String(selected.year))
    } catch (e) {
      toast.error(e.message)
    }
    setBusyKey('')
  }

  const castTiebreak = async (seatKey, candidateId) => {
    if (!selected) return
    setBusyKey(`tie:${seatKey}:${candidateId}`)
    try {
      const r = await fetch(`/api/elections/${selected.id}/tiebreak`, { method: 'POST', headers: H, body: JSON.stringify({ position: seatKey, candidateId }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not record the deciding vote')
      toast.success(j.message || 'Tie broken')
      await load(String(selected.year))
    } catch (e) {
      toast.error(e.message)
    }
    setBusyKey('')
  }

  if (!data && !error) {
    return (
      <div className="flex items-center gap-2 text-gray-400 py-8">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading elections...
      </div>
    )
  }

  if (!data) {
    return (
      <Card className="bg-zinc-900/70 border-zinc-800">
        <CardContent className="py-8 text-center">
          <p className="text-red-400 mb-3">{error || 'Could not load elections'}</p>
          <Button type="button" variant="outline" onClick={() => load(year)} className="border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700">
            <RefreshCw className="h-4 w-4 mr-2" /> Retry
          </Button>
        </CardContent>
      </Card>
    )
  }

  const phase = selected?.phase
  const registered = !!me.registered
  const canVoteHere = mode === 'member' && me.role === 'member' && registered && phase === 'open'
  const electionYears = data.elections || []
  const thisYear = Number(String(data.today || '').slice(0, 4)) || new Date().getFullYear()

  return (
    <div className="space-y-6">
      <Card className="bg-zinc-900/70 border-zinc-800">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-xl text-white flex items-center gap-2">
                <Vote className="h-5 w-5 text-red-400" /> Executive Elections {selected ? selected.year : thisYear}
              </CardTitle>
              <CardDescription className="text-gray-400 mt-1">
                Yearly election for President, Vice President, Secretary, Assistant Secretary and Treasurer. Voting takes place on 15 January every year (IST) by default, with the start and end time chosen by the admin, President or Vice President. Only registered members can vote, for any other registered member. Results are shown only after voting is closed.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {selected && <PhaseBadge phase={phase} />}
              {electionYears.length > 0 && (
                <Select value={String(selected?.year || '')} onValueChange={(v) => setYear(v)}>
                  <SelectTrigger className="w-28 bg-zinc-900 border-zinc-700 text-white" aria-label="Select election year">
                    <SelectValue placeholder="Year" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-zinc-700 text-white">
                    {electionYears.map((e) => (
                      <SelectItem key={e.id} value={String(e.year)}>{e.year}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {selected && (
            <div className={`rounded-lg border px-3 py-2 text-sm ${
              phase === 'open' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : phase === 'upcoming' ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                  : 'border-zinc-700 bg-zinc-800/60 text-gray-300'
            }`}>
              <span className="inline-flex items-start gap-2">
                {phase === 'open' ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                  : phase === 'upcoming' ? <Clock className="h-4 w-4 mt-0.5 shrink-0" />
                    : <Lock className="h-4 w-4 mt-0.5 shrink-0" />}
                <span>{phaseMessage(selected, phase)}</span>
              </span>
            </div>
          )}
          {selected && <ElectionTimers selected={selected} />}
          {selected && mode === 'member' && me.role === 'member' && !registered && (
            <p className="text-sm text-amber-300">Only registered members can vote. Your membership is not active yet.</p>
          )}
          {!selected && (
            <div className="text-center py-6 space-y-3">
              <p className="text-gray-300">
                {canManage
                  ? `No election is set up for ${thisYear} yet. Start one and publish it for members.`
                  : `No election has been published for ${thisYear} yet. The admin, President or Vice President will publish it before 15 January.`}
              </p>
              {canManage && (
                <p className="text-sm text-gray-400">Pick a year under &ldquo;Elections by year&rdquo; below to start one.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {canManage && (
        <YearWiseElections
          elections={electionYears}
          selectedYear={selected?.year || ''}
          busy={busy}
          thisYear={thisYear}
          onView={(y) => setYear(String(y))}
          onDelete={deleteElection}
          onCreate={startElection}
        />
      )}

      {selected && canVoteHere && (
        <Ballot selected={selected} members={members} me={me} busyKey={busyKey} onVote={castVote} />
      )}

      {selected && canManage && (
        <ArrangePanel
          selected={selected}
          busy={busy}
          onStatus={setStatus}
          onVotingWindow={setVotingWindow}
          onRefresh={() => load(String(selected.year))}
        />
      )}

      {selected && !selected.results && (
        <Card className="bg-zinc-900/70 border-zinc-800">
          <CardContent className="py-5 flex items-start gap-3 text-sm text-gray-300">
            <Lock className="h-4 w-4 mt-0.5 text-amber-300 shrink-0" />
            <span>Results are not published yet. Once the admin, President or Vice President closes voting, every member sees the full results, including each member&apos;s name and who they voted for.</span>
          </CardContent>
        </Card>
      )}

      {selected && selected.results && (
        <Results
          selected={selected}
          registeredVoters={data.registeredVoters || 0}
          me={me}
          mode={mode}
          busyKey={busyKey}
          onTiebreak={castTiebreak}
          live={canManage && selected.phase !== 'closed'}
        />
      )}

      <ElectionHistory history={data.history} />
    </div>
  )
}
