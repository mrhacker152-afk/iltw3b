import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HISTORICAL_EVENT_RULES, calcScorecard, isHistoricalScorecardYear, sanitizeHistoricalModes,
} from '../lib/scorecardPolicy.js'

const LEGACY_RULES = {
  milestones: [
    { key: 're_rider_mania', name: 'RE Rider Mania', mode: 'flat', pointsEach: 2, minRequired: 0, penalty: 0, maxCounted: 1 },
    { key: 'nerm', name: 'NEAR NERM', mode: 'each', pointsEach: 2, minRequired: 0, penalty: 0, maxCounted: 1 },
  ],
  distance: [{ key: 'intrastate_ride', name: 'Intra State Ride', per5k: 0.15 }],
}

test('2013-2024 event rates and kilometre columns match the club sheet', () => {
  assert.equal(isHistoricalScorecardYear(2013), true)
  assert.equal(isHistoricalScorecardYear(2024), true)
  assert.equal(isHistoricalScorecardYear(2012), false)
  assert.equal(isHistoricalScorecardYear(2025), false)
  assert.deepEqual(
    HISTORICAL_EVENT_RULES.filter((r) => !r.attendance).map(({ key, riding, attending, perKms }) => [key, riding, attending, perKms || null]),
    [
      ['re_rider_mania', 5, 2.5, null],
      ['bobmc_rider_mania', 5, 2.5, null],
      ['nerm', 4, 2, null],
      ['interstate_club', 2, 1, null],
      ['ilt_club', 1, 1, null],
      ['intl_ride', 0.3, 0.2, 5000],
      ['interstate_ride', 0.25, 0.15, 2500],
      ['intrastate_ride', 0.15, 0.1, 1000],
    ],
  )
  assert.deepEqual(
    HISTORICAL_EVENT_RULES.filter((r) => r.attendance).map(({ key, blockSize, pointsPerBlock, minRequired, penalty, maxCounted, flat }) => [key, blockSize, pointsPerBlock, minRequired, penalty, maxCounted, !!flat]),
    [
      ['ilt_charity', 5, 0.5, 5, -0.5, 10, true],
      ['club_meeting', 5, 1, 5, -1, 10, true],
    ],
  )
})

test('all riding vs all just attending use separate point systems', () => {
  const riding = {}
  const attending = {}
  const km = {}
  for (const row of HISTORICAL_EVENT_RULES) {
    if (row.attendance) continue
    riding[row.key] = 'riding'
    attending[row.key] = 'attending'
    if (row.perKms) km[row.key] = row.perKms
  }
  const r = calcScorecard({}, {}, km, 2020, false, riding)
  const a = calcScorecard({}, {}, km, 2020, false, attending)
  assert.equal(r.total, 16.2)
  assert.equal(a.total, 7.95)
})

test('charity rides and club meetings in 2013-2024 use 0.5 RP per 5 attendances with penalty below 5', () => {
  const none = calcScorecard({}, {}, {}, 2020, false, {})
  assert.equal(none.partsA.ilt_charity, -0.5)
  assert.equal(none.partsA.club_meeting, -1)
  const five = calcScorecard({}, { ilt_charity: 5, club_meeting: 5 }, {}, 2018, false, {})
  assert.equal(five.partsA.ilt_charity, 0.5)
  assert.equal(five.partsA.club_meeting, 1)
  const ten = calcScorecard({}, { ilt_charity: 10, club_meeting: 12 }, {}, 2018, false, {})
  assert.equal(ten.partsA.ilt_charity, 0.5)
  assert.equal(ten.partsA.club_meeting, 1)
})

test('sheet example row calculates Intra State Ride at 4568 km by riding', () => {
  const c = calcScorecard({}, {}, { intrastate_ride: 4568 }, 2024, false, { intrastate_ride: 'riding' })
  assert.equal(c.partsB.intrastate_ride, 0.6852)
  assert.equal(c.partsA.ilt_charity, -0.5)
  assert.equal(c.partsA.club_meeting, -1)
  assert.equal(c.total, -0.8148)
})

test('fixed events and distance rides mix riding and attending independently', () => {
  const c = calcScorecard({}, { ilt_charity: 5, club_meeting: 5 }, { intl_ride: 10000, interstate_ride: 5000, intrastate_ride: 3000 }, 2018, false, {
    nerm: 'attending',
    intl_ride: 'riding', interstate_ride: 'attending', intrastate_ride: 'riding',
  })
  assert.equal(c.partsA.nerm, 2)
  assert.equal(c.partsA.ilt_charity, 0.5)
  assert.equal(c.partsA.club_meeting, 1)
  assert.equal(c.partsB.intl_ride, 0.6)
  assert.equal(c.partsB.interstate_ride, 0.3)
  assert.equal(c.partsB.intrastate_ride, 0.45)
  assert.equal(c.total, 4.85)
})

test('no mode awards 0 for mode rows; invalid modes and bad kilometres are sanitised; exempt year keeps kilometre RP', () => {
  assert.equal(calcScorecard({}, {}, {}, 2024, false, {}).total, -1.5)
  assert.deepEqual(sanitizeHistoricalModes({ nerm: 'riding', ilt_club: 'both', ilt_charity: 'riding', bad: 'riding' }), { nerm: 'riding' })
  const c = calcScorecard({}, {}, { intrastate_ride: -500 }, 2024, false, { nerm: 'both', intrastate_ride: 'riding' })
  assert.equal(c.total, -1.5)
  const ex = calcScorecard({}, { ilt_charity: 3, club_meeting: 2 }, { intrastate_ride: 4568 }, 2024, true, { nerm: 'riding', intrastate_ride: 'riding' })
  assert.equal(ex.total, 0.6852)
})

test('legacy saved historical cards without modes keep their old calculation', () => {
  const legacy = calcScorecard(LEGACY_RULES, { re_rider_mania: 1, nerm: 1 }, { intrastate_ride: 5000 }, 2019)
  assert.equal(legacy.total, 4.15)
  const split = calcScorecard(LEGACY_RULES, {}, { intrastate_ride: 5000 }, 2019, false, { intrastate_ride: 'riding' })
  assert.equal(split.total, -0.75)
})
