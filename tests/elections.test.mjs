import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EXEC_POSITIONS, positionForMember, isRegisteredMember, canManageElections,
  electionPhase, validateBallot, tallyElection, validateTiebreak, votingDayFor,
  electionVotingDay, formatVotingDay, isValidVotingDate, electionWindow, formatIstDateTime,
  formatCountdown, electionWinners, buildElectionArchive, resultPublishedAt,
} from '../lib/electionPolicy.js'

const ELECTION = { year: 2027, status: 'active' }
const member = (id, name = `Member ${id}`) => ({ id, name, memberType: 'member', approvalStatus: 'approved' })
const voter = (id) => member(id)
const onDay = new Date('2027-01-14T19:00:00Z') // 15 Jan 2027, 00:30 IST

test('executive seats are exactly the five yearly elected positions', () => {
  assert.deepEqual(EXEC_POSITIONS.map((p) => p.label), ['President', 'Vice President', 'Secretary', 'Assistant Secretary', 'Treasurer'])
  assert.equal(positionForMember({ position: 'Vice President' }), 'vice_president')
  assert.equal(positionForMember({ position: 'Vice Secretary' }), 'assistant_secretary')
  assert.equal(positionForMember({ position: 'Assistant Secretary' }), 'assistant_secretary')
  assert.equal(positionForMember({ position: 'Member' }), null)
})

test('only approved full members vote; only admin, President and Vice President arrange elections', () => {
  assert.equal(isRegisteredMember(voter('m1')), true)
  assert.equal(isRegisteredMember({ id: 'm2', memberType: 'prospect', approvalStatus: 'approved' }), false)
  assert.equal(isRegisteredMember({ id: 'm3', memberType: 'member', approvalStatus: 'pending' }), false)
  assert.equal(isRegisteredMember(null), false)

  assert.equal(canManageElections({ role: 'admin' }), true)
  assert.equal(canManageElections({ role: 'member', member: { position: 'President' } }), true)
  assert.equal(canManageElections({ role: 'member', member: { position: 'Vice President' } }), true)
  assert.equal(canManageElections({ role: 'member', member: { position: 'Secretary' } }), false)
  assert.equal(canManageElections({ role: 'member', member: { position: 'Treasurer' } }), false)
  assert.equal(canManageElections({ role: 'member', member: { position: 'Member' } }), false)
})

test('voting is open only on 15 January in Indian Standard Time', () => {
  assert.equal(votingDayFor(2027), '2027-01-15')
  const at = (iso) => electionPhase(ELECTION, new Date(iso))
  assert.equal(at('2027-01-14T18:29:59Z'), 'upcoming') // 14 Jan 23:59:59 IST
  assert.equal(at('2027-01-14T18:30:00Z'), 'open')     // 15 Jan 00:00 IST
  assert.equal(at('2027-01-15T18:29:59Z'), 'open')     // 15 Jan 23:59:59 IST
  assert.equal(at('2027-01-15T18:30:00Z'), 'ended')    // 16 Jan 00:00 IST
  assert.equal(electionPhase({ ...ELECTION, year: 2026 }, onDay), 'ended')
  assert.equal(electionPhase({ ...ELECTION, year: 2028 }, onDay), 'upcoming')
  assert.equal(electionPhase({ ...ELECTION, status: 'closed' }, onDay), 'closed')
  assert.equal(electionPhase({ ...ELECTION, status: 'draft' }, onDay), 'draft')
})

