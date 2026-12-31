// Negative RP penalties are not applied for these ride years.
export const NO_NEGATIVE_RP_FROM_YEAR = 2013
export const NO_NEGATIVE_RP_TO_YEAR = 2024

// Ride years before this cannot be selected or saved any more.
export const MIN_RIDE_YEAR = NO_NEGATIVE_RP_FROM_YEAR

export function scorecardAllowsNegativeRp(year) {
  const y = Number(year)
  return !(Number.isFinite(y) && y >= NO_NEGATIVE_RP_FROM_YEAR && y <= NO_NEGATIVE_RP_TO_YEAR)
}

export function applyScorecardYearPolicy(points, year) {
  const n = Number(points) || 0
  return n < 0 && !scorecardAllowsNegativeRp(year) ? 0 : n
}
