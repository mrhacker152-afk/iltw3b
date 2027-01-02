import { clubDateStr, clubYear } from './clubDate.js'

// Yearly executive elections: voting happens on 15 January (IST) every year.
export const ELECTION_MONTH = 1
export const ELECTION_DAY = 15

export const EXEC_POSITIONS = [
  { key: 'president', label: 'President', aliases: ['president'] },
  { key: 'vice_president', label: 'Vice President', aliases: ['vice president'] },
  { key: 'secretary', label: 'Secretary', aliases: ['secretary'] },
  { key: 'assistant_secretary', label: 'Assistant Secretary', aliases: ['assistant secretary', 'vice secretary'] },
  { key: 'treasurer', label: 'Treasurer', aliases: ['treasurer'] },
]
export const EXEC_POSITION_KEYS = EXEC_POSITIONS.map((p) => p.key)
export const ELECTION_STATUSES = ['draft', 'active', 'closed']

// Who may arrange an election: the admin, the President and the Vice President.
export const ELECTION_MANAGER_POSITIONS = ['president', 'vice_president']

export function normalizePositionName(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function positionLabel(key) {
  return EXEC_POSITIONS.find((p) => p.key === key)?.label || ''
}

// The executive seat a member currently holds, or null.
export function positionForMember(member) {
  if (!member) return null
  const pos = normalizePositionName(member.position)
  if (!pos) return null
  const hit = EXEC_POSITIONS.find((p) => p.aliases.includes(pos))
  return hit ? hit.key : null
}

// A "registered member" is an approved full member (not a prospect).
export function isRegisteredMember(member) {
  if (!member || !member.id) return false
  if (member.memberType !== 'member') return false
  if (member.approvalStatus && member.approvalStatus !== 'approved') return false
  return true
}

export function canManageElections(actor) {
  if (!actor) return false
  if (actor.role === 'admin') return true
  if (actor.role === 'member' && actor.member) {
    const seat = positionForMember(actor.member)
    return ELECTION_MANAGER_POSITIONS.includes(seat)
  }
  return false
}

export function votingDayFor(year) {
  return `${year}-${String(ELECTION_MONTH).padStart(2, '0')}-${String(ELECTION_DAY).padStart(2, '0')}`
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function isValidVotingDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

// The day voting happens for an election: 15 January of its year by default,
// or an organiser-chosen date (e.g. to test the voting system on another day).
export function electionVotingDay(election) {
  if (election && isValidVotingDate(election.votingDate)) return election.votingDate
  return votingDayFor(Number(election?.year) || clubYear(new Date()))
}

export function formatVotingDay(election) {
  const [y, m, d] = electionVotingDay(election).split('-').map(Number)
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`
}

// A valid voting start/end timestamp (ISO string or Date) or null.
export function parseElectionDateTime(value) {
  if (value === null || value === undefined || value === '') return null
  const d = value instanceof Date ? value : new Date(value)
  return Number.isFinite(d.getTime()) ? d : null
}

// Format a timestamp in IST, e.g. "15 January 2027, 9:00 AM IST".
export function formatIstDateTime(value) {
  const d = parseElectionDateTime(value)
  if (!d) return ''
  const shifted = new Date(d.getTime() + 330 * 60000)
  let hour = shifted.getUTCHours()
  const ampm = hour >= 12 ? 'PM' : 'AM'
  hour = hour % 12 || 12
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0')
  return `${shifted.getUTCDate()} ${MONTH_NAMES[shifted.getUTCMonth()]} ${shifted.getUTCFullYear()}, ${hour}:${minutes} ${ampm} IST`
}

// Voting window chosen by the admin, President or Vice President.
// Defaults to the whole voting day (00:00 to 23:59 IST) when no custom times are set.
export function electionWindow(election) {
  const start = parseElectionDateTime(election?.votingStartAt)
  const end = parseElectionDateTime(election?.votingEndAt)
  if (start && end && end.getTime() > start.getTime()) return { start, end }
  const [y, m, d] = electionVotingDay(election).split('-').map(Number)
  const dayStartUtc = Date.UTC(y, m - 1, d) - 330 * 60000
  return { start: new Date(dayStartUtc), end: new Date(dayStartUtc + 24 * 3600000 - 1) }
}

export function isVotingDay(date = new Date()) {
  return clubDateStr(date) === votingDayFor(clubYear(date))
}

// Phase of an election at a given moment:
// draft | upcoming | open | closed (closed by a manager) | ended (after the voting window).
export function electionPhase(election, now = new Date()) {
  if (!election) return 'none'
  if (election.status === 'draft') return 'draft'
  if (election.status === 'closed') return 'closed'
  const t = (now instanceof Date ? now : new Date(now)).getTime()
  const { start, end } = electionWindow(election)
  if (t < start.getTime()) return 'upcoming'
  if (t <= end.getTime()) return 'open'
  return 'ended'
}

export function votingOpen(election, now = new Date()) {
  return electionPhase(election, now) === 'open'
}

// Check whether a member may cast this ballot right now.
// There are no pre-set candidates: the voter may choose any other registered member.
export function validateBallot({ election, voter, position, candidateId, candidate, now = new Date() }) {
  if (!election) return { ok: false, error: 'No election is set up yet' }
  if (!EXEC_POSITION_KEYS.includes(position)) return { ok: false, error: 'Unknown executive position' }
  if (!isRegisteredMember(voter)) return { ok: false, error: 'Only registered members can vote' }
  const phase = electionPhase(election, now)
  if (phase === 'draft') return { ok: false, error: 'This election has not been published yet' }
  if (phase === 'upcoming') return { ok: false, error: `Voting opens on ${formatIstDateTime(electionWindow(election).start)}` }
  if (phase === 'closed') return { ok: false, error: 'Voting is closed for this election' }
  if (phase === 'ended') return { ok: false, error: `Voting ended on ${formatIstDateTime(electionWindow(election).end)}` }
  if (!isRegisteredMember(candidate)) return { ok: false, error: 'You can only vote for a registered member' }
  if (candidateId === voter.id) return { ok: false, error: 'You cannot vote for yourself' }
  return { ok: true }
}

// Public result: one entry per executive seat, every member who received votes ranked, with voters named.
// If the top of a seat is tied, the current President breaks the tie after voting closes (election.tiebreaks).
export function tallyElection(election, votes, membersById) {
  const getMember = (id) => membersById instanceof Map ? membersById.get(id) : membersById?.[id]
  const nameOf = (id) => {
    const m = getMember(id)
    return m ? (m.name || 'Member') : 'Former member'
  }
  const byPosition = new Map()
  for (const v of votes || []) {
    if (!byPosition.has(v.position)) byPosition.set(v.position, [])
    byPosition.get(v.position).push(v)
  }
  return EXEC_POSITIONS.map((pos) => {
    const posVotes = byPosition.get(pos.key) || []
    const ids = [...new Set(posVotes.map((v) => v.candidateId))]
    const rows = ids.map((id) => {
      const cast = posVotes.filter((v) => v.candidateId === id)
      return {
        id,
        name: nameOf(id),
        votes: cast.length,
        percent: posVotes.length ? Math.round((cast.length / posVotes.length) * 1000) / 10 : 0,
        voters: cast.map((v) => ({ id: v.voterId, name: nameOf(v.voterId) })).sort((a, b) => a.name.localeCompare(b.name)),
      }
    })
    rows.sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name))
    const topVotes = rows.length ? rows[0].votes : 0
    const tiedIds = topVotes > 0 ? rows.filter((r) => r.votes === topVotes).map((r) => r.id) : []
    const rawTiebreak = election?.tiebreaks?.[pos.key]
    const tiebreak = rawTiebreak && tiedIds.includes(rawTiebreak.candidateId) ? rawTiebreak : null
    const isTie = tiedIds.length >= 2
    const winnerId = topVotes === 0 ? null : isTie ? (tiebreak ? tiebreak.candidateId : null) : rows[0].id
    return {
      key: pos.key,
      label: pos.label,
      candidates: rows.map((r) => ({ ...r, isWinner: r.id === winnerId, isTied: isTie && tiedIds.includes(r.id) })),
      totalVotes: posVotes.length,
      isTie,
      tiedIds: isTie ? tiedIds : [],
      tiebreak: isTie ? tiebreak : null,
      winnerId,
    }
  })
}

// Countdown label for a number of milliseconds: "2d 03:12:45" or "03:12:45"; "00:00:00" when past.
export function formatCountdown(ms) {
  const remaining = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const days = Math.floor(remaining / 86400)
  const hours = String(Math.floor((remaining % 86400) / 3600)).padStart(2, '0')
  const minutes = String(Math.floor((remaining % 3600) / 60)).padStart(2, '0')
  const seconds = String(remaining % 60).padStart(2, '0')
  return days > 0 ? `${days}d ${hours}:${minutes}:${seconds}` : `${hours}:${minutes}:${seconds}`
}

// When results were published: the moment a manager closed voting, or null while still hidden.
export function resultPublishedAt(election) {
  if (!election || election.status !== 'closed') return null
  return parseElectionDateTime(election.closedAt) ? election.closedAt : null
}

// Winners of a tallied election, in seat order. Seats without a decided winner are left out.
export function electionWinners(results) {
  return (results || [])
    .filter((seat) => seat.winnerId)
    .map((seat) => {
      const winner = seat.candidates.find((c) => c.id === seat.winnerId)
      return {
        position: seat.key,
        label: seat.label,
        memberId: seat.winnerId,
        name: winner?.name || 'Member',
        votes: winner?.votes || 0,
        tiebreak: !!seat.tiebreak,
      }
    })
}

// Durable yearly archive record shown to members: who won each seat and the full voting data.
export function buildElectionArchive(election, results, now = new Date()) {
  return {
    year: Number(election.year),
    electionId: election.id,
    votingDate: electionVotingDay(election),
    closedAt: election.closedAt || null,
    archivedAt: (now instanceof Date ? now : new Date(now)).toISOString(),
    winners: electionWinners(results),
    results: results || [],
  }
}

// The current President casts the deciding vote when a seat is tied, after voting has closed.
export function validateTiebreak({ election, president, position, candidateId, results, now = new Date() }) {
  if (!election) return { ok: false, error: 'No election is set up yet' }
  if (!EXEC_POSITION_KEYS.includes(position)) return { ok: false, error: 'Unknown executive position' }
  if (!president || positionForMember(president) !== 'president') {
    return { ok: false, error: 'Only the current President can break a tie' }
  }
  const phase = electionPhase(election, now)
  if (phase === 'draft') return { ok: false, error: 'This election has not been published yet' }
  if (phase !== 'closed') {
    return { ok: false, error: 'Results are published only after voting is closed; ties can be broken after that' }
  }
  const seat = (results || []).find((r) => r.key === position)
  if (!seat || !seat.isTie) return { ok: false, error: 'There is no tie for this position' }
  if (seat.tiebreak) return { ok: false, error: 'This tie has already been broken' }
  if (!seat.tiedIds.includes(candidateId)) return { ok: false, error: 'The deciding vote must go to one of the tied members' }
  if (candidateId === president.id) return { ok: false, error: 'The President cannot cast the deciding vote for themselves' }
  return { ok: true }
}
