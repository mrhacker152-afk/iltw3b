// Club dates always follow Indian Standard Time (UTC+5:30, no DST).
// Computed from the UTC timestamp so they never depend on the server's or
// browser's local timezone, or on Node having full timezone data installed.
export const CLUB_TIME_ZONE = 'Asia/Kolkata'
const CLUB_OFFSET_MS = 330 * 60000

export function clubDateStr(date = new Date()) {
  const ms = date instanceof Date ? date.getTime() : typeof date === 'number' ? date : new Date(date).getTime()
  if (!Number.isFinite(ms)) return ''
  return new Date(ms + CLUB_OFFSET_MS).toISOString().slice(0, 10)
}

export function clubToday(date = new Date()) {
  return clubDateStr(date)
}

export function clubYear(date = new Date()) {
  return Number(clubDateStr(date).slice(0, 4))
}

export function clubMonth(date = new Date()) {
  return clubDateStr(date).slice(0, 7)
}