test('ballot rules: any other registered member can be voted for, only on voting day, never self or a prospect', () => {
  const base = { election: ELECTION, voter: voter('p1'), now: onDay }
  // no pre-set candidate list: any registered member is votable
  assert.equal(validateBallot({ ...base, position: 'secretary', candidateId: 'm9', candidate: member('m9') }).ok, true)
  // current holders can vote for someone else, never for themselves
  assert.equal(validateBallot({ ...base, voter: voter('v1'), position: 'vice_president', candidateId: 'v1', candidate: member('v1') }).ok, false)
  assert.equal(validateBallot({ ...base, voter: voter('v1'), position: 'vice_president', candidateId: 'p2', candidate: member('p2') }).ok, true)
  const self = validateBallot({ ...base, position: 'president', candidateId: 'p1', candidate: member('p1') })
  assert.equal(self.ok, false)
  assert.match(self.error, /yourself/)
  // prospects cannot vote and cannot be voted for
  assert.equal(validateBallot({ ...base, position: 'president', candidateId: 'p2', candidate: member('p2'), voter: { id: 'x', memberType: 'prospect', approvalStatus: 'approved' } }).ok, false)
  const prospect = validateBallot({ ...base, position: 'president', candidateId: 'x', candidate: { id: 'x', memberType: 'prospect', approvalStatus: 'approved' } })
  assert.equal(prospect.ok, false)
  assert.match(prospect.error, /registered member/)
  assert.equal(validateBallot({ ...base, position: 'president', candidateId: 'ghost', candidate: null }).ok, false)
  // only on 15 January IST and only while published/open
  assert.equal(validateBallot({ ...base, position: 'president', candidateId: 'p2', candidate: member('p2'), now: new Date('2027-01-10T10:00:00Z') }).ok, false)
  assert.equal(validateBallot({ ...base, position: 'president', candidateId: 'p2', candidate: member('p2'), now: new Date('2027-01-16T10:00:00Z') }).ok, false)
  assert.equal(validateBallot({ ...base, position: 'president', candidateId: 'p2', candidate: member('p2'), election: { ...ELECTION, status: 'draft' } }).ok, false)
  assert.equal(validateBallot({ ...base, position: 'president', candidateId: 'p2', candidate: member('p2'), election: { ...ELECTION, status: 'closed' } }).ok, false)
  assert.equal(validateBallot({ ...base, position: 'road_captain', candidateId: 'p2', candidate: member('p2') }).ok, false)
})

test('tally shows every member who received votes with count, share and named voters', () => {
  const members = new Map([
    ['p1', { id: 'p1', name: 'Asha' }], ['p2', { id: 'p2', name: 'Bikash' }],
    ['m1', { id: 'm1', name: 'Chandan' }], ['m2', { id: 'm2', name: 'Dipak' }],
    ['m3', { id: 'm3', name: 'Esha' }], ['s1', { id: 's1', name: 'Faruk' }],
  ])
  const votes = [
    { position: 'president', voterId: 'm1', candidateId: 'p2' },
    { position: 'president', voterId: 'm2', candidateId: 'p2' },
    { position: 'president', voterId: 'm3', candidateId: 'p1' },
    { position: 'secretary', voterId: 'm1', candidateId: 's1' },
  ]
  const tally = tallyElection(ELECTION, votes, members)
  const president = tally.find((t) => t.key === 'president')
  assert.equal(president.totalVotes, 3)
  assert.deepEqual(president.candidates.map((c) => [c.name, c.votes, c.percent]), [['Bikash', 2, 66.7], ['Asha', 1, 33.3]])
  assert.deepEqual(president.candidates[0].voters.map((v) => v.name), ['Chandan', 'Dipak'])
  const treasurer = tally.find((t) => t.key === 'treasurer')
  assert.equal(treasurer.totalVotes, 0)
  assert.deepEqual(treasurer.candidates, [])
})

