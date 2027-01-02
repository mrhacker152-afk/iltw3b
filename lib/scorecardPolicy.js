// Negative RP penalties are not applied for these ride years.
export const NO_NEGATIVE_RP_FROM_YEAR = 2013
export const NO_NEGATIVE_RP_TO_YEAR = 2024

// Ride years before this cannot be selected or saved any more.
export const MIN_RIDE_YEAR = NO_NEGATIVE_RP_FROM_YEAR

// 2013-2024 used the club's event sheet: every event is counted either
// "By Riding" or "Just Attending", with separate point rates for both.
export const HISTORICAL_SCORECARD_FROM_YEAR = 2013
export const HISTORICAL_SCORECARD_TO_YEAR = 2024

// Charity rides and club meetings are attendance based: 0.5 RP for every
// block of 5 attendances (minimum 5, capped at 10), and a penalty below 5.
export const ATTENDANCE_BLOCK_RULES = {
  ilt_charity: { flat: true, blockSize: 5, pointsPerBlock: 0.5, minRequired: 5, penalty: -0.5, maxCounted: 10 },
  club_meeting: { flat: true, blockSize: 5, pointsPerBlock: 1, minRequired: 5, penalty: -1, maxCounted: 10 },
}

export function isAttendanceBlockKey(key) {
  return Object.prototype.hasOwnProperty.call(ATTENDANCE_BLOCK_RULES, key)
}

export function attendanceBlockPoints(count, rule = {}) {
  const n = Math.max(0, Math.floor(Number(count) || 0))
  const minRequired = Math.max(0, Number(rule.minRequired ?? 5))
  if (n < minRequired) return Number(rule.penalty ?? 0)
  if (rule.flat) return Number(rule.pointsPerBlock ?? rule.pointsEach ?? 0)
  const blockSize = Math.max(1, Number(rule.blockSize ?? 5))
  const maxCounted = Math.max(0, Number(rule.maxCounted ?? 0))
  const counted = maxCounted > 0 ? Math.min(n, maxCounted) : n
  return Math.floor(counted / blockSize) * (Number(rule.pointsPerBlock ?? rule.pointsEach ?? 0))
}

export const HISTORICAL_EVENT_RULES = [
  { key: 're_rider_mania', name: 'RE Rider Mania', riding: 5, attending: 2.5 },
  { key: 'bobmc_rider_mania', name: 'BOBMC Rider Mania', riding: 5, attending: 2.5 },
  { key: 'nerm', name: 'NEAR NERM', riding: 4, attending: 2 },
  { key: 'interstate_club', name: 'Inter State Club Events', riding: 2, attending: 1 },
  { key: 'ilt_club', name: 'ILT Club Events', riding: 1, attending: 1 },
  { key: 'ilt_charity', name: 'ILT Charity Rides', attendance: true, ...ATTENDANCE_BLOCK_RULES.ilt_charity },
  { key: 'intl_ride', name: 'International Ride (per 5K Kms)', riding: 0.3, attending: 0.2, perKms: 5000 },
  { key: 'interstate_ride', name: 'Inter State Ride (per 2.5K Kms)', riding: 0.25, attending: 0.15, perKms: 2500 },
  { key: 'intrastate_ride', name: 'Intra State Ride (per 1K Kms)', riding: 0.15, attending: 0.1, perKms: 1000 },
  { key: 'club_meeting', name: 'Club Meeting Attendance', attendance: true, ...ATTENDANCE_BLOCK_RULES.club_meeting },
]

export function scorecardAllowsNegativeRp(year) {
  const y = Number(year)
  return !(Number.isFinite(y) && y >= NO_NEGATIVE_RP_FROM_YEAR && y <= NO_NEGATIVE_RP_TO_YEAR)
}

export function applyScorecardYearPolicy(points, year) {
  const n = Number(points) || 0
  return n < 0 && !scorecardAllowsNegativeRp(year) ? 0 : n
}

