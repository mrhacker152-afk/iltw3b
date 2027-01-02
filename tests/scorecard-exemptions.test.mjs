import test from 'node:test'
import assert from 'node:assert/strict'
import { calcScorecard, sanitizeExemptEvents, scorecardEventKeys } from '../lib/scorecardPolicy.js'

const rules = {
  milestones: [
    { key: 're_rider_mania', name: 'RE Rider Mania', pointsEach: 2, mode: 'flat', minRequired: 0 },
    { key: 'bobmc_rider_mania', name: 'BOBMC Rider Mania', pointsEach: 3, mode: 'flat', minRequired: 0 },
    { key: 'nerm', name: 'Near NERM', pointsEach: 1, minRequired: 0 },
  ],
  distance: [
    { key: 'intl_ride', name: 'International Ride (per 5K km)', per5k: 0.5 },
    { key: 'interstate_ride', name: 'Inter State Ride (per 5K km)', per5k: 0.25 },
  ],
}

test('an exempt year zeroes events but still counts kilometre RP', () => {
  const c = calcScorecard(rules, { bobmc_rider_mania: 1, nerm: 1 }, { intl_ride: 10000 }, 2026, true)
  assert.equal(c.partsA.bobmc_rider_mania, 0)
  assert.equal(c.partsA.nerm, 0)
  assert.equal(c.totalA, 0)
  assert.equal(c.partsB.intl_ride, 1)
  assert.equal(c.totalB, 1)
  assert.equal(c.total, 1)
})

test('a manual event exemption zeroes only that event and keeps other events and kilometres', () => {
  const c = calcScorecard(rules, { bobmc_rider_mania: 1, nerm: 2 }, { intl_ride: 10000 }, 2026, false, undefined, ['bobmc_rider_mania'])
  assert.equal(c.partsA.bobmc_rider_mania, 0)
  assert.equal(c.partsA.re_rider_mania, 0)
  assert.equal(c.partsA.nerm, 2)
  assert.equal(c.totalA, 2)
  assert.equal(c.partsB.intl_ride, 1)
  assert.equal(c.total, 3)
})

test('only real event keys can be exempted, never kilometre rows', () => {
  assert.deepEqual(scorecardEventKeys(rules, 2026), ['re_rider_mania', 'bobmc_rider_mania', 'nerm'])
  assert.deepEqual(sanitizeExemptEvents(rules, 2026, ['intl_ride', 'nerm', 'bobmc_rider_mania', 'nerm', 'unknown']), ['bobmc_rider_mania', 'nerm'])
  assert.deepEqual(sanitizeExemptEvents(rules, 2026, null), [])
  assert.deepEqual(sanitizeExemptEvents(rules, 2020, ['intl_ride', 'bobmc_rider_mania', 'ilt_club', 'club_meeting']), ['bobmc_rider_mania', 'ilt_club', 'club_meeting'])
})

test('historical exempt years keep kilometre rows and manual exclusions leave other events intact', () => {
  const exempt = calcScorecard(rules, { ilt_charity: 5 }, { intl_ride: 5000 }, 2020, true, { intl_ride: 'riding', bobmc_rider_mania: 'riding' })
  assert.equal(exempt.partsA.bobmc_rider_mania, 0)
  assert.equal(exempt.partsA.ilt_charity, 0)
  assert.equal(exempt.partsB.intl_ride, 0.3)
  assert.equal(exempt.total, 0.3)

  const manual = calcScorecard(rules, { ilt_charity: 5, club_meeting: 5 }, { intl_ride: 5000 }, 2020, false, { bobmc_rider_mania: 'riding', nerm: 'riding', intl_ride: 'riding' }, ['bobmc_rider_mania'])
  assert.equal(manual.partsA.bobmc_rider_mania, 0)
  assert.equal(manual.partsA.nerm, 4)
  assert.equal(manual.partsA.ilt_charity, 0.5)
  assert.equal(manual.partsA.club_meeting, 1)
  assert.equal(manual.partsB.intl_ride, 0.3)
  assert.equal(manual.total, 5.8)
})