test('an election can be given a custom voting date to test voting any day', () => {
  const custom = { ...ELECTION, votingDate: '2027-01-02' }
  assert.equal(electionVotingDay({ year: 2027 }), '2027-01-15')
  assert.equal(electionVotingDay(custom), '2027-01-02')
  assert.equal(electionVotingDay({ year: 2027, votingDate: 'bad' }), '2027-01-15')
  assert.equal(formatVotingDay(custom), '2 January 2027')
  assert.equal(isValidVotingDate('2027-01-02'), true)
  assert.equal(isValidVotingDate('2027-02-30'), false)
  assert.equal(isValidVotingDate('2 Jan'), false)
  assert.equal(electionPhase(custom, new Date('2027-01-01T18:29:00Z')), 'upcoming') // 1 Jan 23:59 IST
  assert.equal(electionPhase(custom, new Date('2027-01-01T18:30:00Z')), 'open')     // 2 Jan 00:00 IST
  assert.equal(electionPhase(custom, new Date('2027-01-02T18:29:00Z')), 'open')     // 2 Jan 23:59 IST
  assert.equal(electionPhase(custom, new Date('2027-01-02T18:30:00Z')), 'ended')    // 3 Jan 00:00 IST
  assert.equal(electionPhase(custom, onDay), 'ended') // the default 15 January no longer opens it
  const base = { election: custom, voter: voter('p1'), position: 'president', candidateId: 'p2', candidate: member('p2') }
  assert.equal(validateBallot({ ...base, now: new Date('2027-01-02T10:00:00Z') }).ok, true)
  const wrongDay = validateBallot({ ...base, now: onDay })
  assert.equal(wrongDay.ok, false)
  assert.match(wrongDay.error, /2 January 2027/)
})

test('tie detection and the President tie-break decide the winner', () => {
  const members = new Map([
    ['p1', { id: 'p1', name: 'Asha' }], ['p2', { id: 'p2', name: 'Bikash' }], ['p3', { id: 'p3', name: 'Chirag' }],
    ['m1', { id: 'm1', name: 'Chandan' }], ['m2', { id: 'm2', name: 'Dipak' }], ['m3', { id: 'm3', name: 'Esha' }],
    ['m4', { id: 'm4', name: 'Faruk' }],
  ])
  const votes = [
    { position: 'president', voterId: 'm1', candidateId: 'p2' },
    { position: 'president', voterId: 'm2', candidateId: 'p1' },
    { position: 'president', voterId: 'm3', candidateId: 'p1' },
    { position: 'president', voterId: 'm4', candidateId: 'p2' }, // p1 and p2 tied 2-2
    { position: 'secretary', voterId: 'm1', candidateId: 'p3' },
    { position: 'secretary', voterId: 'm2', candidateId: 'p1' }, // p3 wins 1-0? no: p3 1, p1 1 -> tie too
    { position: 'treasurer', voterId: 'm1', candidateId: 'p3' }, // unique winner p3
  ]
  const tied = tallyElection({ year: 2027, status: 'closed' }, votes, members)
  const pres = tied.find((t) => t.key === 'president')
  assert.equal(pres.isTie, true)
  assert.deepEqual(pres.tiedIds.sort(), ['p1', 'p2'])
  assert.equal(pres.winnerId, null)
  assert.equal(pres.candidates.every((c) => c.isTied && !c.isWinner), true)
  const sec = tied.find((t) => t.key === 'secretary')
  assert.equal(sec.isTie, true)
  const treas = tied.find((t) => t.key === 'treasurer')
  assert.equal(treas.isTie, false)
  assert.equal(treas.winnerId, 'p3')
  assert.equal(treas.candidates[0].isWinner, true)

  const resolved = tallyElection({ year: 2027, status: 'closed', tiebreaks: { president: { candidateId: 'p2', byId: 'm1', byName: 'Chandan', at: '2027-01-16T10:00:00Z' } } }, votes, members)
  const presResolved = resolved.find((t) => t.key === 'president')
  assert.equal(presResolved.isTie, true)
  assert.equal(presResolved.winnerId, 'p2')
  assert.equal(presResolved.tiebreak.candidateId, 'p2')
  assert.equal(presResolved.candidates.find((c) => c.id === 'p2').isWinner, true)
  assert.equal(presResolved.candidates.find((c) => c.id === 'p1').isWinner, false)
})