export function isHistoricalScorecardYear(year) {
  const y = Number(year)
  return Number.isFinite(y) && y >= HISTORICAL_SCORECARD_FROM_YEAR && y <= HISTORICAL_SCORECARD_TO_YEAR
}

export function sanitizeHistoricalModes(input = {}) {
  const out = {}
  for (const row of HISTORICAL_EVENT_RULES) {
    if (row.attendance) continue
    const mode = input?.[row.key]
    if (mode === 'riding' || mode === 'attending') out[row.key] = mode
  }
  return out
}

export function historicalRowPoints(row, mode, km, count) {
  if (row.attendance) return attendanceBlockPoints(count, row)
  if (mode !== 'riding' && mode !== 'attending') return 0
  const rate = mode === 'riding' ? row.riding : row.attending
  if (!row.perKms) return rate
  const k = Math.min(Math.max(0, Number(km) || 0), 1000000)
  return (k / row.perKms) * rate
}

const round5 = (n) => Math.round(Number(n) * 100000) / 100000

export function scorecardEventKeys(rules, year) {
  if (isHistoricalScorecardYear(year)) return HISTORICAL_EVENT_RULES.filter((row) => !row.perKms).map((row) => row.key)
  return (rules?.milestones || []).map((row) => row.key)
}

export function sanitizeExemptEvents(rules, year, input) {
  const wanted = new Set(Array.isArray(input) ? input.map((key) => String(key)) : [])
  return scorecardEventKeys(rules, year).filter((key) => wanted.has(key))
}

// modes === undefined keeps old saved scorecards (before the riding/attending
// split) on their original rules, so their totals do not change on export.
export function calcScorecard(rules, counts = {}, km = {}, year, exempt = false, modes, exemptEvents = []) {
  const manualExempt = new Set(Array.isArray(exemptEvents) ? exemptEvents : [])
  const historical = isHistoricalScorecardYear(year) && modes !== undefined && modes !== null
  if (historical) {
    const active = sanitizeHistoricalModes(modes)
    const partsA = {}, partsB = {}
    let a = 0, b = 0
    for (const row of HISTORICAL_EVENT_RULES) {
      // An exempt year and manual event exemptions zero events, never kilometre rows.
      const zeroed = manualExempt.has(row.key) || (exempt && !row.perKms)
      const raw = zeroed ? 0 : historicalRowPoints(row, active[row.key], km?.[row.key], counts?.[row.key])
      const pts = row.attendance ? raw : applyScorecardYearPolicy(raw, year)
      if (row.perKms) {
        partsB[row.key] = round5(pts)
        b += pts
      } else {
        partsA[row.key] = round5(pts)
        a += pts
      }
    }
    return { partsA, partsB, totalA: round5(a), totalB: round5(b), total: round5(a + b) }
  }

  const partsA = {}, partsB = {}
  let a = 0, b = 0
  for (const r of rules.milestones) {
    if (exempt || manualExempt.has(r.key)) {
      partsA[r.key] = 0
      continue
    }
    const n = Math.min(Math.max(0, Math.floor(Number(counts[r.key]) || 0)), 1000)
    let pts
    if (isAttendanceBlockKey(r.key)) {
      pts = attendanceBlockPoints(n, { ...r, ...ATTENDANCE_BLOCK_RULES[r.key] })
    } else {
      if (n < (r.minRequired || 0)) pts = r.penalty || 0
      else if (r.mode === 'flat') pts = n > 0 ? r.pointsEach : 0
      else pts = (r.maxCounted > 0 ? Math.min(n, r.maxCounted) : n) * r.pointsEach
      pts = applyScorecardYearPolicy(pts, year)
    }
    partsA[r.key] = round5(pts); a += pts
  }
  for (const d of rules.distance) {
    const k = Math.min(Math.max(0, Number(km[d.key]) || 0), 1000000)
    const pts = (k / 5000) * d.per5k
    partsB[d.key] = round5(pts); b += pts
  }
  const totalA = round5(a), totalB = round5(b)
  return { partsA, partsB, totalA, totalB, total: round5(totalA + totalB) }
}
