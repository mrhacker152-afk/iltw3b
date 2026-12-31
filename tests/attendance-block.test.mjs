import test from 'node:test'
import assert from 'node:assert/strict'
import { calcScorecard, attendanceBlockPoints, ATTENDANCE_BLOCK_RULES } from '../lib/scorecardPolicy.js'

const RULES = {
  milestones: [
    { key: 'ilt_charity', name: 'ILT Charity / Club Rides', mode: 'each', pointsEach: 0.5, minRequired: 5, penalty: -0.5, maxCounted: 10 },
    { key: 'club_meeting', name: 'Club Meeting Attendance', mode: 'each', pointsEach: 0.5, minRequired: 5, penalty: -1, maxCounted: 10 },
  ],
  distance: [],
}

const pts = (key, count, year = 2026, exempt = false) =>
  calcScorecard(RULES, { [key]: count }, {}, year, exempt).partsA[key]

test('charity rides: flat 0.5 RP once 5 attendances are reached, -0.5 below 5, stays 0.5 at 10+', () => {
  for (const n of [0, 1, 4]) assert.equal(pts('ilt_charity', n), -0.5, `count ${n}`)
  for (const n of [5, 6, 9, 10, 11, 25]) assert.equal(pts('ilt_charity', n), 0.5, `count ${n}`)
})

test('club meetings: flat 1 RP once 5 attendances are reached, -1 below 5, stays 1 at 10+', () => {
  for (const n of [0, 1, 4]) assert.equal(pts('club_meeting', n), -1, `count ${n}`)
  for (const n of [5, 6, 9, 10, 11, 25]) assert.equal(pts('club_meeting', n), 1, `count ${n}`)
})

test('scorecard fixes attendance categories to 0.5 per 5 even if per-head rules were edited', () => {
  const edited = {
    milestones: [
      { key: 'ilt_charity', name: 'ILT Charity / Club Rides', mode: 'each', blockSize: 3, pointsEach: 2, minRequired: 1, penalty: 0, maxCounted: 20 },
    ],
    distance: [],
  }
  assert.equal(calcScorecard(edited, { ilt_charity: 4 }, {}, 2026, false).partsA.ilt_charity, -0.5)
  assert.equal(calcScorecard(edited, { ilt_charity: 5 }, {}, 2026, false).partsA.ilt_charity, 0.5)
  assert.equal(calcScorecard(edited, { ilt_charity: 10 }, {}, 2026, false).partsA.ilt_charity, 0.5)
  assert.equal(attendanceBlockPoints(5, ATTENDANCE_BLOCK_RULES.ilt_charity), 0.5)
})

test('exempt years stay at 0 RP for attendance categories', () => {
  assert.equal(pts('ilt_charity', 3, 2026, true), 0)
  assert.equal(pts('ilt_charity', 5, 2026, true), 0)
  assert.equal(pts('club_meeting', 2, 2026, true), 0)
})