test('only the current President breaks a tie, after voting closes, for a tied member other than themselves', () => {
  const members = new Map([['p1', { id: 'p1', name: 'Asha' }], ['p2', { id: 'p2', name: 'Bikash' }], ['p3', { id: 'p3', name: 'Chirag' }], ['m1', { id: 'm1', name: 'Chandan' }], ['m2', { id: 'm2', name: 'Dipak' }]])
  const votes = [
    { position: 'president', voterId: 'm1', candidateId: 'p1' },
    { position: 'president', voterId: 'm2', candidateId: 'p2' },
  ]
  const results = tallyElection({ year: 2027, status: 'closed' }, votes, members)
  const president = { id: 'p3', name: 'Chirag', memberType: 'member', approvalStatus: 'approved', position: 'President' }
  const vp = { id: 'm1', name: 'Chandan', memberType: 'member', approvalStatus: 'approved', position: 'Vice President' }
  const afterClose = new Date('2027-01-16T10:00:00Z')

  const base = { election: { year: 2027, status: 'closed' }, position: 'president', results, now: afterClose }
  assert.equal(validateTiebreak({ ...base, president, candidateId: 'p1' }).ok, true)
  assert.equal(validateTiebreak({ ...base, president, candidateId: 'p3' }).ok, false, 'not one of the tied members')
  assert.equal(validateTiebreak({ ...base, president, position: 'secretary', candidateId: 'p1' }).ok, false, 'no tie for that seat')
  assert.equal(validateTiebreak({ ...base, president: vp, candidateId: 'p1' }).ok, false, 'VP cannot break a tie')
  assert.equal(validateTiebreak({ ...base, president: { ...president, position: 'Secretary' }, candidateId: 'p1' }).ok, false)
  // cannot break while voting is open or before it starts
  const openRes = tallyElection({ year: 2027, status: 'active' }, votes, members)
  assert.equal(validateTiebreak({ ...base, election: { year: 2027, status: 'active' }, results: openRes, president, candidateId: 'p1', now: onDay }).ok, false)
  assert.equal(validateTiebreak({ ...base, election: { year: 2027, status: 'active' }, results: openRes, president, candidateId: 'p1', now: new Date('2027-01-10T10:00:00Z') }).ok, false)
  // a President who is himself tied cannot give the deciding vote to himself
  const selfTied = tallyElection({ year: 2027, status: 'closed' }, votes, members)
  const presidentTied = { ...president, id: 'p1' }
  assert.equal(validateTiebreak({ ...base, results: selfTied, president: presidentTied, candidateId: 'p1' }).ok, false)
  assert.equal(validateTiebreak({ ...base, results: selfTied, president: presidentTied, candidateId: 'p2' }).ok, true)
  // an already broken tie cannot be changed
  const broken = tallyElection({ year: 2027, status: 'closed', tiebreaks: { president: { candidateId: 'p1' } } }, votes, members)
  assert.equal(validateTiebreak({ ...base, results: broken, president, candidateId: 'p2' }).ok, false)
  // once the voting window has passed but managers have not closed voting, results are still not published
  assert.equal(electionPhase({ year: 2027, status: 'active' }, afterClose), 'ended')
  assert.equal(validateTiebreak({ ...base, election: { year: 2027, status: 'active' }, now: afterClose }).ok, false)
})

test('managers set the vote start and end time, and default is the whole 15 January day in IST', () => {
  const dflt = electionWindow({ year: 2027 })
  assert.equal(dflt.start.toISOString(), '2027-01-14T18:30:00.000Z') // 15 Jan 00:00 IST
  assert.equal(dflt.end.toISOString(), '2027-01-15T18:29:59.999Z')   // 15 Jan 23:59:59 IST
  const timed = {
    year: 2027, status: 'active',
    votingStartAt: '2027-03-01T04:30:00.000Z', // 1 Mar 10:00 IST
    votingEndAt: '2027-03-01T06:30:00.000Z',   // 1 Mar 12:00 IST
  }
  assert.equal(formatIstDateTime(timed.votingStartAt), '1 March 2027, 10:00 AM IST')
  assert.equal(formatIstDateTime(timed.votingEndAt), '1 March 2027, 12:00 PM IST')
  assert.equal(electionPhase(timed, new Date('2027-03-01T04:29:59Z')), 'upcoming')
  assert.equal(electionPhase(timed, new Date('2027-03-01T04:30:00Z')), 'open')
  assert.equal(electionPhase(timed, new Date('2027-03-01T06:30:00Z')), 'open')
  assert.equal(electionPhase(timed, new Date('2027-03-01T06:30:01Z')), 'ended')
  assert.equal(electionPhase({ ...timed, status: 'closed' }, new Date('2027-03-01T05:00:00Z')), 'closed')
  const base = { election: timed, voter: voter('p1'), position: 'president', candidateId: 'p2', candidate: member('p2') }
  assert.match(validateBallot({ ...base, now: new Date('2027-03-01T04:00:00Z') }).error, /1 March 2027, 10:00 AM IST/)
  assert.match(validateBallot({ ...base, now: new Date('2027-03-01T07:00:00Z') }).error, /1 March 2027, 12:00 PM IST/)
  assert.equal(validateBallot({ ...base, now: new Date('2027-03-01T05:00:00Z') }).ok, true)
})

test('countdown label and result publication time', () => {
  assert.equal(formatCountdown(0), '00:00:00')
  assert.equal(formatCountdown(-5000), '00:00:00')
  assert.equal(formatCountdown(3 * 3600000 + 4 * 60000 + 5000), '03:04:05')
  assert.equal(formatCountdown(2 * 86400000 + 3 * 3600000 + 5000), '2d 03:00:05')
  assert.equal(resultPublishedAt({ status: 'active', closedAt: '2027-01-15T18:30:00.000Z' }), null)
  assert.equal(resultPublishedAt({ status: 'closed', closedAt: '2027-01-15T18:30:00.000Z' }), '2027-01-15T18:30:00.000Z')
})

test('winners become roles and a yearly archive record', () => {
  const election = {
    id: 'el-2027', year: 2027, status: 'closed', closedAt: '2027-01-15T18:30:00.000Z',
    candidates: { president: ['a', 'b'], secretary: ['a', 'b'] },
    tiebreaks: { secretary: { candidateId: 'b', byId: 'p', byName: 'P', at: '2027-01-15T18:00:00.000Z' } },
  }
  const votes = [
    { position: 'president', voterId: 'a', candidateId: 'b' },
    { position: 'president', voterId: 'b', candidateId: 'a' },
    { position: 'president', voterId: 'c', candidateId: 'a' },
    { position: 'secretary', voterId: 'a', candidateId: 'b' },
    { position: 'secretary', voterId: 'b', candidateId: 'a' },
  ]
  const byId = new Map(['a', 'b', 'c'].map((id) => [id, member(id, id.toUpperCase())]))
  const results = tallyElection(election, votes, byId)
  const winners = electionWinners(results)
  assert.deepEqual(winners.map((w) => [w.position, w.label, w.memberId, w.votes, w.tiebreak]), [
    ['president', 'President', 'a', 2, false],
    ['secretary', 'Secretary', 'b', 1, true],
  ])
  const archive = buildElectionArchive(election, results, new Date('2027-01-15T19:00:00.000Z'))
  assert.equal(archive.year, 2027)
  assert.equal(archive.electionId, 'el-2027')
  assert.equal(archive.closedAt, '2027-01-15T18:30:00.000Z')
  assert.equal(archive.archivedAt, '2027-01-15T19:00:00.000Z')
  assert.equal(archive.winners.length, 2)
  assert.equal(archive.results.length, results.length)
})
