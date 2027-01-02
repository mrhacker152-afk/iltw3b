import { MongoClient } from 'mongodb'
import { v4 as uuidv4 } from 'uuid'
import { NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import nodemailer from 'nodemailer'
import { revalidatePath } from 'next/cache'
import fsp from 'fs/promises'
import nodePath from 'path'
import * as XLSX from 'xlsx'
import { randomInt } from 'crypto'
import {
  CHAT_PROTOCOL_VERSION, MAX_MESSAGE_LENGTH, resolveChatMember, touchPresence,
  isRecentlyOnline, idsOf, findPartner, threadIds, canonicalIdMap, presentMessage,
  buildConversations, buildContacts, takeSendToken,
} from '@/lib/chat'
import {
  applyScorecardYearPolicy, NO_NEGATIVE_RP_FROM_YEAR, NO_NEGATIVE_RP_TO_YEAR, MIN_RIDE_YEAR,
  calcScorecard, sanitizeHistoricalModes, sanitizeExemptEvents, isHistoricalScorecardYear, HISTORICAL_EVENT_RULES,
  isAttendanceBlockKey, ATTENDANCE_BLOCK_RULES,
} from '@/lib/scorecardPolicy'
import { clubDateStr, clubToday, clubYear } from '@/lib/clubDate'
import {
  EXEC_POSITIONS, ELECTION_STATUSES,
  positionForMember, positionLabel, isRegisteredMember, canManageElections,
  electionPhase, validateBallot, tallyElection, validateTiebreak, votingDayFor,
  electionVotingDay, isValidVotingDate, electionWindow, formatIstDateTime, parseElectionDateTime,
  buildElectionArchive, electionWinners,
} from '@/lib/electionPolicy'

// MongoDB connection
let client
let db

const JWT_SECRET = process.env.JWT_SECRET || 'iltmc-super-secret-key-2013'

// Email transporter
let emailTransporter = null

function getEmailTransporter() {
  if (!emailTransporter) {
    emailTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: false,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 15000,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS?.replace(/\s/g, '') // Remove spaces from app password
      }
    })
  }
  return emailTransporter
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// All accounts matching an email, regardless of letter case or stray spaces
async function findAccountsByEmail(db, email) {
  const norm = normalizeEmail(email)
  if (!norm) return []
  return db.collection('member_accounts')
    .find({ email: { $regex: `^\\s*${escapeRegex(norm)}\\s*$`, $options: 'i' } })
    .toArray()
}

const SETTLED_APPROVAL = (status) => !status || !['pending', 'form_submitted', 'rejected'].includes(status)

// Send email notification
async function sendEmailNotification(subject, htmlContent, toEmail = null) {
  try {
    const transporter = getEmailTransporter()
    const mailOptions = {
      from: `"ILTMC Website" <${process.env.SMTP_USER}>`,
      to: toEmail || process.env.NOTIFICATION_EMAIL || 'intrepidusleonestripura@gmail.com',
      subject: subject,
      html: htmlContent
    }
    await transporter.sendMail(mailOptions)
    console.log('Email sent successfully:', subject)
    return true
  } catch (error) {
    console.error('Email send error:', error)
    return false
  }
}

// Captchas are stored in MongoDB (with expiration) so they survive server restarts
// and work across worker processes; an in-memory map broke logins after restarts
const CAPTCHA_TTL_MS = 5 * 60 * 1000

// Online users store (in-memory)
const onlineUsers = new Map() // memberId -> { lastSeen: Date, socketId: string }

// Update user online status
function updateOnlineStatus(memberId) {
  onlineUsers.set(memberId, { lastSeen: new Date(), isOnline: true })
}

// Get online status for a user
function getOnlineStatus(memberId) {
  const status = onlineUsers.get(memberId)
  if (!status) return { isOnline: false, lastSeen: null }
  
  // Consider user offline if last activity was more than 2 minutes ago
  const now = new Date()
  const diff = now - new Date(status.lastSeen)
  const isOnline = diff < 2 * 60 * 1000 // 2 minutes
  
  return { isOnline, lastSeen: status.lastSeen }
}


// ==================== DOCUMENT VAULT (stored on this server's disk) ====================
// Files are written to UPLOAD_DIR (set in .env on your VPS, e.g. /var/www/iltmc-uploads).
// Defaults to <project>/uploads. Keep this folder OUTSIDE deployments that wipe the project folder.
const UPLOAD_ROOT = process.env.UPLOAD_DIR || nodePath.join(process.cwd(), 'uploads')
const VAULT_DIR = nodePath.join(UPLOAD_ROOT, 'vault')
const VAULT_DOC_TYPES = { driving_license: 'Driving License', id_card: 'ID Card' }

function detectFileType(buf, fileName = '') {
  if (buf.length > 4) {
    if (buf[0] === 0xFF && buf[1] === 0xD8) return { ext: 'jpg', mime: 'image/jpeg' }
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' }
    if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return { ext: 'pdf', mime: 'application/pdf' }
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return { ext: 'gif', mime: 'image/gif' }
    if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { ext: 'webp', mime: 'image/webp' }
  }
  const e = (fileName.split('.').pop() || '').toLowerCase()
  const map = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf', webp: 'image/webp', gif: 'image/gif' }
  if (map[e]) return { ext: e === 'jpeg' ? 'jpg' : e, mime: map[e] }
  return { ext: 'bin', mime: 'application/octet-stream' }
}

// Save one document (base64) into the permanent vault. force=true always adds a new entry (used on fresh submissions).
async function saveVaultDocument(db, { docType, base64, fileName, applicantName, email, phone, source, sourceId, force = false }) {
  if (!base64 || !VAULT_DOC_TYPES[docType]) return null
  if (!force) {
    if (await db.collection('document_vault').findOne({ sourceId, docType })) return null
    if (await db.collection('document_vault_removed').findOne({ sourceId, docType })) return null
  }
  const raw = base64.startsWith('data:') ? base64.split(',')[1] : base64
  const buf = Buffer.from(raw || '', 'base64')
  if (!buf.length) return null
  const id = uuidv4()
  const { ext, mime } = detectFileType(buf, fileName || '')
  await fsp.mkdir(VAULT_DIR, { recursive: true })
  const storedName = `${id}.${ext}`
  await fsp.writeFile(nodePath.join(VAULT_DIR, storedName), buf)
  const doc = {
    id, docType, storedName, mimeType: mime, size: buf.length,
    fileName: fileName || storedName,
    applicantName: applicantName || 'Unknown', email: email || '', phone: phone || '',
    source: source || 'manual', sourceId: sourceId || '',
    createdAt: new Date()
  }
  await db.collection('document_vault').insertOne(doc)
  return doc
}

// Save both DL + ID of an applicant (safe: never throws, so applying never fails because of the vault)
async function vaultApplicantDocs(db, info, force = true) {
  try {
    await saveVaultDocument(db, { ...info, docType: 'driving_license', base64: info.drivingLicense, fileName: info.drivingLicenseFileName, force })
    await saveVaultDocument(db, { ...info, docType: 'id_card', base64: info.aadhaarCard, fileName: info.aadhaarFileName, force })
  } catch (e) {
    console.error('Vault save error:', e)
  }
}

// Import documents of older applications/members that are not in the vault yet
async function syncVaultFromExisting(db) {
  try {
    const have = await db.collection('document_vault').distinct('sourceId')
    const removed = await db.collection('document_vault_removed').distinct('sourceId')
    const skip = [...have, ...removed]
    const hasDocs = { $or: [{ aadhaarCard: { $exists: true, $nin: ['', null] } }, { drivingLicense: { $exists: true, $nin: ['', null] } }] }
    const apps = await db.collection('applications').find({ ...hasDocs, id: { $nin: skip } }).toArray()
    for (const a of apps) {
      await vaultApplicantDocs(db, { applicantName: a.name, email: a.email, phone: a.phone, source: 'application', sourceId: a.id, aadhaarCard: a.aadhaarCard, aadhaarFileName: a.aadhaarFileName, drivingLicense: a.drivingLicense, drivingLicenseFileName: a.drivingLicenseFileName }, false)
    }
    const mems = await db.collection('members').find({ ...hasDocs, id: { $nin: skip } }).toArray()
    for (const m of mems) {
      await vaultApplicantDocs(db, { applicantName: m.name, email: m.email, phone: m.phone, source: 'member', sourceId: m.id, aadhaarCard: m.aadhaarCard, aadhaarFileName: m.aadhaarFileName, drivingLicense: m.drivingLicense, drivingLicenseFileName: m.drivingLicenseFileName }, false)
    }
  } catch (e) {
    console.error('Vault sync error:', e)
  }
}

// Fields that must never be shown on public pages
const PRIVATE_MEMBER_FIELDS = ['password', 'aadhaarCard', 'aadhaarFileName', 'drivingLicense', 'drivingLicenseFileName',
  'email', 'phone', 'accountId', 'rankPointsLink', 'reason', 'experience', 'reviewedBy']
function toPublicMember(m) {
  const { _id, ...rest } = m
  PRIVATE_MEMBER_FIELDS.forEach((k) => delete rest[k])
  return rest
}

// Profile pictures travel as cacheable URLs, not inline base64: one list request
// used to carry every member's photo (tens of MB) on every page load.
function memberPictureUrl(m) {
  if (!m || !m.id) return ''
  const v = m.updatedAt ? new Date(m.updatedAt).getTime() : (m.createdAt ? new Date(m.createdAt).getTime() : 0)
  return `/api/members/${m.id}/picture?v=${v}`
}



// ---- Badge images (uploaded by admin, stored on the server disk, served publicly) ----
const BADGE_DIR = nodePath.join(UPLOAD_ROOT, 'badges')
function cleanBadgeImage(body) {
  if (body.badgeImage === undefined) return
  const v = String(body.badgeImage || '')
  if (v && !/^\/api\/badges\/[a-f0-9-]+\.(png|jpg|webp|gif)$/.test(v)) delete body.badgeImage
}

// ---- Rank points -> badge (rank) ----
// Thresholds from the club's RP sheet ("Rank Details"): Rubble <10, Rock 11-25, Iron 26-35, Iron Clad 36-50,
// Boulder 51-75, Shot Gun 76-100, Gunner >100. A rank applies when points are ABOVE its value (Rubble 0 = everyone).
const DEFAULT_RANK_POINTS = { Rubble: 0, Rock: 10, Iron: 25, 'Iron Clad': 35, Boulder: 50, Shotgun: 75, Gunner: 100 }
const OLD_PLACEHOLDER_POINTS = { Rubble: 0, Rock: 100, Iron: 250, 'Iron Clad': 500, Boulder: 1000, Shotgun: 2000, Gunner: 4000 }

function pickRank(ranks, points) {
  const eligible = ranks
    .filter(r => typeof r.minPoints === 'number' && (r.minPoints === 0 || points > r.minPoints))
    .sort((a, b) => b.minPoints - a.minPoints)
  return eligible[0] || null
}
const round2 = (n) => Math.round(Number(n) * 100) / 100

async function rankForPoints(db, points) {
  const ranks = await db.collection('ranks').find({}).toArray()
  return pickRank(ranks, points)
}

// Re-apply badges to every member that has rank points (called after rank thresholds change)
async function recomputeAllRanks(db) {
  const members = await db.collection('members').find({ rankPoints: { $type: 'number' } }).project({ id: 1, rankPoints: 1, rank: 1 }).toArray()
  for (const m of members) {
    const r = await rankForPoints(db, m.rankPoints)
    if (r && r.name !== m.rank) await db.collection('members').updateOne({ id: m.id }, { $set: { rank: r.name } })
  }
}

// ---- Profile extras: cover image + social links ----
const SOCIAL_KEYS = ['instagram', 'facebook', 'youtube', 'x', 'website']
function sanitizeSocialLinks(input) {
  const out = {}
  for (const k of SOCIAL_KEYS) {
    let v = String(input?.[k] || '').trim().slice(0, 300)
    if (!v) continue
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v
    try {
      const u = new URL(v)
      if (!['http:', 'https:'].includes(u.protocol)) continue
      out[k] = u.toString()
    } catch (e) { /* ignore invalid */ }
  }
  return out
}
function isValidImageDataUrl(v, maxLen = 2_000_000) {
  return typeof v === 'string' && v.length <= maxLen && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)
}
function isValidHttpUrl(v) {
  try { const u = new URL(v); return ['http:', 'https:'].includes(u.protocol) } catch (e) { return false }
}

// ---- Weekend rides ----
const COORDINATOR_POSITIONS = ['ride coordinator', 'road captain']
function isCoordinator(member) {
  return !!member && COORDINATOR_POSITIONS.includes(String(member.position || '').toLowerCase())
}


// ---- Weekend ride attendance -> km ----
async function syncRideKm(db, ride) {
  const dist = ride.distanceKm || 0
  const ids = ride.status === 'cancelled' || dist <= 0 ? [] : (ride.attendedIds || [])
  await db.collection('km_entries').deleteMany({ rideId: ride.id, source: 'weekend_ride', memberId: { $nin: ids } })
  for (const memberId of ids) {
    const p = (ride.participants || []).find(x => x.memberId === memberId)
    await db.collection('km_entries').updateOne(
      { rideId: ride.id, source: 'weekend_ride', memberId },
      {
        $set: { km: dist, date: ride.date, note: `Weekend ride: ${ride.title}`, memberName: p?.name || '', status: 'approved', updatedAt: new Date() },
        $setOnInsert: { id: uuidv4(), createdAt: new Date(), reviewedAt: new Date() }
      },
      { upsert: true }
    )
  }
}

// ---- Bulk rank points import (Excel) ----
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const toNumber = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const n = parseFloat(String(v ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : null
}
const sheetRows = (ws) => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true })

// Finds every "RIDE YEAR: 1 Jan 2026 - 31 Dec 2026" block and its "Total Accumulated RP" value
function extractYearBlocks(rows) {
  const headers = []
  rows.forEach((row, ri) => row.forEach((cell, ci) => {
    const m = typeof cell === 'string' && cell.match(/RIDE\s*YEAR\s*:?\s*\d{1,2}\s*[A-Za-z]{3,9}\s*(\d{4})\s*-\s*\d{1,2}\s*[A-Za-z]{3,9}\s*(\d{4})/i)
    if (m) headers.push({ ri, label: cell.trim().replace(/\s+/g, ' '), startYear: +m[1], endYear: +m[2] })
  }))
  const blocks = []
  headers.forEach((h, i) => {
    const endRow = i + 1 < headers.length ? headers[i + 1].ri : rows.length
    let points = null
    for (let ri = h.ri; ri < endRow && points === null; ri++) {
      for (let ci = 0; ci < rows[ri].length && points === null; ci++) {
        if (typeof rows[ri][ci] === 'string' && /total\s*accumulated\s*rp/i.test(rows[ri][ci])) {
          points = toNumber(rows[ri + 1]?.[ci])
          if (points === null) points = toNumber(rows[ri][ci + 1])
        }
      }
    }
    if (points !== null) blocks.push({ label: h.label, startYear: h.startYear, endYear: h.endYear, points: round2(points) })
  })
  return blocks
}

function pickYearBlock(blocks, wantedYear) {
  if (!blocks.length) return null
  if (wantedYear) return blocks.find(b => String(b.startYear) === String(wantedYear)) || null
  const y = clubYear()
  return blocks.find(b => b.startYear <= y && y <= b.endYear) || blocks[blocks.length - 1]
}

// Master list: first sheet, columns "Name" + "Total Accumulated RP" (or RP / Points); optional "Year"
function parseMasterList(wb, wantedYear) {
  const rows = sheetRows(wb.Sheets[wb.SheetNames[0]])
  let hi = -1, nameCol = -1, ptsCol = -1, yearCol = -1
  for (let ri = 0; ri < Math.min(rows.length, 15) && hi < 0; ri++) {
    const cells = rows[ri].map(c => normName(c))
    const n = cells.findIndex(c => c === 'name' || c === 'full name' || c === 'member' || c === 'member name' || c.endsWith(' name'))
    let pcol = cells.findIndex(c => c.includes('accumulated'))
    if (pcol < 0) pcol = cells.findIndex(c => c === 'rp' || c === 'rps' || c.includes('rank point') || c.includes('points') || c.includes('rp'))
    if (n >= 0 && pcol >= 0) { hi = ri; nameCol = n; ptsCol = pcol; yearCol = cells.findIndex(c => c === 'year' || c === 'ride year') }
  }
  if (hi < 0) throw new Error('Could not find "Name" and "Total Accumulated RP" columns in the first sheet')
  const out = []
  for (let ri = hi + 1; ri < rows.length; ri++) {
    const name = String(rows[ri][nameCol] || '').trim()
    const pts = toNumber(rows[ri][ptsCol])
    if (!name || pts === null) continue
    if (yearCol >= 0 && wantedYear) {
      const y = String(rows[ri][yearCol] || '').trim()
      if (y && !y.includes(String(wantedYear))) continue
    }
    out.push({ name, points: round2(pts), label: yearCol >= 0 ? String(rows[ri][yearCol] || '') : '' })
  }
  return out
}

function matchMember(members, rawName) {
  const target = normName(rawName)
  if (!target) return { type: 'none', candidates: [] }
  const exact = members.filter(m => normName(m.name) === target)
  if (exact.length === 1) return { type: 'exact', member: exact[0] }
  if (exact.length > 1) return { type: 'multiple', candidates: exact }
  const approx = members.filter(m => { const n = normName(m.name); return n.length >= 4 && (target.includes(n) || n.includes(target)) })
  if (approx.length === 1) return { type: 'approx', member: approx[0] }
  return { type: approx.length > 1 ? 'multiple' : 'none', candidates: approx }
}


// ==================== ROAD POINTS (events, attendance, penalties) ====================
// Values from the club's Road Points table (editable by admin in the "Road Points" tab)
const RP_DEFAULT_CATEGORIES = [
  { key: 're_rider_mania', name: 'RE Rider Mania / Moto Verse', points: 5, penalty: 0, maxPerYear: 1, minRequired: 0 },
  { key: 'bobmc', name: 'BOBMC Rider Mania', points: 5, penalty: -2, maxPerYear: 1, minRequired: 1 },
  { key: 'nerm', name: 'NEAR NERM', points: 4, penalty: -2.5, maxPerYear: 1, minRequired: 1 },
  { key: 'intl_moto', name: 'International Moto Event', points: 4, penalty: 0, maxPerYear: 0, minRequired: 0 },
  { key: 'national_moto', name: 'National Moto Event', points: 3, penalty: 0, maxPerYear: 0, minRequired: 0 },
  { key: 'ne_club', name: 'NE Club Events', points: 2, penalty: -0.25, maxPerYear: 6, minRequired: 1 },
  { key: 'ilt_club', name: 'ILT Club Events', points: 1, penalty: -2, maxPerYear: 1, minRequired: 1 },
  { key: 'ilt_charity', name: 'ILT Charity / Club Rides (Sunday Rides)', points: 0.5, penalty: -0.5, maxPerYear: 10, minRequired: 5 },
  { key: 'club_meeting', name: 'Club Meeting Attendance', points: 0.5, penalty: -1, maxPerYear: 10, minRequired: 5 },
  { key: 'intl_ride', name: 'International Ride (per 5000 km)', points: 0.5, penalty: 0, maxPerYear: 0, minRequired: 0, perUnit: true },
  { key: 'interstate_ride', name: 'Inter State Ride (per 5000 km)', points: 0.25, penalty: 0, maxPerYear: 0, minRequired: 0, perUnit: true },
  { key: 'intrastate_ride', name: 'Intra State Ride (per 5000 km)', points: 0.15, penalty: 0, maxPerYear: 0, minRequired: 0, perUnit: true },
  { key: 'club_subscription', name: 'Club Subscription On Time', points: 1, penalty: 0, maxPerYear: 1, minRequired: 0 },
]
const SESSION_TYPES = { sunday_ride: { label: 'Sunday Ride', categoryKey: 'ilt_charity' }, club_meeting: { label: 'Club Meeting', categoryKey: 'club_meeting' } }

async function ensureRpCategories(db) {
  if ((await db.collection('rp_categories').countDocuments({})) === 0) {
    await db.collection('rp_categories').insertMany(RP_DEFAULT_CATEGORIES.map(c => ({ id: uuidv4(), ...c })))
  }
}

// Change a member's rank points by `delta` (clamped at 0 unless allowNegative), update the rank badge and write a history row
async function changeMemberPoints(db, member, delta, label, source, extra = {}, opts = {}) {
  const before = typeof member.rankPoints === 'number' ? member.rankPoints : 0
  const raw = round2(before + delta)
  const after = opts.allowNegative ? raw : Math.max(0, raw)
  const ranks = await db.collection('ranks').find({}).toArray()
  const rank = pickRank(ranks, after)
  const set = { rankPoints: after, rankPointsUpdatedAt: new Date() }
  if (rank) set.rank = rank.name
  await db.collection('members').updateOne({ id: member.id }, { $set: set })
  await db.collection('rank_points_history').insertOne({
    id: uuidv4(), memberId: member.id, memberName: member.name, points: after, rideYear: label,
    previousPoints: before, previousRank: member.rank || '', rank: rank?.name || member.rank || '',
    source, ...extra, appliedAt: new Date()
  })
  return { before, after, applied: round2(after - before), rank: rank?.name || member.rank || '' }
}

const hasMinimumAttendance = (category) => Number(category?.minRequired || 0) > 1

async function reconcileCategoryAwards(db, { memberId, category, rideYear, adminId, source = 'attendance-threshold', removedPoints = 0 }) {
  const records = await db.collection('rp_awards')
    .find({ memberId, categoryKey: category.key, rideYear, kind: 'award' })
    .sort({ date: 1, createdAt: 1, id: 1 }).toArray()
  if (!records.length) return { attended: 0, earned: 0, delta: 0 }

  const blockRule = isAttendanceBlockKey(category.key) ? ATTENDANCE_BLOCK_RULES[category.key] : null
  const minRequired = Math.max(0, Number(blockRule ? blockRule.minRequired : category.minRequired) || 0)
  const maxPerYear = Math.max(0, Number(blockRule ? blockRule.maxCounted : category.maxPerYear) || 0)
  const attended = records.length
  const pendingMinimum = minRequired > 1 && attended < minRequired
  let beforeTotal = round2(Number(removedPoints) || 0), afterTotal = 0
  const changes = records.map((record, index) => {
    const before = round2(Number(record.pointsApplied) || 0)
    beforeTotal = round2(beforeTotal + before)
    let points = 0, capped = false, pending = false
    if (pendingMinimum) pending = true
    else if (maxPerYear > 0 && index >= maxPerYear) capped = true
    else if (blockRule) {
      if (blockRule.flat) {
        if (index === blockRule.blockSize - 1) points = round2(blockRule.pointsPerBlock)
      } else if ((index + 1) % blockRule.blockSize === 0) points = round2(blockRule.pointsPerBlock)
    }
    else {
      const units = category.perUnit ? Math.max(0, Number(record.units) || 0) : 1
      points = round2((Number(category.points) || 0) * units)
    }
    afterTotal = round2(afterTotal + points)
    return { record, points, capped, pendingMinimum: pending }
  })

  const delta = round2(afterTotal - beforeTotal)
  const member = await db.collection('members').findOne({ id: memberId })
  if (!member) return { attended, earned: beforeTotal, delta: 0 }
  if (delta > 0 && member.rpFrozenYear === rideYear) return { attended, earned: beforeTotal, delta: 0 }

  if (delta !== 0) {
    const label = delta > 0
      ? `${category.name} - attendance requirement met`
      : `${category.name} - attendance requirement adjusted`
    await changeMemberPoints(db, member, delta, label, source, { appliedBy: adminId })
  }
  for (const change of changes) {
    const { record } = change
    const needUpdate = Number(record.pointsApplied) !== change.points
      || !!record.capped !== change.capped
      || !!record.pendingMinimum !== change.pendingMinimum
      || Number(record.pointsWanted) !== change.points
    if (needUpdate) {
      await db.collection('rp_awards').updateOne({ id: record.id }, { $set: {
        pointsWanted: change.points, pointsApplied: change.points,
        capped: change.capped, pendingMinimum: change.pendingMinimum
      } })
    }
  }
  return { attended, earned: afterTotal, delta }
}

async function awardRoadPoints(db, { member, category, date, eventId, eventTitle, sessionId, units = 1, source, adminId }) {
  const dateStr = isValidDateStr(String(date || '').slice(0, 10)) ? String(date).slice(0, 10) : todayStr()
  const rideYear = Number(dateStr.slice(0, 4))
  const dup = { memberId: member.id, categoryKey: category.key, kind: 'award' }
  if (eventId) dup.eventId = eventId
  if (sessionId) dup.sessionId = sessionId
  if ((eventId || sessionId) && await db.collection('rp_awards').findOne(dup)) return { skipped: 'already awarded' }

  const fresh = await db.collection('members').findOne({ id: member.id })
  // Members demoted for 12+ months of pending dues earn no Road Points for that riding year
  if (fresh && fresh.rpFrozenYear && fresh.rpFrozenYear === rideYear) return { skipped: 'subscription frozen', frozen: true }
  // Exempt ride years stay at 0 RP: no points are awarded.
  if (fresh && (await exemptionYearSet(db, member.id)).has(rideYear)) return { skipped: 'exempt year', exempted: true, pointsApplied: 0 }

  if (hasMinimumAttendance(category)) {
    const awardId = uuidv4()
    const u = category.perUnit ? Math.max(0, Number(units) || 0) : 1
    await db.collection('rp_awards').insertOne({
      id: awardId, kind: 'award', memberId: member.id, memberName: member.name, categoryKey: category.key, categoryName: category.name,
      eventId: eventId || null, eventTitle: eventTitle || '', sessionId: sessionId || null, date: dateStr, rideYear, units: u,
      pointsWanted: 0, pointsApplied: 0, capped: false, pendingMinimum: true, source, awardedBy: adminId, createdAt: new Date()
    })
    const rec = await reconcileCategoryAwards(db, { memberId: member.id, category, rideYear, adminId })
    const saved = await db.collection('rp_awards').findOne({ id: awardId })
    return { awardId, pointsApplied: rec.delta, capped: !!saved?.capped, pendingMinimum: !!saved?.pendingMinimum }
  }

  const used = await db.collection('rp_awards').countDocuments({ memberId: member.id, categoryKey: category.key, rideYear, kind: 'award' })
  if (category.maxPerYear > 0 && used >= category.maxPerYear) {
    return { skipped: 'yearly limit reached', capped: true, used, max: category.maxPerYear }
  }
  const u = category.perUnit ? Math.max(0, Number(units) || 0) : 1
  if (u <= 0) return { skipped: 'no distance entered' }
  const capped = false
  const wanted = round2(category.points * u)
  const label = `${category.name}${eventTitle ? ' - ' + eventTitle : ''}`
  const awardId = uuidv4()
  const ch = await changeMemberPoints(db, fresh, wanted, label, source, { awardId, appliedBy: adminId })
  await db.collection('rp_awards').insertOne({
    id: awardId, kind: 'award', memberId: member.id, memberName: member.name, categoryKey: category.key, categoryName: category.name,
    eventId: eventId || null, eventTitle: eventTitle || '', sessionId: sessionId || null, date: dateStr, rideYear, units: u,
    pointsWanted: wanted, pointsApplied: ch.applied, capped, source, awardedBy: adminId, createdAt: new Date()
  })
  return { awardId, pointsApplied: ch.applied, capped }
}

async function revokeRoadAward(db, award, adminId) {
  const member = await db.collection('members').findOne({ id: award.memberId })
  if (member && award.pointsApplied) {
    await changeMemberPoints(db, member, -award.pointsApplied, `Removed: ${award.categoryName}${award.eventTitle ? ' - ' + award.eventTitle : ''}`, 'award-removed', { appliedBy: adminId })
  }
  await db.collection('rp_awards').deleteOne({ id: award.id })
}

async function removeRoadAward(db, award, adminId) {
  const category = await db.collection('rp_categories').findOne({ key: award.categoryKey })
  if (!category || !hasMinimumAttendance(category)) return revokeRoadAward(db, award, adminId)
  const removedPoints = round2(Number(award.pointsApplied) || 0)
  await db.collection('rp_awards').deleteOne({ id: award.id })
  return reconcileCategoryAwards(db, { memberId: award.memberId, category, rideYear: award.rideYear, adminId, source: 'award-removed', removedPoints })
}

function isValidDateStr(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d + 'T00:00:00Z').getTime())
}
function todayStr(date = new Date()) {
  return clubDateStr(date)
}

// ==================== YEARLY SCORECARD (counts + kilometres -> points per ride year) ====================
// Defaults copied from the club's Google Sheet scorecard. Admin can edit them.
const SCORECARD_DEFAULTS = {
  milestones: [
    { key: 're_rider_mania', name: 'RE Rider Mania / Moto Verse', mode: 'each', pointsEach: 5, minRequired: 0, penalty: 0, maxCounted: 1 },
    { key: 'bobmc', name: 'BOBMC Rider Mania', mode: 'each', pointsEach: 5, minRequired: 1, penalty: -2, maxCounted: 1 },
    { key: 'nerm', name: 'Near NERM', mode: 'each', pointsEach: 4, minRequired: 1, penalty: -2.5, maxCounted: 1 },
    { key: 'intl_moto', name: 'International Moto Event', mode: 'each', pointsEach: 4, minRequired: 0, penalty: 0, maxCounted: 0 },
    { key: 'national_moto', name: 'National Moto Event', mode: 'each', pointsEach: 3, minRequired: 0, penalty: 0, maxCounted: 0 },
    { key: 'ne_club', name: 'NE Club Events', mode: 'each', pointsEach: 2, minRequired: 1, penalty: -0.25, maxCounted: 6 },
    { key: 'ilt_club', name: 'ILT Club Events', mode: 'each', pointsEach: 1, minRequired: 1, penalty: -2, maxCounted: 1 },
    { key: 'ilt_charity', name: 'ILT Charity / Club Rides', mode: 'each', blockSize: 5, pointsEach: 0.5, minRequired: 5, penalty: -0.5, maxCounted: 10 },
    { key: 'club_meeting', name: 'Club Meeting Attendance', mode: 'each', blockSize: 5, pointsEach: 0.5, minRequired: 5, penalty: -1, maxCounted: 10 },
  ],
  distance: [
    { key: 'intl_ride', name: 'International Ride (per 5K km)', per5k: 0.5 },
    { key: 'interstate_ride', name: 'Inter State Ride (per 5K km)', per5k: 0.25 },
    { key: 'intrastate_ride', name: 'Intra State Ride (per 5K km)', per5k: 0.15 },
  ],
}
const round5 = (n) => Math.round(Number(n) * 100000) / 100000
async function getScorecardRules(db) {
  const doc = await db.collection('scorecard_rules').findOne({ id: 'main' })
  const rules = doc
    ? { milestones: doc.milestones || SCORECARD_DEFAULTS.milestones, distance: doc.distance || SCORECARD_DEFAULTS.distance }
    : JSON.parse(JSON.stringify(SCORECARD_DEFAULTS))
  rules.milestones = rules.milestones.map((r) => {
    if (!isAttendanceBlockKey(r.key)) return r
    const b = ATTENDANCE_BLOCK_RULES[r.key]
    return { ...r, mode: 'each', flat: !!b.flat, blockSize: b.blockSize, pointsEach: b.pointsPerBlock, minRequired: b.minRequired, penalty: b.penalty, maxCounted: b.maxCounted }
  })
  return rules
}
function normalizeScorecardInput(rules, year, countsIn, kmIn, modesIn) {
  if (isHistoricalScorecardYear(year) && modesIn !== undefined && modesIn !== null) {
    const modes = sanitizeHistoricalModes(modesIn)
    const counts = {}, km = {}
    for (const row of HISTORICAL_EVENT_RULES) {
      if (row.attendance) counts[row.key] = Math.min(Math.max(0, Math.floor(Number(countsIn?.[row.key]) || 0)), 1000)
      else counts[row.key] = modes[row.key] ? 1 : 0
      if (row.perKms) km[row.key] = Math.min(Math.max(0, Number(kmIn?.[row.key]) || 0), 1000000)
    }
    return { historical: true, counts, km, modes }
  }
  const counts = {}, km = {}
  for (const r of rules.milestones) counts[r.key] = Math.min(Math.max(0, Math.floor(Number(countsIn?.[r.key]) || 0)), 1000)
  for (const d of rules.distance) km[d.key] = Math.min(Math.max(0, Number(kmIn?.[d.key]) || 0), 1000000)
  return { historical: false, counts, km, modes: undefined }
}
async function applyScorecard(db, member, year, countsIn, kmIn, actorId, rulesIn, modesIn, exemptEventsIn) {
  const rules = rulesIn || await getScorecardRules(db)
  const input = normalizeScorecardInput(rules, year, countsIn, kmIn, modesIn)
  const exempt = (await exemptionYearSet(db, member.id)).has(year)
  const old = await db.collection('rp_scorecards').findOne({ memberId: member.id, year })
  const exemptEvents = sanitizeExemptEvents(rules, year, exemptEventsIn === undefined ? old?.exemptEvents : exemptEventsIn)
  const calc = calcScorecard(rules, input.counts, input.km, year, exempt, input.historical ? input.modes : undefined, exemptEvents)
  const delta = round5(calc.total - (old ? old.total : 0))
  let after = typeof member.rankPoints === 'number' ? member.rankPoints : 0
  let rank = member.rank || ''
  if (delta !== 0) {
    const ch = await changeMemberPoints(db, member, delta, `${year} scorecard`, 'scorecard', { appliedBy: actorId, scorecardYear: year })
    after = ch.after
    rank = (await db.collection('members').findOne({ id: member.id })).rank || ''
  }
  const update = {
    $set: {
      memberId: member.id, memberName: member.name, year, counts: input.counts, km: input.km,
      partsA: calc.partsA, partsB: calc.partsB, totalA: calc.totalA, totalB: calc.totalB, total: calc.total,
      exempted: exempt, exemptEvents, updatedAt: new Date(), updatedBy: actorId,
    },
    $setOnInsert: { id: uuidv4(), createdAt: new Date() },
  }
  if (input.historical) update.$set.modes = input.modes
  else update.$unset = { modes: '' }
  await db.collection('rp_scorecards').updateOne({ memberId: member.id, year }, update, { upsert: true })
  return { message: `${member.name}: ${year} points ${calc.total}. Total ${after} RP, rank ${rank}`, total: calc.total, rankPoints: after, rank, delta }
}
// Who may review member scorecard submissions: admins, plus the President and Secretary when enabled
async function scorecardReviewer(db, request) {
  const u = await authenticateRequest(request)
  if (!u) return null
  if (['super_admin', 'admin'].includes(u.role)) return { role: 'admin', id: u.id, name: u.name || 'Admin', memberId: null }
  if (u.role === 'member') {
    const doc = await db.collection('scorecard_rules').findOne({ id: 'main' })
    if (doc && doc.reviewersEnabled === false) return null
    const me = await db.collection('members').findOne({ accountId: u.id })
    if (me && ['president', 'secretary'].includes(String(me.position || '').toLowerCase())) return { role: 'officer', id: me.id, name: me.name, memberId: me.id }
  }
  return null
}
function scorecardMemberView(db, m) {
  return { id: m.id, name: m.name, roadName: m.roadName || '', position: m.position || '', rank: m.rank || '', rankPoints: typeof m.rankPoints === 'number' ? m.rankPoints : 0 }
}

// ==================== EXCEL EXPORT OF RP SHEETS ====================
const safeSheetName = (n) => String(n).replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31)
const fileSafe = (n) => String(n || 'member').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'member'
const dateCell = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')
const withWidths = (ws, widths) => { ws['!cols'] = widths.map(w => ({ wch: w })); return ws }

// One member: the scorecard layout of the club sheet for every ride year + points history + awards
async function buildMemberWorkbook(db, member) {
  const rules = await getScorecardRules(db)
  const exYears = await exemptionYearSet(db, member.id)
  const cards = await db.collection('rp_scorecards').find({ memberId: member.id }).sort({ year: 1 }).toArray()
  const hist = await db.collection('rank_points_history').find({ memberId: member.id }).sort({ appliedAt: 1 }).toArray()
  const awards = await db.collection('rp_awards').find({ memberId: member.id }).sort({ date: 1 }).toArray()
  const wb = XLSX.utils.book_new()

  const rows = [
    ['ILTMC RANK POINTS SHEET'],
    ['Name', member.name], ['Road name', member.roadName || ''], ['Position', member.position || ''],
    ['Current rank', member.rank || ''], ['Current Total Accumulated RP', typeof member.rankPoints === 'number' ? member.rankPoints : 0],
    ['Exported on', dateCell(new Date())], [],
  ]
  let running = 0
  for (const c of cards) {
    const calc = calcScorecard(rules, c.counts || {}, c.km || {}, c.year, exYears.has(c.year), c.modes, c.exemptEvents)
    rows.push([`RIDE YEAR: 1 Jan ${c.year} - 31 Dec ${c.year}`])
    if (isHistoricalScorecardYear(c.year) && c.modes) {
      rows.push(['EVENTS', 'BY RIDING(Y/N)', 'KMS', 'JUST ATTENDING(Y/N)', 'KMS', "RP's"])
      for (const row of HISTORICAL_EVENT_RULES) {
        const mode = c.modes[row.key] === 'riding' || c.modes[row.key] === 'attending' ? c.modes[row.key] : ''
        const k = row.perKms ? (c.km?.[row.key] || 0) : ''
        rows.push([
          row.name, mode === 'riding' ? 'Y' : 'N',
          row.perKms ? (mode === 'riding' ? k : 0) : '',
          mode === 'attending' ? 'Y' : 'N',
          row.perKms ? (mode === 'attending' ? k : 0) : '',
          calc.partsA[row.key] ?? calc.partsB[row.key] ?? 0,
        ])
      }
      running = round5(running + calc.total)
      rows.push(['Total ride point', '', '', '', '', calc.total])
      rows.push(['Total Accumulated RP', '', '', '', '', running])
    } else {
      rows.push(['MILESTONES', 'X TIMES', 'RP(a)'])
      for (const r of rules.milestones) rows.push([r.name, c.counts?.[r.key] || 0, calc.partsA[r.key]])
      rows.push(['DISTANCE CONQUERED', 'TOTAL KM', 'RP(b)'])
      for (const d of rules.distance) rows.push([d.name, c.km?.[d.key] || 0, calc.partsB[d.key]])
      running = round5(running + calc.total)
      rows.push(['Total ride point', '', calc.total])
      rows.push(['Total Accumulated RP', '', running])
    }
    rows.push([])
  }
  if (!cards.length) rows.push(['No yearly scorecards entered yet. See the History sheet for the points record.'])
  XLSX.utils.book_append_sheet(wb, withWidths(XLSX.utils.aoa_to_sheet(rows), [38, 14, 14]), 'RP Sheet')

  const h = [['Date', 'Description', 'Source', 'Previous RP', 'New RP', 'Change', 'Previous rank', 'Rank']]
  for (const x of hist) h.push([dateCell(x.appliedAt), String(x.rideYear ?? ''), x.source || '', x.previousPoints ?? '', x.points ?? '', round2((x.points || 0) - (x.previousPoints || 0)), x.previousRank || '', x.rank || ''])
  XLSX.utils.book_append_sheet(wb, withWidths(XLSX.utils.aoa_to_sheet(h), [12, 46, 18, 12, 10, 10, 14, 14]), 'History')

  const a = [['Date', 'Type', 'Event / note', 'Points', 'Source']]
  for (const x of awards) a.push([x.date || '', x.categoryName || '', x.eventTitle || '', x.pointsApplied ?? 0, x.source || ''])
  XLSX.utils.book_append_sheet(wb, withWidths(XLSX.utils.aoa_to_sheet(a), [12, 40, 36, 10, 16]), 'Awards')
  return wb
}

// Everyone: a master list (same columns the Excel import reads) + one sheet per scorecard year + full history
async function buildBulkWorkbook(db, members) {
  const rules = await getScorecardRules(db)
  const ids = members.map(m => m.id)
  const byId = Object.fromEntries(members.map(m => [m.id, m]))
  const exMap = await exemptionYearMap(db, ids)
  const cards = await db.collection('rp_scorecards').find({ memberId: { $in: ids } }).sort({ year: 1 }).toArray()
  const hist = await db.collection('rank_points_history').find({ memberId: { $in: ids } }).sort({ appliedAt: 1 }).limit(20000).toArray()
  const wb = XLSX.utils.book_new()

  const master = [['Name', 'Total Accumulated RP', 'Rank', 'Road Name', 'Position', 'Chapter', 'Type', 'Status', 'Year']]
  const year = clubYear()
  for (const m of [...members].sort((x, y) => String(x.name).localeCompare(String(y.name)))) {
    master.push([m.name, typeof m.rankPoints === 'number' ? m.rankPoints : 0, m.rank || '', m.roadName || '', m.position || '', m.chapter || '', m.memberType === 'member' ? 'Member' : 'Prospect', m.status || '', year])
  }
  XLSX.utils.book_append_sheet(wb, withWidths(XLSX.utils.aoa_to_sheet(master), [30, 22, 14, 20, 20, 16, 11, 11, 8]), 'Master List')

  const years = [...new Set(cards.map(c => c.year))].sort()
  const appendLegacy = (y, list, sheetName) => {
    const head = ['Name', ...rules.milestones.map(r => `${r.name} (x)`), ...rules.distance.map(d => `${d.name} km`), 'RP(a)', 'RP(b)', 'Total ride point']
    const rows = [head]
    for (const c of list) {
      const calc = calcScorecard(rules, c.counts || {}, c.km || {}, c.year, (exMap.get(c.memberId) || new Set()).has(c.year), c.modes, c.exemptEvents)
      rows.push([byId[c.memberId]?.name || c.memberName || '', ...rules.milestones.map(r => c.counts?.[r.key] || 0), ...rules.distance.map(d => c.km?.[d.key] || 0), calc.totalA, calc.totalB, calc.total])
    }
    XLSX.utils.book_append_sheet(wb, withWidths(XLSX.utils.aoa_to_sheet(rows), [28, ...head.slice(1).map(() => 16)]), safeSheetName(sheetName))
  }
  for (const y of years) {
    const yearCards = cards.filter(x => x.year === y)
    const splitCards = isHistoricalScorecardYear(y) ? yearCards.filter(x => x.modes) : []
    const legacyCards = splitCards.length ? yearCards.filter(x => !x.modes) : yearCards
    if (splitCards.length) {
      const rows = [['Name', 'EVENTS', 'BY RIDING(Y/N)', 'KMS', 'JUST ATTENDING(Y/N)', 'KMS', "RP's"]]
      for (const c of splitCards) {
        const name = byId[c.memberId]?.name || c.memberName || ''
        const calc = calcScorecard(rules, c.counts || {}, c.km || {}, c.year, (exMap.get(c.memberId) || new Set()).has(c.year), c.modes, c.exemptEvents)
        let first = true
        for (const row of HISTORICAL_EVENT_RULES) {
          const mode = c.modes[row.key] === 'riding' || c.modes[row.key] === 'attending' ? c.modes[row.key] : ''
          const k = row.perKms ? (c.km?.[row.key] || 0) : ''
          rows.push([
            first ? name : '', row.name, mode === 'riding' ? 'Y' : 'N',
            row.perKms ? (mode === 'riding' ? k : 0) : '',
            mode === 'attending' ? 'Y' : 'N',
            row.perKms ? (mode === 'attending' ? k : 0) : '',
            calc.partsA[row.key] ?? calc.partsB[row.key] ?? 0,
          ])
          first = false
        }
        rows.push(['', 'Total ride point', '', '', '', '', calc.total])
      }
      XLSX.utils.book_append_sheet(wb, withWidths(XLSX.utils.aoa_to_sheet(rows), [28, ...rows[0].slice(1).map(() => 16)]), safeSheetName(`Scorecard ${y}`))
    }
    if (legacyCards.length) appendLegacy(y, legacyCards, splitCards.length ? `Scorecard ${y} legacy` : `Scorecard ${y}`)
  }

  const h = [['Member', 'Date', 'Description', 'Source', 'Previous RP', 'New RP', 'Change', 'Rank']]
  for (const x of hist) h.push([byId[x.memberId]?.name || x.memberName || '', dateCell(x.appliedAt), String(x.rideYear ?? ''), x.source || '', x.previousPoints ?? '', x.points ?? '', round2((x.points || 0) - (x.previousPoints || 0)), x.rank || ''])
  XLSX.utils.book_append_sheet(wb, withWidths(XLSX.utils.aoa_to_sheet(h), [26, 12, 44, 18, 12, 10, 10, 14]), 'History')
  return wb
}
const xlsxResponse = (wb, filename) => {
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
  return new NextResponse(buf, { status: 200, headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store'
  } })
}

// After voting is closed: give every decided winner their executive role on their member
// profile (shown publicly in the members tab) and store the year's archive record.
async function syncElectionOutcome(db, election, now = new Date()) {
  if (!election || election.status !== 'closed') return null
  const votes = await db.collection('election_votes').find({ electionId: election.id }).toArray()
  const ids = new Set()
  for (const v of votes) { ids.add(v.voterId); ids.add(v.candidateId) }
  const memberDocs = ids.size
    ? await db.collection('members').find({ id: { $in: [...ids] } }).project({ _id: 0, id: 1, name: 1 }).toArray()
    : []
  const byId = new Map(memberDocs.map((m) => [m.id, m]))
  const results = tallyElection(election, votes, byId)
  const archive = buildElectionArchive(election, results, now)
  for (const w of archive.winners) {
    await db.collection('members').updateOne({ id: w.memberId }, { $set: { position: w.label, updatedAt: now } })
  }
  await db.collection('election_history').updateOne({ year: archive.year }, { $set: archive }, { upsert: true })
  return archive
}

async function scorecardMembers(db) {
  const list = await db.collection('members').find({ $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }] }).toArray()
  return list.filter(m => m.status !== 'rejected')
}

// ==================== CLUB SUBSCRIPTION (monthly dues) ====================
// CS RP ladder: on time +1/year; pending 3m -0.25, 6m -0.50, 9m -5, 12m -15 (current year RP cancelled), 18m straight 0 RP
const SUB_TIERS = [
  { min: 18, key: '18m', label: '18 months or more', points: 0, zero: true },
  { min: 12, key: '12m', label: '12 months or more', points: -15, cancelYear: true },
  { min: 9, key: '9m', label: '9 months or more', points: -5 },
  { min: 6, key: '6m', label: '6 months or more', points: -0.5 },
  { min: 3, key: '3m', label: '3 months or more', points: -0.25 },
]
const pad2 = (n) => String(n).padStart(2, '0')
const isMonthStr = (x) => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x)
const monthOf = (d) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 7)
// Exemption rules from the club's exemption table. Fixed-length types compute their
// window from an anchor month (marriage/delivery/exam); open-ended types take from/to.
const EXEMPTION_TYPES = {
  marriage: { label: 'Marriage', duration: '6 months', monthsBefore: 3, monthsAfter: 3, anchorLabel: 'Month of marriage', startText: '3m from month of marriage', endText: '3m post month of marriage' },
  death_family: { label: 'Death / Hospitalization in Family', duration: 'Till specified', openEnded: true, anchorLabel: 'Start month', startText: 'Chosen start month', endText: 'Chosen end month' },
  parenthood: { label: 'Parenthood', duration: '9 months', monthsBefore: 3, monthsAfter: 6, anchorLabel: 'Month of delivery', startText: '3m prior to month of delivery', endText: '6m post delivery' },
  accident: { label: 'Accidents / Hospitalization', duration: 'Until recovery', openEnded: true, anchorLabel: 'Start month', startText: 'Start month', endText: 'Until recovery' },
  armed_services: { label: 'Armed Services', duration: 'Till specified', openEnded: true, anchorLabel: 'Start month', startText: 'Start month', endText: 'Till specified' },
  exams: { label: 'Exams', duration: '3 months', monthsBefore: 2, monthsAfter: 0, anchorLabel: 'Month of exam', startText: '3m from month of exam', endText: 'Month of exam' },
  new_joinee: { label: 'New Joinee', duration: 'Till 31 December of joining year', dateOnly: true, dateLabel: 'Date of joining', startText: 'Date of joining', endText: '31 December of joining year' },
}
function exemptionTypeInfo(type) { return EXEMPTION_TYPES[type] || null }
function exemptionRange(type, anchorMonth) {
  const t = exemptionTypeInfo(type)
  if (!t || t.openEnded || t.dateOnly || !isMonthStr(anchorMonth)) return null
  return { fromMonth: addMonthStr(anchorMonth, -t.monthsBefore), toMonth: addMonthStr(anchorMonth, t.monthsAfter) }
}
// A new joinee is exempt from negative RP marks from their joining month through 31 December of that year.
function newJoineeRange(joiningDate) {
  if (typeof joiningDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) return null
  const d = new Date(`${joiningDate}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== joiningDate) return null
  const year = joiningDate.slice(0, 4)
  return { fromMonth: joiningDate.slice(0, 7), toMonth: `${year}-12`, joinYear: Number(year) }
}
function validateJoiningDate(joiningDate) {
  const range = newJoineeRange(joiningDate)
  if (!range) return { error: 'Choose a valid date of joining' }
  if (range.joinYear < 2013) return { error: 'Date of joining must be from 2013 onwards' }
  if (joiningDate > todayStr()) return { error: 'Date of joining cannot be in the future' }
  return { range }
}
const EXEMPTION_APPROVER_ROLES = ['admin', 'president', 'vice_president', 'secretary']
function normalizePosition(value) { return String(value || '').toLowerCase().replace(/[^a-z]/g, '') }
function exemptionApproverRole(user, member) {
  if (!user) return null
  if (['super_admin', 'admin'].includes(user.role)) return 'admin'
  if (user.role !== 'member' || !member) return null
  const pos = normalizePosition(member.position)
  if (pos === 'president') return 'president'
  if (pos === 'vicepresident') return 'vice_president'
  if (pos === 'secretary') return 'secretary'
  return null
}
function exemptionActor(user, member) {
  const role = exemptionApproverRole(user, member)
  if (!role) return null
  const isAdmin = role === 'admin'
  return {
    role,
    id: isAdmin ? user.id : member.id,
    accountId: user.id,
    name: isAdmin ? (user.name || 'Admin') : member.name,
  }
}
function exemptionTypeList() {
  return Object.entries(EXEMPTION_TYPES).map(([key, t]) => ({
    key, label: t.label, duration: t.duration, openEnded: !!t.openEnded,
    dateOnly: !!t.dateOnly, dateLabel: t.dateLabel || null,
    anchorLabel: t.anchorLabel || null,
    fromLabel: t.openEnded ? 'Start month' : null,
    toLabel: t.openEnded ? 'End month' : null,
    startText: t.startText || '',
    endText: t.endText || '',
    monthsBefore: t.openEnded ? null : t.monthsBefore,
    monthsAfter: t.openEnded ? null : t.monthsAfter,
    condition: 'Club subscription must be paid on time (no CS exemption)',
  }))
}
function publicExemption(e) {
  if (!e) return e
  const { _id, ...rest } = e
  return rest
}
async function exemptionEligibilityFor(db, member) {
  const [settings, { pays, exs }] = await Promise.all([
    getSubSettings(db),
    loadSubData(db, [member.id]),
  ])
  const st = subStatus(member, settings, pays[member.id] || [], exs[member.id] || [])
  const pts = round2(Number(member.rankPoints) || 0)
  return { ok: true, points: pts, pendingCount: st.pendingCount }
}
// Ride years covered by a member's approved exemptions: any negative RP mark in those
// years is cancelled (scorecard category penalties and year-end penalty awards).
async function exemptionYearMap(db, memberIds) {
  const map = new Map()
  const ids = (memberIds || []).filter(Boolean)
  if (!ids.length) return map
  const exs = await db.collection('subscription_exemptions').find({ memberId: { $in: ids }, status: 'approved' }).toArray()
  const thisYear = clubYear()
  for (const e of exs) {
    const a = Number(String(e.fromMonth || '').slice(0, 4))
    if (!Number.isFinite(a) || !a) continue
    const bRaw = Number(String(e.toMonth || '').slice(0, 4))
    const b = Number.isFinite(bRaw) && bRaw >= a ? Math.min(bRaw, a + 50) : Math.max(a, thisYear)
    const set = map.get(e.memberId) || new Set()
    for (let y = a; y <= b; y++) set.add(y)
    map.set(e.memberId, set)
  }
  return map
}
async function exemptionYearSet(db, memberId) {
  return (await exemptionYearMap(db, [memberId])).get(memberId) || new Set()
}
async function applyExemptionNegatives(db, memberId, adminId) {
  const years = await exemptionYearSet(db, memberId)
  if (!years.size) return
  const awards = await db.collection('rp_awards').find({ memberId }).toArray()
  for (const a of awards) {
    if (!years.has(Number(a.rideYear)) || !a.pointsApplied) continue
    const fresh = await db.collection('members').findOne({ id: memberId })
    if (!fresh) continue
    const what = a.kind === 'penalty' ? 'penalty cancelled' : 'award cancelled'
    await changeMemberPoints(db, fresh, -a.pointsApplied, `Exemption: ${what} ${a.categoryName || ''} (${a.rideYear})`.replace(/\s+/g, ' ').trim(), 'exemption', { awardId: a.id, appliedBy: adminId })
    await db.collection('rp_awards').updateOne({ id: a.id }, { $set: { pointsApplied: 0, pointsWanted: 0, exempted: true, exemptedAt: new Date(), exemptedBy: adminId } })
  }
  const rules = await getScorecardRules(db)
  const cards = await db.collection('rp_scorecards').find({ memberId }).toArray()
  for (const c of cards) {
    const fresh = await db.collection('members').findOne({ id: memberId })
    if (!fresh) continue
    await applyScorecard(db, fresh, c.year, c.counts || {}, c.km || {}, adminId, rules, c.modes)
  }
}
async function syncExemptionAward(db, member, exemption, adminId) {
  const thisYear = clubYear()
  const startYear = Number(String(exemption.fromMonth || '').slice(0, 4))
  if (!Number.isFinite(startYear)) return
  const endYear = exemption.toMonth && Number(String(exemption.toMonth).slice(0, 4)) < thisYear
    ? Number(String(exemption.toMonth).slice(0, 4)) : thisYear
  for (let y = startYear; y <= endYear && y < startYear + 5; y++) await syncOnTimeAward(db, member, y, adminId)
}
function addMonthStr(m, n) {
  const [y, mo] = m.split('-').map(Number)
  const t = y * 12 + (mo - 1) + n
  return `${Math.floor(t / 12)}-${pad2((t % 12) + 1)}`
}
function monthRange(a, b) {
  const out = []
  let c = a, guard = 0
  while (c <= b && guard++ < 600) { out.push(c); c = addMonthStr(c, 1) }
  return out
}
async function getSubSettings(db) {
  let st = await db.collection('subscription_settings').findOne({ id: 'main' })
  if (!st) {
    st = { id: 'main', trackFrom: todayStr().slice(0, 7), dueDay: 10, monthlyAmount: 0, treasurerEnabled: true }
    await db.collection('subscription_settings').insertOne({ ...st })
  }
  const { _id, ...rest } = st
  return rest
}
function subStatus(member, settings, payments, exemptions, today = todayStr()) {
  const dueDay = Math.min(28, Math.max(1, Number(settings.dueDay) || 10))
  const joinMonth = member.createdAt ? monthOf(member.createdAt) : '0000-01'
  const startMonth = settings.trackFrom > joinMonth ? settings.trackFrom : joinMonth
  const curMonth = today.slice(0, 7)
  const paid = {}
  payments.forEach(p => { paid[p.month] = p })
  // Club subscription has no exemption: every tracked month must be paid, including months covered by an RP exemption.
  const exempt = () => false
  const overdue = []
  for (const m of monthRange(startMonth, curMonth)) {
    if (paid[m] || exempt(m)) continue
    if (today > `${m}-${pad2(dueDay)}`) overdue.push(m)
  }
  const tier = SUB_TIERS.find(t => overdue.length >= t.min) || null
  return { startMonth, joinMonth, dueDay, paid, exempt, overdue, pendingCount: overdue.length, tier }
}
function subYearGrid(st, year, today = todayStr()) {
  return monthRange(`${year}-01`, `${year}-12`).map(m => {
    const p = st.paid[m]
    let status
    if (p) status = p.onTime ? 'paid' : 'late'
    else if (st.exempt(m)) status = 'exempt'
    else if (m < st.startMonth) status = 'untracked'
    else if (today > `${m}-${pad2(st.dueDay)}`) status = 'overdue'
    else status = 'upcoming'
    return { month: m, status, paidOn: p?.paidOn || null, amount: p?.amount || 0, paymentId: p?.id || null }
  })
}
function subOnTimeEligible(st, year) {
  const first = st.joinMonth > `${year}-01` ? st.joinMonth : `${year}-01`
  if (first > `${year}-12`) return false
  const req = monthRange(first, `${year}-12`).filter(m => !st.exempt(m))
  if (!req.length) return false
  return req.every(m => st.paid[m] && st.paid[m].onTime)
}
async function loadSubData(db, memberIds) {
  const [pays, exs] = await Promise.all([
    db.collection('subscription_payments').find({ memberId: { $in: memberIds } }).toArray(),
    db.collection('subscription_exemptions').find({ memberId: { $in: memberIds } }).toArray(),
  ])
  const by = (arr) => arr.reduce((acc, x) => { (acc[x.memberId] = acc[x.memberId] || []).push(x); return acc }, {})
  return { pays: by(pays), exs: by(exs) }
}
// Give the "Club Subscription On Time" point when every due month of the year was paid on time; take it back if that stops being true
async function syncOnTimeAward(db, member, year, adminId) {
  const settings = await getSubSettings(db)
  const [pay, ex] = await Promise.all([
    db.collection('subscription_payments').find({ memberId: member.id }).toArray(),
    db.collection('subscription_exemptions').find({ memberId: member.id }).toArray(),
  ])
  const st = subStatus(member, settings, pay, ex)
  const eligible = subOnTimeEligible(st, year)
  const existing = await db.collection('rp_awards').findOne({ memberId: member.id, categoryKey: 'club_subscription', rideYear: year, kind: 'award' })
  if (eligible && !existing) {
    const fresh = await db.collection('members').findOne({ id: member.id })
    if (fresh?.rpFrozenYear === year) return 'frozen'
    const cat = await db.collection('rp_categories').findOne({ key: 'club_subscription' })
    if (!cat) return null
    const today = todayStr()
    const date = today.startsWith(String(year)) ? today : `${year}-12-31`
    const r = await awardRoadPoints(db, { member: fresh || member, category: cat, date, eventTitle: `Subscription paid on time ${year}`, source: 'subscription', adminId })
    return r.pointsApplied > 0 ? 'awarded' : 'none'
  }
  if (!eligible && existing && existing.source === 'subscription') {
    await revokeRoadAward(db, existing, adminId)
    return 'revoked'
  }
  return null
}
async function subTrackedMembers(db) {
  const list = await db.collection('members').find({ $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }] }).toArray()
  return list.filter(m => !m.status || m.status === 'active')
}
// Members who need a penalty or demotion for the current riding year
async function subPenaltyRows(db, settings) {
  const year = clubYear()
  const members = await subTrackedMembers(db)
  const ids = members.map(m => m.id)
  const { pays, exs } = await loadSubData(db, ids)
  const pens = await db.collection('subscription_penalties').find({ memberId: { $in: ids }, year }).toArray()
  const rows = []
  for (const m of members) {
    const st = subStatus(m, settings, pays[m.id] || [], exs[m.id] || [])
    if (!st.tier) continue
    const mine = pens.filter(x => x.memberId === m.id)
    const applied = round2(mine.filter(x => x.kind === 'tier').reduce((t, x) => t + (x.points || 0), 0))
    const target = st.tier.points
    const delta = round2(Math.min(0, target - applied))
    const demoted = mine.some(x => x.kind === 'demotion')
    const needsDemote = !!st.tier.demote && !demoted
    const zeroed = mine.some(x => x.kind === 'zero')
    const needsCancel = !!st.tier.cancelYear && !zeroed && !mine.some(x => x.kind === 'cancel')
    const needsZero = !!st.tier.zero && !zeroed
    const zeroDelta = needsZero ? round2(-Math.max(0, Number(m.rankPoints) || 0)) : 0
    if (delta === 0 && !needsDemote && !needsCancel && !needsZero) continue
    rows.push({
      memberId: m.id, name: m.name, roadName: m.roadName || '', rank: m.rank || '', points: m.rankPoints || 0,
      pendingCount: st.pendingCount, overdue: st.overdue, tier: st.tier.key, tierLabel: st.tier.label,
      delta, zeroDelta, demote: needsDemote, cancelYear: needsCancel, zero: needsZero, frozen: m.rpFrozenYear === year
    })
  }
  rows.sort((a, b) => b.pendingCount - a.pendingCount)
  return { year, rows }
}

// Generate math captcha
async function generateCaptcha(db) {
  const operations = ['+', '-', '*']
  const op = operations[randomInt(operations.length)]
  let num1, num2, answer
  
  switch (op) {
    case '+':
      num1 = randomInt(1, 21)
      num2 = randomInt(1, 21)
      answer = num1 + num2
      break
    case '-':
      num1 = randomInt(10, 30)
      num2 = randomInt(1, 11)
      answer = num1 - num2
      break
    case '*':
      num1 = randomInt(1, 11)
      num2 = randomInt(1, 11)
      answer = num1 * num2
      break
  }
  
  const captchaId = uuidv4()
  const question = `${num1} ${op} ${num2} = ?`
  
  // Store with 5-minute expiration
  await db.collection('captchas').insertOne({ id: captchaId, answer, expiresAt: new Date(Date.now() + CAPTCHA_TTL_MS) })
  
  // Clean up old captchas
  await db.collection('captchas').deleteMany({ expiresAt: { $lt: new Date() } })
  
  return { captchaId, question }
}

// Verify captcha
async function verifyCaptcha(db, captchaId, userAnswer) {
  if (!captchaId) return false
  const stored = await db.collection('captchas').findOne({ id: captchaId })
  if (!stored) return false
  await db.collection('captchas').deleteOne({ id: captchaId }) // One-time use
  if (new Date(stored.expiresAt).getTime() < Date.now()) return false
  return parseInt(userAnswer, 10) === stored.answer
}

// One shared connection promise: several requests arriving together (e.g. a page loading 4 APIs right after a restart)
// must all wait for the same connection instead of getting an undefined database.
let dbPromise = null
async function connectToMongo() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const c = new MongoClient(process.env.MONGO_URL)
      await c.connect()
      client = c
      db = c.db(process.env.DB_NAME || 'iltmc')
      return db
    })().catch((e) => { dbPromise = null; throw e })
  }
  return dbPromise
}

// Auth helpers
function generateToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' })
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET)
  } catch (error) {
    return null
  }
}

async function authenticateRequest(request) {
  const authHeader = request.headers.get('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null
  const token = authHeader.substring(7)
  return verifyToken(token)
}

// Helper function to handle CORS
function handleCORS(response) {
  response.headers.set('Access-Control-Allow-Origin', process.env.CORS_ORIGINS || '*')
  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH')
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  response.headers.set('Access-Control-Allow-Credentials', 'true')
  // Never let browsers, Safari/iOS or proxies serve stale API data (was causing members to see old data)
  response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
  response.headers.set('Pragma', 'no-cache')
  response.headers.set('Expires', '0')
  response.headers.set('Vary', 'Origin, Authorization')
  return response
}

// OPTIONS handler for CORS
export async function OPTIONS() {
  return handleCORS(new NextResponse(null, { status: 200 }))
}

// Initialize default data once per server process (the seeding/migration checks are
// idempotent but cost ~15 sequential DB round-trips, which used to run on every API call)
let initDefaultsPromise = null
async function initializeDefaults(db) {
  if (!initDefaultsPromise) {
    initDefaultsPromise = runInitializeDefaults(db).catch((e) => { initDefaultsPromise = null; throw e })
  }
  return initDefaultsPromise
}
async function runInitializeDefaults(db) {
  // Check if admin exists
  const adminExists = await db.collection('users').findOne({ email: 'admin@iltmc.com' })
  if (!adminExists) {
    const hashedPassword = await bcrypt.hash('admin123', 12)
    await db.collection('users').insertOne({
      id: uuidv4(),
      email: 'admin@iltmc.com',
      password: hashedPassword,
      name: 'Super Admin',
      role: 'super_admin',
      createdAt: new Date()
    })
  }

  // Initialize default ranks (achievement levels) - ILTMC Custom Ranks
  const ranksExist = await db.collection('ranks').countDocuments()
  const hasNewRanks = await db.collection('ranks').findOne({ name: 'Gunner' })
  if (ranksExist === 0 || !hasNewRanks) {
    // Drop old ranks and insert new ones
    await db.collection('ranks').deleteMany({})
    const defaultRanks = [
      { id: uuidv4(), name: 'Gunner', level: 1, badge: '🔫', description: 'Highest achievement rank', color: '#fbbf24' },
      { id: uuidv4(), name: 'Shotgun', level: 2, badge: '💥', description: 'Elite rider status', color: '#f59e0b' },
      { id: uuidv4(), name: 'Boulder', level: 3, badge: '🪨', description: 'Veteran rider', color: '#8b5cf6' },
      { id: uuidv4(), name: 'Iron Clad', level: 4, badge: '🛡️', description: 'Experienced rider', color: '#3b82f6' },
      { id: uuidv4(), name: 'Iron', level: 5, badge: '⚔️', description: 'Proven rider', color: '#10b981' },
      { id: uuidv4(), name: 'Rock', level: 6, badge: '🗿', description: 'Established rider', color: '#6b7280' },
      { id: uuidv4(), name: 'Rubble', level: 7, badge: '🔰', description: 'New member rank', color: '#9ca3af' },
    ]
    await db.collection('ranks').insertMany(defaultRanks)
  }

  await ensureRpCategories(db)

  // One-time: ILT Charity / Club Rides earns points from the 5th ride in the ride year (up to 10 rides)
  if (!(await db.collection('migrations').findOne({ key: 'charity_ride_min_five' }))) {
    const category = await db.collection('rp_categories').findOne({ key: 'ilt_charity' })
    if (category && Number(category.minRequired) !== 5) {
      await db.collection('rp_categories').updateOne({ key: 'ilt_charity' }, { $set: { minRequired: 5 } })
      const updated = await db.collection('rp_categories').findOne({ key: 'ilt_charity' })
      const groups = await db.collection('rp_awards').aggregate([
        { $match: { categoryKey: 'ilt_charity', kind: 'award' } },
        { $group: { _id: { memberId: '$memberId', rideYear: '$rideYear' } } }
      ]).toArray()
      for (const g of groups) {
        await reconcileCategoryAwards(db, { memberId: g._id.memberId, category: updated, rideYear: g._id.rideYear, adminId: 'system', source: 'category-rule-change' })
      }
    }
    await db.collection('migrations').insertOne({ key: 'charity_ride_min_five', at: new Date() })
  }

  // One-time: Club Meeting Attendance is 0.5 RP per meeting as in the Road Points table (was 0.05)
  if (!(await db.collection('migrations').findOne({ key: 'club_meeting_half_point' }))) {
    const category = await db.collection('rp_categories').findOne({ key: 'club_meeting' })
    if (category && Number(category.points) === 0.05) {
      await db.collection('rp_categories').updateOne({ key: 'club_meeting' }, { $set: { points: 0.5 } })
      const updated = await db.collection('rp_categories').findOne({ key: 'club_meeting' })
      const groups = await db.collection('rp_awards').aggregate([
        { $match: { categoryKey: 'club_meeting', kind: 'award' } },
        { $group: { _id: { memberId: '$memberId', rideYear: '$rideYear' } } }
      ]).toArray()
      for (const g of groups) {
        await reconcileCategoryAwards(db, { memberId: g._id.memberId, category: updated, rideYear: g._id.rideYear, adminId: 'system', source: 'category-rule-change' })
      }
    }
    await db.collection('migrations').insertOne({ key: 'club_meeting_half_point', at: new Date() })
  }

  // One-time: attendance categories with a minimum only earn points after the minimum is reached
  if (!(await db.collection('migrations').findOne({ key: 'attendance_minimum_threshold' }))) {
    const thresholdCats = await db.collection('rp_categories').find({ minRequired: { $gt: 1 } }).toArray()
    for (const category of thresholdCats) {
      const groups = await db.collection('rp_awards').aggregate([
        { $match: { categoryKey: category.key, kind: 'award' } },
        { $group: { _id: { memberId: '$memberId', rideYear: '$rideYear' } } }
      ]).toArray()
      for (const g of groups) {
        await reconcileCategoryAwards(db, { memberId: g._id.memberId, category, rideYear: g._id.rideYear, adminId: 'system' })
      }
    }
    await db.collection('migrations').insertOne({ key: 'attendance_minimum_threshold', at: new Date() })
  }

  // One-time: charity rides and club meetings earn 0.5 RP per 5 attendances (max 10); under 5 gets the penalty
  if (!(await db.collection('migrations').findOne({ key: 'attendance_block_scoring_v4' }))) {
    for (const key of Object.keys(ATTENDANCE_BLOCK_RULES)) {
      const b = ATTENDANCE_BLOCK_RULES[key]
      await db.collection('rp_categories').updateOne({ key }, { $set: { minRequired: b.minRequired, maxPerYear: b.maxCounted, points: b.pointsPerBlock, penalty: b.penalty } })
    }
    const rules = await getScorecardRules(db)
    await db.collection('scorecard_rules').updateOne({ id: 'main' }, { $set: { milestones: rules.milestones } })
    const groups = await db.collection('rp_awards').aggregate([
      { $match: { kind: 'award', categoryKey: { $in: Object.keys(ATTENDANCE_BLOCK_RULES) } } },
      { $group: { _id: { memberId: '$memberId', categoryKey: '$categoryKey', rideYear: '$rideYear' } } }
    ]).toArray()
    for (const g of groups) {
      const category = await db.collection('rp_categories').findOne({ key: g._id.categoryKey })
      if (category) await reconcileCategoryAwards(db, { memberId: g._id.memberId, category, rideYear: g._id.rideYear, adminId: 'system', source: 'attendance-block' })
    }
    const cards = await db.collection('rp_scorecards').find({}).toArray()
    for (const card of cards) {
      const partsA = { ...(card.partsA || {}) }
      let delta = 0
      for (const key of Object.keys(ATTENDANCE_BLOCK_RULES)) {
        const rule = rules.milestones.find(r => r.key === key)
        if (!rule || card.counts?.[key] === undefined) continue
        const oldPts = round5(Number(partsA[key]) || 0)
        const newPts = card.exempted === true || (card.exemptEvents || []).includes(key) ? 0 : round5(calcScorecard({ milestones: [rule], distance: [] }, card.counts, {}, card.year, false).partsA[key] || 0)
        if (newPts !== oldPts) { partsA[key] = newPts; delta = round5(delta + newPts - oldPts) }
      }
      if (delta === 0) continue
      const newTotal = round5((Number(card.total) || 0) + delta)
      const newTotalA = round5((Number(card.totalA) || 0) + delta)
      await db.collection('rp_scorecards').updateOne({ _id: card._id }, { $set: { partsA, totalA: newTotalA, total: newTotal, updatedAt: new Date() } })
      const m = await db.collection('members').findOne({ id: card.memberId })
      if (m) await changeMemberPoints(db, m, delta, `${card.year} scorecard attendance points updated`, 'scorecard-adjustment', { appliedBy: 'system', scorecardYear: card.year })
    }
    const subs = await db.collection('scorecard_submissions').find({ status: 'approved' }).toArray()
    for (const sub of subs) {
      const card = await db.collection('rp_scorecards').findOne({ memberId: sub.memberId, year: sub.year })
      if (card && round5(Number(sub.total) || 0) !== round5(Number(card.total) || 0)) {
        await db.collection('scorecard_submissions').updateOne({ _id: sub._id }, { $set: { total: round5(Number(card.total) || 0) } })
      }
    }
    await db.collection('migrations').insertOne({ key: 'attendance_block_scoring_v4', at: new Date() })
  }

  // One-time: negative RP penalties do not apply to ride years 2013-2024
  if (!(await db.collection('migrations').findOne({ key: 'scorecard_no_negative_2013_2024' }))) {
    const yearFilter = { $gte: NO_NEGATIVE_RP_FROM_YEAR, $lte: NO_NEGATIVE_RP_TO_YEAR }
    const cards = await db.collection('rp_scorecards').find({ year: yearFilter }).toArray()
    const cardTotals = new Map()
    for (const card of cards) {
      const cleanParts = (parts) => {
        const copy = { ...(parts || {}) }
        let removed = 0
        for (const key of Object.keys(copy)) {
          const val = Number(copy[key]) || 0
          if (val < 0) { removed = round5(removed - val); copy[key] = 0 }
        }
        return { copy, removed }
      }
      const a = cleanParts(card.partsA)
      const b = cleanParts(card.partsB)
      const oldTotal = round5(Number(card.total) || 0)
      const oldTotalA = round5(Number(card.totalA) || 0)
      const oldTotalB = round5(Number(card.totalB) || 0)
      const hasParts = Object.keys(card.partsA || {}).length > 0 || Object.keys(card.partsB || {}).length > 0
      const removed = hasParts ? round5(a.removed + b.removed) : round5(Math.max(0, -oldTotal))
      const newTotal = round5(Math.max(0, oldTotal + removed))
      const newTotalA = round5(Math.max(0, oldTotalA + a.removed))
      const newTotalB = round5(Math.max(0, oldTotalB + b.removed))
      cardTotals.set(`${card.memberId}:${card.year}`, newTotal)
      const changed = a.removed > 0 || b.removed > 0 || newTotal !== oldTotal || newTotalA !== oldTotalA || newTotalB !== oldTotalB
      if (changed) {
        await db.collection('rp_scorecards').updateOne({ _id: card._id }, { $set: { partsA: a.copy, partsB: b.copy, totalA: newTotalA, totalB: newTotalB, total: newTotal, negativeRpRemovedAt: new Date() } })
      }
      const credit = round5(newTotal - oldTotal)
      if (credit > 0) {
        const m = await db.collection('members').findOne({ id: card.memberId })
        if (m) await changeMemberPoints(db, m, credit, `${card.year} scorecard negative RP removed (2013-2024)`, 'scorecard-adjustment', { appliedBy: 'system', scorecardYear: card.year })
      }
    }
    const rules = await getScorecardRules(db)
    const subs = await db.collection('scorecard_submissions').find({ year: yearFilter }).toArray()
    for (const sub of subs) {
      const cardTotal = cardTotals.get(`${sub.memberId}:${sub.year}`)
      const newTotal = sub.status === 'approved' && cardTotal !== undefined
        ? cardTotal
        : calcScorecard(rules, sub.counts || {}, sub.km || {}, sub.year, false, sub.modes, sub.exemptEvents).total
      if (round5(Number(sub.total) || 0) !== newTotal) {
        await db.collection('scorecard_submissions').updateOne({ _id: sub._id }, { $set: { total: newTotal } })
      }
    }
    await db.collection('migrations').insertOne({ key: 'scorecard_no_negative_2013_2024', at: new Date() })
  }

  // Ensure every rank has a points threshold
  for (const [name, minPoints] of Object.entries(DEFAULT_RANK_POINTS)) {
    await db.collection('ranks').updateOne({ name, minPoints: { $exists: false } }, { $set: { minPoints } })
  }
  // One-time: replace my earlier placeholder thresholds with the ones from the club's RP sheet (only if untouched)
  if (!(await db.collection('migrations').findOne({ key: 'rank_thresholds_from_rp_sheet' }))) {
    for (const [name, minPoints] of Object.entries(DEFAULT_RANK_POINTS)) {
      await db.collection('ranks').updateOne({ name, minPoints: OLD_PLACEHOLDER_POINTS[name] }, { $set: { minPoints } })
    }
    await db.collection('migrations').insertOne({ key: 'rank_thresholds_from_rp_sheet', at: new Date() })
    await recomputeAllRanks(db)
  }

  // Initialize default positions (club roles)
  const positionsExist = await db.collection('positions').countDocuments()
  if (positionsExist === 0) {
    const defaultPositions = [
      { id: uuidv4(), name: 'President', level: 1, badge: '🦁', description: 'Club leader', color: '#fbbf24' },
      { id: uuidv4(), name: 'Vice President', level: 2, badge: '👑', description: 'Second in command', color: '#ec4899' },
      { id: uuidv4(), name: 'Secretary', level: 3, badge: '📋', description: 'Club records keeper', color: '#3b82f6' },
      { id: uuidv4(), name: 'Vice Secretary', level: 4, badge: '📝', description: 'Assistant to Secretary', color: '#6366f1' },
      { id: uuidv4(), name: 'Treasurer', level: 5, badge: '💰', description: 'Financial manager', color: '#10b981' },
      { id: uuidv4(), name: 'Road Captain', level: 6, badge: '🛣️', description: 'Leads rides and routes', color: '#f59e0b' },
      { id: uuidv4(), name: 'Member', level: 7, badge: '⚔️', description: 'Club member', color: '#dc2626' },
    ]
    await db.collection('positions').insertMany(defaultPositions)
  }

  // Ensure the Ride Coordinator position exists (can create weekend rides)
  if (!(await db.collection('positions').findOne({ name: 'Ride Coordinator' }))) {
    await db.collection('positions').insertOne({ id: uuidv4(), name: 'Ride Coordinator', level: 6, badge: '🏍️', description: 'Organises weekend rides', color: '#f97316' })
  }

  // Exemption queue queries: member history and reviewer pending/all views
  await db.collection('subscription_exemptions').createIndex({ memberId: 1, status: 1, createdAt: -1 })
  await db.collection('subscription_exemptions').createIndex({ status: 1, createdAt: -1 })

  // One-time: December joiners are no longer auto-exempt; recalculate their joining-year scorecards
  if (!(await db.collection('migrations').findOne({ key: 'remove_december_joiner_exemption' }))) {
    const rules = await getScorecardRules(db)
    const decMembers = (await db.collection('members').find({ createdAt: { $exists: true } }).toArray())
      .filter(m => monthOf(m.createdAt).slice(5, 7) === '12')
    for (const m of decMembers) {
      const joinYear = Number(monthOf(m.createdAt).slice(0, 4))
      if (!joinYear || joinYear < MIN_RIDE_YEAR) continue
      if ((await exemptionYearSet(db, m.id)).has(joinYear)) continue
      for (const c of await db.collection('rp_scorecards').find({ memberId: m.id, year: joinYear }).toArray()) {
        const fresh = await db.collection('members').findOne({ id: m.id })
        if (fresh) await applyScorecard(db, fresh, c.year, c.counts || {}, c.km || {}, 'system', rules, c.modes)
      }
      await db.collection('rp_scorecards').updateMany({ memberId: m.id, year: joinYear }, { $unset: { exempted: '' } })
    }
    await db.collection('migrations').insertOne({ key: 'remove_december_joiner_exemption', at: new Date() })
  }

  // Exempt ride years stay at 0 RP (neither awarded nor cut): re-apply to existing records once.
  if (!(await db.collection('migrations').findOne({ key: 'exempt_year_zero_rp' }))) {
    const exIds = [...new Set((await db.collection('subscription_exemptions').find({ status: 'approved' }).project({ memberId: 1 }).toArray()).map(e => e.memberId).filter(Boolean))]
    for (const id of [...new Set(exIds)]) await applyExemptionNegatives(db, id, 'system')
    await db.collection('migrations').insertOne({ key: 'exempt_year_zero_rp', at: new Date() })
  }

  // Captchas expire automatically (5-minute TTL)
  await db.collection('captchas').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })

  // Performance indexes: almost every endpoint looks up records by the uuid `id`
  // or by memberId/accountId/email. Without these every lookup is a full
  // collection scan, which gets slower as the club's data grows.
  const perfIndexes = [
    ['members', { id: 1 }, { unique: true }],
    ['members', { accountId: 1 }],
    ['members', { email: 1 }],
    ['members', { approvalStatus: 1, status: 1, createdAt: -1 }],
    ['member_accounts', { id: 1 }, { unique: true }],
    ['member_accounts', { email: 1 }],
    ['users', { id: 1 }, { unique: true }],
    ['users', { email: 1 }],
    ['rp_awards', { id: 1 }, { unique: true }],
    ['rp_awards', { memberId: 1, rideYear: 1, categoryKey: 1, kind: 1 }],
    ['rp_awards', { memberId: 1, createdAt: -1 }],
    ['rp_awards', { rideYear: 1, createdAt: -1 }],
    ['rp_scorecards', { memberId: 1, year: 1 }],
    ['rp_scorecards', { year: 1, status: 1 }],
    ['scorecard_submissions', { id: 1 }, { unique: true }],
    ['scorecard_submissions', { status: 1, submittedAt: 1 }],
    ['scorecard_submissions', { memberId: 1, year: 1 }],
    ['rank_points_history', { memberId: 1, appliedAt: -1 }],
    ['km_entries', { id: 1 }, { unique: true }],
    ['km_entries', { memberId: 1, status: 1 }],
    ['km_entries', { status: 1, createdAt: -1 }],
    ['weekend_rides', { id: 1 }, { unique: true }],
    ['weekend_rides', { date: -1 }],
    ['rides', { id: 1 }, { unique: true }],
    ['ride_uploads', { rideId: 1, createdAt: -1 }],
    ['ride_uploads', { memberId: 1, createdAt: -1 }],
    ['ride_attendance', { rideId: 1, memberId: 1 }],
    ['ride_attendance', { memberId: 1, present: 1 }],
    ['attendance_sessions', { id: 1 }, { unique: true }],
    ['attendance_sessions', { date: -1 }],
    ['subscription_payments', { memberId: 1, year: 1 }],
    ['subscription_penalties', { memberId: 1, year: 1 }],
    ['events', { id: 1 }, { unique: true }],
    ['events', { date: -1 }],
    ['applications', { id: 1 }, { unique: true }],
    ['applications', { status: 1, createdAt: -1 }],
    ['document_vault', { docType: 1, sourceId: 1 }],
    ['chat_messages', { createdAt: -1 }],
    ['chat_messages', { senderId: 1, createdAt: -1 }],
    ['chat_messages', { receiverId: 1, createdAt: -1 }],
    ['chat_messages', { senderId: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } }],
    ['members', { lastSeen: 1 }],
    ['elections', { year: 1 }, { unique: true }],
    ['election_votes', { electionId: 1, voterId: 1, position: 1 }, { unique: true }],
    ['election_votes', { electionId: 1, position: 1 }],
  ]
  for (const [coll, keys, opts] of perfIndexes) {
    try {
      await db.collection(coll).createIndex(keys, opts || {})
    } catch (e) {
      // A duplicate value or a bad legacy record must not stop the app from serving
      console.error(`Index warning for ${coll}:`, e.message)
    }
  }

  // Initialize default chapters
  const chaptersExist = await db.collection('chapters').countDocuments()
  if (chaptersExist === 0) {
    const defaultChapters = [
      { id: uuidv4(), name: 'Agartala', city: 'Agartala', state: 'Tripura', isMain: true, createdAt: new Date() },
      { id: uuidv4(), name: 'Dharmanagar', city: 'Dharmanagar', state: 'Tripura', isMain: false, createdAt: new Date() },
      { id: uuidv4(), name: 'Udaipur', city: 'Udaipur', state: 'Tripura', isMain: false, createdAt: new Date() },
    ]
    await db.collection('chapters').insertMany(defaultChapters)
  }
}

// Route handler function
async function handleRoute(request, { params }) {
  const { path = [] } = await params
  const route = `/${path.join('/')}`
  const method = request.method

  try {
    const db = await connectToMongo()
    await initializeDefaults(db)

    // ==================== PUBLIC ROUTES ====================
    
    // Root endpoint
    if ((route === '/' || route === '/root') && method === 'GET') {
      return handleCORS(NextResponse.json({ 
        message: "ILTMC API - Intrepidus Leones Tripura Motorcycle Club",
        version: "1.0.0",
        established: 2013
      }))
    }

    // Get public stats
    if (route === '/stats' && method === 'GET') {
      const totalMembers = await db.collection('members').countDocuments()
      const activeMembers = await db.collection('members').countDocuments({ status: 'active' })
      const totalRides = await db.collection('rides').countDocuments()
      const totalEvents = await db.collection('events').countDocuments()
      const totalDistance = await db.collection('rides').aggregate([
        { $group: { _id: null, total: { $sum: '$distance' } } }
      ]).toArray()
      
      return handleCORS(NextResponse.json({
        totalMembers,
        activeMembers,
        totalRides,
        totalEvents,
        totalDistance: totalDistance[0]?.total || 0,
        yearsActive: clubYear() - 2013
      }))
    }

    // Member profile picture (public, cacheable). Falls back to an initial-letter
    // avatar so lists can always point an <img> at this URL.
    const pictureMatch = route.match(/^\/members\/([^/]+)\/picture$/)
    if (pictureMatch && method === 'GET') {
      const m = await db.collection('members').findOne({ id: pictureMatch[1] })
      const pic = (m && typeof m.profilePicture === 'string' && m.profilePicture.startsWith('data:image/')) ? m.profilePicture : null
      if (!pic) {
        const initial = (((m && m.name) || '?').trim().charAt(0).toUpperCase() || '?').replace(/[<>&"'/\\]/g, '')
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="#27272a"/><text x="48" y="62" font-family="Arial, sans-serif" font-size="40" fill="#a1a1aa" text-anchor="middle">${initial}</text></svg>`
        return new NextResponse(svg, { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800' } })
      }
      const meta = pic.slice(5, pic.indexOf(';'))
      const buf = Buffer.from(pic.slice(pic.indexOf(',') + 1), 'base64')
      return new NextResponse(buf, {
        headers: {
          'Content-Type': meta || 'image/jpeg',
          'Content-Length': String(buf.length),
          'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800'
        }
      })
    }

    // Get public members
    if (route === '/members/public' && method === 'GET') {
      const rawLimit = parseInt(new URL(request.url).searchParams.get('limit') || '', 10)
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 0
      let query = db.collection('members')
        .find({ status: { $in: ['active', 'veteran'] } })
        .project({
          _id: 0, id: 1, name: 1, roadName: 1, rank: 1, position: 1, chapter: 1, bike: 1,
          status: 1, memberType: 1, approvalStatus: 1, rankLevel: 1, rankPoints: 1,
          createdAt: 1, updatedAt: 1
        })
        .sort({ rankLevel: -1, name: 1 })
      if (limit) query = query.limit(limit)
      const members = await query.toArray()
      const cleanedMembers = members.map((m) => ({ ...toPublicMember(m), profilePictureUrl: memberPictureUrl(m) }))
      return handleCORS(NextResponse.json(cleanedMembers))
    }

    // Public "Top Rider" spotlight (leader by rank points, plus the km leader)
    if (route === '/public/leaderboard' && method === 'GET' && new URL(request.url).searchParams.get('type') === 'spotlight') {
      const ranks = await db.collection('ranks').find({}).toArray()
      const byName = Object.fromEntries(ranks.map(r => [r.name, r]))
      const publicRider = async (m) => {
        const agg = await db.collection('km_entries').aggregate([
          { $match: { memberId: m.id, status: 'approved' } }, { $group: { _id: null, t: { $sum: '$km' } } }
        ]).toArray()
        return {
          id: m.id, name: m.name, roadName: m.roadName || '', chapter: m.chapter || '', position: m.position || '',
          profilePicture: m.profilePicture || '', profilePictureUrl: memberPictureUrl(m), rankName: m.rank || '', rankBadge: byName[m.rank]?.badge || '',
          rankBadgeImage: byName[m.rank]?.badgeImage || '', rankColor: byName[m.rank]?.color || '',
          points: round2(m.rankPoints || 0), totalKm: round2(agg[0]?.t || 0)
        }
      }
      const activeFilter = { status: { $in: ['active', 'veteran'] } }
      const top = await db.collection('members').find({ ...activeFilter, rankPoints: { $gt: 0 } }).sort({ rankPoints: -1 }).limit(1).toArray()
      const kmTop = await db.collection('km_entries').aggregate([
        { $match: { status: 'approved' } }, { $group: { _id: '$memberId', t: { $sum: '$km' } } }, { $sort: { t: -1 } }, { $limit: 3 }
      ]).toArray()
      let kmLeader = null
      for (const k of kmTop) {
        const m = await db.collection('members').findOne({ id: k._id, ...activeFilter })
        if (m) { kmLeader = await publicRider(m); break }
      }
      let rider = top[0] ? await publicRider(top[0]) : kmLeader
      return handleCORS(NextResponse.json({
        rider, basis: top[0] ? 'points' : (kmLeader ? 'km' : null),
        kmLeader: kmLeader && rider && kmLeader.id !== rider.id ? kmLeader : null
      }))
    }

    // Public points leaderboard (top riders by rank points)
    if (route === '/public/leaderboard' && method === 'GET' && new URL(request.url).searchParams.get('type') === 'points') {
      const limit = Math.min(100, Math.max(1, parseInt(new URL(request.url).searchParams.get('limit')) || 10))
      const members = await db.collection('members')
        .find({ rankPoints: { $gt: 0 }, status: { $in: ['active', 'veteran'] } })
        .project({ id: 1, name: 1, roadName: 1, chapter: 1, rank: 1, rankPoints: 1 })
        .sort({ rankPoints: -1 }).limit(limit).toArray()
      const ranks = await db.collection('ranks').find({}).toArray()
      const byName = Object.fromEntries(ranks.map(r => [r.name, r]))
      const leaderboard = members.map((m, i) => ({
        rank: i + 1, id: m.id, name: m.name, roadName: m.roadName || '', chapter: m.chapter || '',
        rankName: m.rank || '', rankBadge: byName[m.rank]?.badge || '', rankBadgeImage: byName[m.rank]?.badgeImage || '',
        points: round2(m.rankPoints)
      }))
      return handleCORS(NextResponse.json({ type: 'points', leaderboard }))
    }

    // Public km leaderboard (top riders, names only)
    if (route === '/public/leaderboard' && method === 'GET') {
      const period = new URL(request.url).searchParams.get('period') || 'all'
      const kmLimit = Math.min(100, Math.max(1, parseInt(new URL(request.url).searchParams.get('limit')) || 10))
      const match = { status: 'approved' }
      const now = todayStr()
      if (period === 'month') match.date = { $gte: now.slice(0, 7) + '-01' }
      else if (period === 'year') match.date = { $gte: now.slice(0, 4) + '-01-01' }
      const rows = await db.collection('km_entries').aggregate([
        { $match: match },
        { $group: { _id: '$memberId', totalKm: { $sum: '$km' } } },
        { $sort: { totalKm: -1 } },
        { $limit: kmLimit }
      ]).toArray()
      const members = await db.collection('members').find({ id: { $in: rows.map(r => r._id) } }).project({ id: 1, name: 1, roadName: 1, chapter: 1, rank: 1 }).toArray()
      const byId = Object.fromEntries(members.map(m => [m.id, m]))
      const leaderboard = rows.filter(r => byId[r._id]).map((r, i) => ({
        rank: i + 1, id: r._id, name: byId[r._id].name, roadName: byId[r._id].roadName || '',
        chapter: byId[r._id].chapter || '', memberRank: byId[r._id].rank || '',
        totalKm: Math.round(r.totalKm * 10) / 10
      }))
      return handleCORS(NextResponse.json({ period, leaderboard }))
    }

    // Get public rides
    if (route === '/rides/public' && method === 'GET') {
      const rides = await db.collection('rides')
        .find({ isPublic: true })
        .sort({ date: -1 })
        .limit(20)
        .toArray()
      const cleanedRides = rides.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedRides))
    }

    // Get upcoming rides
    if (route === '/rides/upcoming' && method === 'GET') {
      const rides = await db.collection('rides')
        .find({ date: { $gte: new Date() }, isPublic: true })
        .sort({ date: 1 })
        .limit(5)
        .toArray()
      const cleanedRides = rides.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedRides))
    }

    // Get public events
    if (route === '/events/public' && method === 'GET') {
      const events = await db.collection('events')
        .find({ isPublic: true })
        .sort({ date: -1 })
        .limit(20)
        .toArray()
      const cleanedEvents = events.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedEvents))
    }

    // Get upcoming events
    if (route === '/events/upcoming' && method === 'GET') {
      const events = await db.collection('events')
        .find({ date: { $gte: new Date() }, isPublic: true })
        .sort({ date: 1 })
        .limit(5)
        .toArray()
      const cleanedEvents = events.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedEvents))
    }

    // Get gallery
    if (route === '/gallery' && method === 'GET') {
      const gallery = await db.collection('gallery')
        .find({ isPublic: true })
        .sort({ createdAt: -1 })
        .limit(50)
        .toArray()
      const cleanedGallery = gallery.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedGallery))
    }

    // Get blog posts
    if (route === '/blog' && method === 'GET') {
      const posts = await db.collection('blog')
        .find({ published: true })
        .sort({ createdAt: -1 })
        .limit(20)
        .toArray()
      const cleanedPosts = posts.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedPosts))
    }

    // Get single blog post
    if (route.startsWith('/blog/') && method === 'GET') {
      const slug = path[1]
      const post = await db.collection('blog').findOne({ slug, published: true })
      if (!post) {
        return handleCORS(NextResponse.json({ error: 'Post not found' }, { status: 404 }))
      }
      const { _id, ...cleanedPost } = post
      return handleCORS(NextResponse.json(cleanedPost))
    }

    // Get public member profile with rank uploads
    if (route.startsWith('/members/') && route.endsWith('/profile') && method === 'GET') {
      const memberId = path[1]
      const member = await db.collection('members').findOne({ id: memberId })
      if (!member) {
        return handleCORS(NextResponse.json({ error: 'Member not found' }, { status: 404 }))
      }
      
      // Rank Points sheet + uploads are visible ONLY to logged-in members and admins
      const viewer = await authenticateRequest(request)
      const loggedIn = !!viewer && ['member', 'admin', 'super_admin'].includes(viewer.role)
      const cleanedMember = toPublicMember(member)

      // Rank badge + progress to next rank (public)
      const allRanks = await db.collection('ranks').find({}).toArray()
      const rankDoc = allRanks.find(r => r.name === member.rank)
      cleanedMember.rankBadge = rankDoc?.badge || ''
      cleanedMember.rankBadgeImage = rankDoc?.badgeImage || ''
      cleanedMember.rankColor = rankDoc?.color || ''
      const pts = typeof member.rankPoints === 'number' ? member.rankPoints : 0
      cleanedMember.rankPoints = pts
      const higher = allRanks.filter(r => typeof r.minPoints === 'number' && r.minPoints >= pts && r.minPoints > 0 && !(pts > r.minPoints)).sort((a, b) => a.minPoints - b.minPoints)[0]
      cleanedMember.nextRank = higher ? { name: higher.name, badge: higher.badge, badgeImage: higher.badgeImage || '', minPoints: higher.minPoints } : null

      if (!loggedIn) {
        return handleCORS(NextResponse.json({
          ...cleanedMember,
          rankUploads: [],
          rankPointsLocked: true
        }))
      }

      const uploads = await db.collection('ride_uploads')
        .find({ memberId: memberId, status: 'approved' })
        .sort({ uploadedAt: -1 })
        .toArray()
      const cleanedUploads = uploads.map(({ _id, fileData, ...rest }) => rest)
      const sheetUpload = await db.collection('ride_uploads').findOne({ memberId, showOnProfile: true }, { projection: { id: 1, fileName: 1, uploadedAt: 1 } })

      return handleCORS(NextResponse.json({
        ...cleanedMember,
        rpSheetFile: sheetUpload ? { id: sheetUpload.id, fileName: sheetUpload.fileName, uploadedAt: sheetUpload.uploadedAt } : null,
        rankPointsLink: member.rankPointsLink || '',
        rankUploads: cleanedUploads,
        rankPointsLocked: false
      }))
    }

    // Submit join application with document uploads
    if (route === '/applications' && method === 'POST') {
      const body = await request.json()
      
      // Validate required documents
      if (!body.aadhaarCard || !body.drivingLicense) {
        return handleCORS(NextResponse.json({ error: 'Aadhaar Card and Driving License are mandatory' }, { status: 400 }))
      }

      const application = {
        id: uuidv4(),
        name: body.name,
        email: body.email,
        phone: body.phone,
        bike: body.bike,
        experience: body.experience,
        reason: body.reason,
        aadhaarCard: body.aadhaarCard, // Base64 encoded
        aadhaarFileName: body.aadhaarFileName,
        drivingLicense: body.drivingLicense, // Base64 encoded
        drivingLicenseFileName: body.drivingLicenseFileName,
        status: 'pending',
        memberType: 'prospect', // Default to prospect
        createdAt: new Date()
      }
      await db.collection('applications').insertOne(application)

      // Permanently store DL + ID card in the admin Documents Vault (separate from the application)
      await vaultApplicantDocs(db, {
        applicantName: body.name, email: body.email, phone: body.phone,
        source: 'application', sourceId: application.id,
        aadhaarCard: body.aadhaarCard, aadhaarFileName: body.aadhaarFileName,
        drivingLicense: body.drivingLicense, drivingLicenseFileName: body.drivingLicenseFileName
      })

      // Send email notification
      const emailHtml = `
        <h2>New Membership Application - ILTMC</h2>
        <p><strong>Name:</strong> ${body.name}</p>
        <p><strong>Email:</strong> ${body.email}</p>
        <p><strong>Phone:</strong> ${body.phone}</p>
        <p><strong>Bike:</strong> ${body.bike}</p>
        <p><strong>Experience:</strong> ${body.experience}</p>
        <p><strong>Reason for Joining:</strong> ${body.reason}</p>
        <p><strong>Documents:</strong> Aadhaar Card and Driving License attached</p>
        <hr>
        <p>Please review this application in the admin panel.</p>
      `
      await sendEmailNotification('New Membership Application - ' + body.name, emailHtml)

      return handleCORS(NextResponse.json({ message: 'Application submitted successfully', id: application.id }))
    }

    // Submit contact form
    if (route === '/contact' && method === 'POST') {
      const body = await request.json()
      const contact = {
        id: uuidv4(),
        ...body,
        read: false,
        createdAt: new Date()
      }
      await db.collection('contacts').insertOne(contact)
      return handleCORS(NextResponse.json({ message: 'Message sent successfully' }))
    }

    // RSVP for rides
    if (route === '/rsvp/ride' && method === 'POST') {
      const body = await request.json()
      const rsvp = {
        id: uuidv4(),
        type: 'ride',
        rideId: body.rideId,
        rideName: body.rideName,
        name: body.name,
        email: body.email,
        phone: body.phone,
        message: body.message || '',
        createdAt: new Date()
      }
      await db.collection('rsvps').insertOne(rsvp)

      // Send email notification
      const emailHtml = `
        <h2>New Ride RSVP - ILTMC</h2>
        <p><strong>Ride:</strong> ${body.rideName}</p>
        <p><strong>Name:</strong> ${body.name}</p>
        <p><strong>Email:</strong> ${body.email}</p>
        <p><strong>Phone:</strong> ${body.phone}</p>
        ${body.message ? `<p><strong>Message:</strong> ${body.message}</p>` : ''}
      `
      await sendEmailNotification('New Ride RSVP - ' + body.rideName, emailHtml)

      return handleCORS(NextResponse.json({ message: 'RSVP submitted successfully' }))
    }

    // Register for events
    if (route === '/rsvp/event' && method === 'POST') {
      const body = await request.json()
      const registration = {
        id: uuidv4(),
        type: 'event',
        eventId: body.eventId,
        eventName: body.eventName,
        name: body.name,
        email: body.email,
        phone: body.phone,
        participants: body.participants || 1,
        message: body.message || '',
        createdAt: new Date()
      }
      await db.collection('rsvps').insertOne(registration)

      // Send email notification
      const emailHtml = `
        <h2>New Event Registration - ILTMC</h2>
        <p><strong>Event:</strong> ${body.eventName}</p>
        <p><strong>Name:</strong> ${body.name}</p>
        <p><strong>Email:</strong> ${body.email}</p>
        <p><strong>Phone:</strong> ${body.phone}</p>
        <p><strong>Participants:</strong> ${body.participants || 1}</p>
        ${body.message ? `<p><strong>Message:</strong> ${body.message}</p>` : ''}
      `
      await sendEmailNotification('New Event Registration - ' + body.eventName, emailHtml)

      return handleCORS(NextResponse.json({ message: 'Registration submitted successfully' }))
    }

    // Newsletter signup
    if (route === '/newsletter' && method === 'POST') {
      const body = await request.json()
      const existing = await db.collection('newsletter').findOne({ email: body.email })
      if (existing) {
        return handleCORS(NextResponse.json({ message: 'Already subscribed' }))
      }
      await db.collection('newsletter').insertOne({
        id: uuidv4(),
        email: body.email,
        subscribedAt: new Date()
      })
      return handleCORS(NextResponse.json({ message: 'Subscribed successfully' }))
    }

    // Get ranks public
    if (route === '/ranks' && method === 'GET') {
      const ranks = await db.collection('ranks').find({}).sort({ level: 1 }).toArray()
      const cleanedRanks = ranks.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedRanks))
    }

    // Get chapters public
    if (route === '/chapters' && method === 'GET') {
      const chapters = await db.collection('chapters').find({}).toArray()
      const cleanedChapters = chapters.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedChapters))
    }

    // Get positions public
    if (route === '/positions' && method === 'GET') {
      const positions = await db.collection('positions').find({}).sort({ level: 1 }).toArray()
      const cleanedPositions = positions.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedPositions))
    }

    // ==================== AUTH ROUTES ====================
    
    // Login
    if (route === '/auth/login' && method === 'POST') {
      const { email, password } = await request.json()
      const user = await db.collection('users').findOne({ email })
      
      if (!user || !(await bcrypt.compare(password, user.password))) {
        return handleCORS(NextResponse.json({ error: 'Invalid credentials' }, { status: 401 }))
      }

      const token = generateToken({ id: user.id, email: user.email, role: user.role, name: user.name })
      const { password: _, _id, ...userData } = user
      
      return handleCORS(NextResponse.json({ token, user: userData }))
    }

    // Verify token
    if (route === '/auth/verify' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) {
        return handleCORS(NextResponse.json({ error: 'Invalid token' }, { status: 401 }))
      }
      return handleCORS(NextResponse.json({ user }))
    }

    // Get current user profile
    if (route === '/auth/profile' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const userData = await db.collection('users').findOne({ id: user.id })
      if (!userData) {
        return handleCORS(NextResponse.json({ error: 'User not found' }, { status: 404 }))
      }
      const { password: _, _id, ...cleanedUser } = userData
      return handleCORS(NextResponse.json(cleanedUser))
    }

    // Update profile (email, name)
    if (route === '/auth/profile' && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      const updateData = {}

      // Update name if provided
      if (body.name) {
        updateData.name = body.name
      }

      // Update email if provided and different
      if (body.email && body.email !== user.email) {
        // Check if email is already taken
        const existingUser = await db.collection('users').findOne({ email: body.email })
        if (existingUser && existingUser.id !== user.id) {
          return handleCORS(NextResponse.json({ error: 'Email already in use' }, { status: 400 }))
        }
        updateData.email = body.email
      }

      if (Object.keys(updateData).length > 0) {
        updateData.updatedAt = new Date()
        await db.collection('users').updateOne({ id: user.id }, { $set: updateData })
      }

      // Get updated user data
      const updatedUser = await db.collection('users').findOne({ id: user.id })
      const { password: _, _id, ...cleanedUser } = updatedUser

      // Generate new token with updated info
      const newToken = generateToken({ id: cleanedUser.id, email: cleanedUser.email, role: cleanedUser.role, name: cleanedUser.name })

      return handleCORS(NextResponse.json({ message: 'Profile updated', user: cleanedUser, token: newToken }))
    }

    // Change password
    if (route === '/auth/change-password' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const { currentPassword, newPassword } = await request.json()

      // Validate input
      if (!currentPassword || !newPassword) {
        return handleCORS(NextResponse.json({ error: 'Current password and new password are required' }, { status: 400 }))
      }

      if (newPassword.length < 6) {
        return handleCORS(NextResponse.json({ error: 'New password must be at least 6 characters' }, { status: 400 }))
      }

      // Get current user from database
      const userData = await db.collection('users').findOne({ id: user.id })
      if (!userData) {
        return handleCORS(NextResponse.json({ error: 'User not found' }, { status: 404 }))
      }

      // Verify current password
      const isValidPassword = await bcrypt.compare(currentPassword, userData.password)
      if (!isValidPassword) {
        return handleCORS(NextResponse.json({ error: 'Current password is incorrect' }, { status: 400 }))
      }

      // Hash new password and update
      const hashedPassword = await bcrypt.hash(newPassword, 12)
      await db.collection('users').updateOne(
        { id: user.id },
        { $set: { password: hashedPassword, updatedAt: new Date() } }
      )

      return handleCORS(NextResponse.json({ message: 'Password changed successfully' }))
    }

    // ==================== CAPTCHA ROUTES ====================
    
    // Generate captcha
    if (route === '/captcha/generate' && method === 'GET') {
      const captcha = await generateCaptcha(db)
      return handleCORS(NextResponse.json(captcha))
    }

    // Verify captcha (for testing)
    if (route === '/captcha/verify' && method === 'POST') {
      const { captchaId, answer } = await request.json()
      const isValid = await verifyCaptcha(db, captchaId, answer)
      return handleCORS(NextResponse.json({ valid: isValid }))
    }

    // ==================== MEMBER AUTH ROUTES ====================
    
    // Member signup - creates account with pending status (needs to fill joining form)
    if (route === '/member/signup' && method === 'POST') {
      const { email: rawEmail, password, name, captchaId, captchaAnswer } = await request.json()
      const email = normalizeEmail(rawEmail)

      // Verify captcha
      if (!(await verifyCaptcha(db, captchaId, captchaAnswer))) {
        return handleCORS(NextResponse.json({ error: 'Invalid captcha. Please try again.' }, { status: 400 }))
      }

      // Validate required fields
      if (!email || !password || !name) {
        return handleCORS(NextResponse.json({ error: 'Email, password, and name are required' }, { status: 400 }))
      }

      if (password.length < 6) {
        return handleCORS(NextResponse.json({ error: 'Password must be at least 6 characters' }, { status: 400 }))
      }

      // Check if email already exists (case-insensitive)
      const existingAccounts = await findAccountsByEmail(db, email)
      if (existingAccounts.length > 0) {
        return handleCORS(NextResponse.json({ error: 'Email already registered. Please sign in, or ask an admin to reset your password.' }, { status: 400 }))
      }

      // Hash password and create member account
      const hashedPassword = await bcrypt.hash(password, 12)
      const memberId = uuidv4()
      
      // Create member account with pending status
      const memberAccount = {
        id: memberId,
        email,
        password: hashedPassword,
        approvalStatus: 'pending', // pending -> form_submitted -> approved/rejected
        createdAt: new Date()
      }
      await db.collection('member_accounts').insertOne(memberAccount)

      // Create basic member profile (will be updated when form submitted)
      const memberProfile = {
        id: memberId,
        accountId: memberId,
        name,
        email,
        approvalStatus: 'pending', // Must fill joining form
        createdAt: new Date()
      }
      await db.collection('members').insertOne(memberProfile)

      // Generate token
      const token = generateToken({ id: memberId, email, role: 'member', name, approvalStatus: 'pending' })
      
      return handleCORS(NextResponse.json({ 
        message: 'Account created! Please complete the joining form.',
        token,
        user: { id: memberId, email, name, role: 'member', approvalStatus: 'pending' }
      }, { status: 201 }))
    }

    // Member submit joining form
    if (route === '/member/joining-form' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      
      // Validate required documents
      if (!body.aadhaarCard || !body.drivingLicense) {
        return handleCORS(NextResponse.json({ error: 'Aadhaar Card and Driving License are mandatory' }, { status: 400 }))
      }

      // Update member profile with joining form data
      const updateData = {
        roadName: body.roadName || '',
        phone: body.phone || '',
        bike: body.bike || '',
        experience: body.experience || '',
        reason: body.reason || '',
        chapter: body.chapter || 'Agartala',
        aadhaarCard: body.aadhaarCard,
        aadhaarFileName: body.aadhaarFileName,
        drivingLicense: body.drivingLicense,
        drivingLicenseFileName: body.drivingLicenseFileName,
        approvalStatus: 'form_submitted',
        formSubmittedAt: new Date()
      }

      await db.collection('members').updateOne(
        { accountId: user.id },
        { $set: updateData }
      )

      await db.collection('member_accounts').updateOne(
        { id: user.id },
        { $set: { approvalStatus: 'form_submitted' } }
      )

      // Send email notification to admin
      const memberProfile = await db.collection('members').findOne({ accountId: user.id })

      // Permanently store DL + ID card in the admin Documents Vault
      await vaultApplicantDocs(db, {
        applicantName: memberProfile?.name, email: memberProfile?.email, phone: body.phone || memberProfile?.phone,
        source: 'member', sourceId: memberProfile?.id,
        aadhaarCard: body.aadhaarCard, aadhaarFileName: body.aadhaarFileName,
        drivingLicense: body.drivingLicense, drivingLicenseFileName: body.drivingLicenseFileName
      })
      const emailHtml = `
        <h2>New Membership Application - ILTMC</h2>
        <p><strong>Name:</strong> ${memberProfile?.name}</p>
        <p><strong>Road Name:</strong> ${body.roadName}</p>
        <p><strong>Email:</strong> ${memberProfile?.email}</p>
        <p><strong>Phone:</strong> ${body.phone}</p>
        <p><strong>Bike:</strong> ${body.bike}</p>
        <p><strong>Experience:</strong> ${body.experience}</p>
        <p><strong>Reason for Joining:</strong> ${body.reason}</p>
        <p><strong>Documents:</strong> Aadhaar Card and Driving License attached</p>
        <hr>
        <p>Please review this application in the admin panel.</p>
      `
      // Do not block the applicant's response on SMTP (a slow or blocked mail server made the form hang)
      sendEmailNotification('New Membership Application - ' + memberProfile?.name, emailHtml).catch(() => {})

      return handleCORS(NextResponse.json({ 
        message: 'Application submitted! Waiting for admin approval.',
        approvalStatus: 'form_submitted'
      }))
    }

    // Member login
    if (route === '/member/login' && method === 'POST') {
      const { email: rawEmail, password, captchaId, captchaAnswer } = await request.json()
      const email = normalizeEmail(rawEmail)

      // Verify captcha
      if (!(await verifyCaptcha(db, captchaId, captchaAnswer))) {
        return handleCORS(NextResponse.json({ error: 'Invalid captcha. Please try again.' }, { status: 400 }))
      }

      const candidates = await findAccountsByEmail(db, email)
      let memberAccount = null
      let memberProfile = null
      let fallbackMatch = null

      // Several accounts can share one email (e.g. an old pending signup plus a
      // later admin-created account). Pick the one whose password matches, and
      // prefer an already approved account over a pending one.
      for (const candidate of candidates) {
        if (!candidate.password || !(await bcrypt.compare(password, candidate.password))) continue
        const profile = await db.collection('members').findOne({ accountId: candidate.id })
        const status = profile?.approvalStatus || candidate.approvalStatus
        const match = { account: candidate, profile }
        if (SETTLED_APPROVAL(status)) {
          memberAccount = candidate
          memberProfile = profile
          break
        }
        if (!fallbackMatch) fallbackMatch = match
      }

      if (!memberAccount && fallbackMatch) {
        memberAccount = fallbackMatch.account
        memberProfile = fallbackMatch.profile
      }

      if (!memberAccount) {
        return handleCORS(NextResponse.json({ error: 'Invalid credentials' }, { status: 401 }))
      }
      
      const token = generateToken({ 
        id: memberAccount.id, 
        email: memberAccount.email, 
        role: 'member', 
        name: memberProfile?.name || 'Member',
        approvalStatus: memberProfile?.approvalStatus || memberAccount.approvalStatus || 'approved'
      })
      
      return handleCORS(NextResponse.json({ 
        token, 
        user: { 
          id: memberAccount.id, 
          email: memberAccount.email, 
          name: memberProfile?.name || 'Member',
          role: 'member',
          approvalStatus: memberProfile?.approvalStatus || memberAccount.approvalStatus || 'approved'
        }
      }))
    }

    // Member get profile
    if (route === '/member/profile' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const memberProfile = await db.collection('members').findOne({ accountId: user.id })
      if (!memberProfile) {
        return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      }

      // Don't send documents in profile response
      const { _id, aadhaarCard, drivingLicense, ...cleanedProfile } = memberProfile
      return handleCORS(NextResponse.json(cleanedProfile))
    }

    // ==================== MEMBER EVENTS & RIDES (admin-created) ====================
    const communityMember = async () => {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return null
      const member = await db.collection('members').findOne({ accountId: user.id })
      if (!member || (member.approvalStatus && member.approvalStatus !== 'approved')) return null
      return { user, member }
    }
    const communityView = (doc, kind, myId) => {
      const { _id, responses: all, ...rest } = doc
      const list = all || []
      return {
        ...rest, kind,
        joinedCount: list.filter(x => x.status === 'joined').length,
        interestedCount: list.filter(x => x.status === 'interested').length,
        myStatus: myId ? (list.find(x => x.memberId === myId)?.status || 'none') : 'none'
      }
    }
    if (route === '/member/community' && method === 'GET') {
      const who = await communityMember()
      if (!who) return handleCORS(NextResponse.json({ error: 'Please sign in to see events and rides' }, { status: 401 }))
      const [events, rides] = await Promise.all([
        db.collection('events').find({}).sort({ date: 1 }).limit(200).toArray(),
        db.collection('rides').find({}).sort({ date: 1 }).limit(200).toArray()
      ])
      return handleCORS(NextResponse.json({
        events: events.map(e => communityView(e, 'events', who.member.id)),
        rides: rides.map(r => communityView(r, 'rides', who.member.id))
      }))
    }
    if (path[0] === 'member' && (path[1] === 'events' || path[1] === 'rides') && path[3] === 'respond' && method === 'POST') {
      const who = await communityMember()
      if (!who) return handleCORS(NextResponse.json({ error: 'Please sign in to join or mark interest' }, { status: 401 }))
      const body = await request.json().catch(() => ({}))
      const status = body.status
      if (!['joined', 'interested', 'none'].includes(status)) return handleCORS(NextResponse.json({ error: 'Choose join or interested' }, { status: 400 }))
      const kind = path[1]
      const col = kind === 'events' ? 'events' : 'rides'
      const doc = await db.collection(col).findOne({ id: path[2] })
      if (!doc) return handleCORS(NextResponse.json({ error: kind === 'events' ? 'Event not found' : 'Ride not found' }, { status: 404 }))
      const rest = (doc.responses || []).filter(x => x.memberId !== who.member.id)
      if (status !== 'none') rest.push({ memberId: who.member.id, name: who.member.name, roadName: who.member.roadName || '', status, at: new Date() })
      await db.collection(col).updateOne({ id: doc.id }, { $set: { responses: rest } })
      const updated = await db.collection(col).findOne({ id: doc.id })
      return handleCORS(NextResponse.json({
        message: status === 'joined' ? (kind === 'events' ? 'You are joining this event' : 'You are joining this ride') : status === 'interested' ? 'Marked as interested' : 'Response removed',
        item: communityView(updated, kind, who.member.id)
      }))
    }

    // Member update profile
    if (route === '/member/profile' && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      const allowedFields = ['name', 'roadName', 'phone', 'bike', 'chapter', 'profilePicture', 'rankPointsLink', 'bio']
      const updateData = {}
      
      for (const field of allowedFields) {
        if (body[field] !== undefined) {
          updateData[field] = body[field]
        }
      }

      // Rank points sheet link must be a real http(s) link (or empty to remove)
      if (updateData.rankPointsLink !== undefined) {
        const link = String(updateData.rankPointsLink || '').trim()
        if (link && !isValidHttpUrl(link)) {
          return handleCORS(NextResponse.json({ error: 'Sheet link must start with http:// or https://' }, { status: 400 }))
        }
        updateData.rankPointsLink = link
      }
      // Cover image (public) - small compressed image only; empty string removes it
      if (body.coverImage !== undefined) {
        if (body.coverImage === '' || body.coverImage === null) updateData.coverImage = ''
        else if (isValidImageDataUrl(body.coverImage)) updateData.coverImage = body.coverImage
        else return handleCORS(NextResponse.json({ error: 'Cover image must be a JPG/PNG/WebP under 2 MB' }, { status: 400 }))
      }
      // Social links (public)
      if (body.socialLinks !== undefined) updateData.socialLinks = sanitizeSocialLinks(body.socialLinks)

      if (Object.keys(updateData).length > 0) {
        updateData.updatedAt = new Date()
        await db.collection('members').updateOne({ accountId: user.id }, { $set: updateData })
      }

      // Update online status
      updateOnlineStatus(user.id)

      const updatedProfile = await db.collection('members').findOne({ accountId: user.id })
      const { _id, aadhaarCard, drivingLicense, ...cleanedProfile } = updatedProfile

      return handleCORS(NextResponse.json({ message: 'Profile updated', profile: cleanedProfile }))
    }

    // Member change password
    if (route === '/member/change-password' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const { currentPassword, newPassword } = await request.json()

      if (!currentPassword || !newPassword) {
        return handleCORS(NextResponse.json({ error: 'Current password and new password are required' }, { status: 400 }))
      }

      if (newPassword.length < 6) {
        return handleCORS(NextResponse.json({ error: 'New password must be at least 6 characters' }, { status: 400 }))
      }

      const memberAccount = await db.collection('member_accounts').findOne({ id: user.id })
      if (!memberAccount) {
        return handleCORS(NextResponse.json({ error: 'Account not found' }, { status: 404 }))
      }

      const isValidPassword = await bcrypt.compare(currentPassword, memberAccount.password)
      if (!isValidPassword) {
        return handleCORS(NextResponse.json({ error: 'Current password is incorrect' }, { status: 400 }))
      }

      const hashedPassword = await bcrypt.hash(newPassword, 12)
      await db.collection('member_accounts').updateOne(
        { id: user.id },
        { $set: { password: hashedPassword, updatedAt: new Date() } }
      )

      return handleCORS(NextResponse.json({ message: 'Password changed successfully' }))
    }

    // Member get attendance
    if (route === '/member/attendance' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const memberProfile = await db.collection('members').findOne({ accountId: user.id })
      if (!memberProfile) {
        return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      }

      const attendance = await db.collection('ride_attendance')
        .find({ memberId: memberProfile.id })
        .sort({ createdAt: -1 })
        .toArray()

      // Get ride details for each attendance
      const rideIds = attendance.map(a => a.rideId)
      const rides = await db.collection('rides').find({ id: { $in: rideIds } }).toArray()
      const ridesMap = new Map(rides.map(r => [r.id, r]))

      const enrichedAttendance = attendance.map(({ _id, ...a }) => ({
        ...a,
        ride: ridesMap.get(a.rideId) ? {
          title: ridesMap.get(a.rideId).title,
          date: ridesMap.get(a.rideId).date,
          distance: ridesMap.get(a.rideId).distance
        } : null
      }))

      return handleCORS(NextResponse.json(enrichedAttendance))
    }

    // Member get stats (total km, rides count)
    if (route === '/member/stats' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const memberProfile = await db.collection('members').findOne({ accountId: user.id })
      if (!memberProfile) {
        return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      }

      // Calculate total kilometers from attended rides
      const attendance = await db.collection('ride_attendance')
        .find({ memberId: memberProfile.id, present: true })
        .toArray()

      const rideIds = attendance.map(a => a.rideId)
      const rides = await db.collection('rides').find({ id: { $in: rideIds } }).toArray()
      
      const rideKm = rides.reduce((sum, ride) => sum + (ride.distance || 0), 0)
      const manualAgg = await db.collection('km_entries').aggregate([
        { $match: { memberId: memberProfile.id, status: 'approved' } },
        { $group: { _id: null, total: { $sum: '$km' } } }
      ]).toArray()
      const manualKm = manualAgg[0]?.total || 0
      const totalKilometers = Math.round((rideKm + manualKm) * 10) / 10
      const ridesCount = rides.length

      // Update member profile with latest stats
      await db.collection('members').updateOne(
        { accountId: user.id },
        { $set: { totalKilometers, ridesCount } }
      )

      return handleCORS(NextResponse.json({
        totalKilometers,
        rideKm,
        manualKm,
        ridesCount,
        rank: memberProfile.rank,
        position: memberProfile.position
      }))
    }

    // Member upload ride excel
    if (route === '/member/ride-excel' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      const { fileName, fileData, description } = body
      const showOnProfile = body.showOnProfile !== false

      if (!fileName || !fileData) {
        return handleCORS(NextResponse.json({ error: 'File name and data are required' }, { status: 400 }))
      }
      if (!/\.(xlsx|xls|csv)$/i.test(fileName)) {
        return handleCORS(NextResponse.json({ error: 'Only .xlsx, .xls or .csv files are allowed' }, { status: 400 }))
      }
      if (fileData.length > 8_000_000) {
        return handleCORS(NextResponse.json({ error: 'File is too large (max about 6 MB)' }, { status: 400 }))
      }

      const memberProfile = await db.collection('members').findOne({ accountId: user.id })
      
      const upload = {
        id: uuidv4(),
        memberId: memberProfile?.id || user.id,
        memberName: memberProfile?.name || 'Unknown',
        fileName,
        fileData, // Base64 encoded
        description: description || '',
        status: 'pending', // pending, reviewed, approved
        showOnProfile,
        uploadedAt: new Date()
      }

      if (showOnProfile) {
        await db.collection('ride_uploads').updateMany({ memberId: upload.memberId }, { $set: { showOnProfile: false } })
      }
      await db.collection('ride_uploads').insertOne(upload)

      return handleCORS(NextResponse.json({ message: 'File uploaded successfully', uploadId: upload.id }))
    }

    // Member get uploaded files
    if (route === '/member/ride-excel' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const memberProfile = await db.collection('members').findOne({ accountId: user.id })
      const uploads = await db.collection('ride_uploads')
        .find({ memberId: memberProfile?.id || user.id })
        .sort({ uploadedAt: -1 })
        .toArray()

      const cleanedUploads = uploads.map(({ _id, fileData, ...rest }) => rest) // Don't send file data back
      return handleCORS(NextResponse.json(cleanedUploads))
    }

    // ==================== CHAT & ONLINE STATUS ====================

    // Heartbeat - mark the member online (presence is derived from lastSeen in the database)
    if (route === '/member/heartbeat' && method === 'POST') {
      const me = await resolveChatMember(db, await authenticateRequest(request))
      if (!me) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      
      updateOnlineStatus(me.memberId)
      await touchPresence(db, me.memberId)

      return handleCORS(NextResponse.json({ status: 'ok' }))
    }

    // Get online members list
    if (route === '/members/online' && method === 'GET') {
      const members = await db.collection('members')
        .find({ approvalStatus: 'approved' })
        .project({ _id: 0, id: 1, name: 1, roadName: 1, lastSeen: 1, isOnline: 1, updatedAt: 1 })
        .toArray()
      const now = Date.now()
      const membersWithStatus = members.map((m) => {
        const online = isRecentlyOnline(m.lastSeen, now)
        return {
          id: m.id,
          name: m.name,
          roadName: m.roadName,
          profilePictureUrl: memberPictureUrl(m),
          isOnline: online,
          lastSeen: m.lastSeen || null
        }
      })
      return handleCORS(NextResponse.json(membersWithStatus))
    }

    // Chat: members list with online status (lightweight projection)
    if (route === '/chat/contacts' && method === 'GET') {
      const me = await resolveChatMember(db, await authenticateRequest(request))
      if (!me) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      return handleCORS(NextResponse.json({ v: CHAT_PROTOCOL_VERSION, contacts: await buildContacts(db, me) }))
    }

    // Chat: conversations list
    if (route === '/chat/conversations' && method === 'GET') {
      const me = await resolveChatMember(db, await authenticateRequest(request))
      if (!me) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      return handleCORS(NextResponse.json({ v: CHAT_PROTOCOL_VERSION, conversations: await buildConversations(db, me) }))
    }

    // Chat: both lists in one round trip so the chat tab opens in a single request
    if (route === '/chat/overview' && method === 'GET') {
      const me = await resolveChatMember(db, await authenticateRequest(request))
      if (!me) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const [contacts, conversations] = await Promise.all([
        buildContacts(db, me),
        buildConversations(db, me),
      ])
      return handleCORS(NextResponse.json({ v: CHAT_PROTOCOL_VERSION, contacts, conversations }))
    }

    // Chat: last 100 messages with one member (marks incoming messages read)
    if (route.startsWith('/chat/messages/') && method === 'GET') {
      const me = await resolveChatMember(db, await authenticateRequest(request))
      if (!me) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const partnerId = decodeURIComponent(path.slice(2).join('/'))
      if (!partnerId) {
        return handleCORS(NextResponse.json({ error: 'Member required' }, { status: 400 }))
      }
      const partner = await findPartner(db, partnerId)
      const { myIds, partnerIds } = threadIds(me, partner, partnerId)
      const readAt = new Date()
      await db.collection('chat_messages').updateMany(
        { senderId: { $in: partnerIds }, receiverId: { $in: myIds }, read: false },
        { $set: { read: true, readAt } }
      )
      const docs = await db.collection('chat_messages')
        .find({
          $or: [
            { senderId: { $in: myIds }, receiverId: { $in: partnerIds } },
            { senderId: { $in: partnerIds }, receiverId: { $in: myIds } }
          ]
        })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray()
      const idMap = await canonicalIdMap(db, [...myIds, ...partnerIds], new Map(myIds.map((id) => [id, me.memberId])))
      const messages = docs.reverse().map(({ _id, ...rest }) => presentMessage(rest, idMap))
      return handleCORS(NextResponse.json({
        v: CHAT_PROTOCOL_VERSION,
        partner: partner ? {
          id: partner.id,
          name: partner.name,
          roadName: partner.roadName || '',
          picture: memberPictureUrl(partner),
          isOnline: isRecentlyOnline(partner.lastSeen),
          lastSeen: partner.lastSeen || null,
        } : null,
        messages,
      }))
    }

    // Chat: mark a conversation as read
    if (route === '/chat/read' && method === 'POST') {
      const me = await resolveChatMember(db, await authenticateRequest(request))
      if (!me) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      let body = {}
      try { body = await request.json() } catch (e) { body = {} }
      const partnerId = typeof body?.partnerId === 'string' ? body.partnerId : ''
      if (!partnerId) {
        return handleCORS(NextResponse.json({ error: 'Member required' }, { status: 400 }))
      }
      const partner = await findPartner(db, partnerId)
      const { myIds, partnerIds } = threadIds(me, partner, partnerId)
      const readAt = new Date()
      const result = await db.collection('chat_messages').updateMany(
        { senderId: { $in: partnerIds }, receiverId: { $in: myIds }, read: false },
        { $set: { read: true, readAt } }
      )
      return handleCORS(NextResponse.json({ v: CHAT_PROTOCOL_VERSION, ok: true, readAt, updated: result.modifiedCount }))
    }

    // Chat: send a message (idempotent per clientId, rate limited per member)
    if (route === '/chat/send' && method === 'POST') {
      const me = await resolveChatMember(db, await authenticateRequest(request))
      if (!me) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      let body = {}
      try { body = await request.json() } catch (e) { body = {} }
      const receiverId = typeof body?.receiverId === 'string' ? body.receiverId : ''
      const text = typeof body?.message === 'string' ? body.message.trim() : ''
      const clientId = typeof body?.clientId === 'string' && body.clientId.trim() && body.clientId.length <= 100 ? body.clientId.trim() : null
      if (!receiverId || !text) {
        return handleCORS(NextResponse.json({ error: 'Receiver and message required', code: 'invalid_message' }, { status: 400 }))
      }
      if (text.length > MAX_MESSAGE_LENGTH) {
        return handleCORS(NextResponse.json({ error: `Message too long (max ${MAX_MESSAGE_LENGTH} characters)`, code: 'message_too_long' }, { status: 400 }))
      }
      const receiver = await findPartner(db, receiverId)
      if (!receiver) {
        return handleCORS(NextResponse.json({ error: 'Member not found', code: 'unknown_member' }, { status: 404 }))
      }
      const myIds = idsOf(me.memberId, me.accountId)
      if (receiver.id === me.memberId) {
        return handleCORS(NextResponse.json({ error: 'You cannot message yourself', code: 'self_message' }, { status: 400 }))
      }
      if (['pending', 'form_submitted', 'rejected'].includes(receiver.approvalStatus)) {
        return handleCORS(NextResponse.json({ error: 'This member is not active yet', code: 'member_inactive' }, { status: 403 }))
      }
      const idMap = new Map(myIds.map((id) => [id, me.memberId]))
      idMap.set(receiver.id, receiver.id)
      if (receiver.accountId) idMap.set(receiver.accountId, receiver.id)

      const findDuplicate = async () => {
        const existing = await db.collection('chat_messages').findOne({ senderId: { $in: myIds }, clientId })
        if (!existing) return null
        const { _id, ...rest } = existing
        return handleCORS(NextResponse.json({ v: CHAT_PROTOCOL_VERSION, message: presentMessage(rest, idMap), id: existing.id, duplicate: true }))
      }
      if (clientId) {
        const duplicate = await findDuplicate()
        if (duplicate) return duplicate
      }
      if (!takeSendToken(me.memberId)) {
        return handleCORS(NextResponse.json({ error: 'You are sending messages too fast. Please wait a moment.', code: 'rate_limited' }, { status: 429 }))
      }

      const chatMessage = {
        id: uuidv4(),
        clientId,
        senderId: me.memberId,
        senderAccountId: me.accountId,
        senderName: me.name || 'Member',
        receiverId: receiver.id,
        receiverAccountId: receiver.accountId || null,
        message: text,
        read: false,
        createdAt: new Date()
      }
      try {
        await db.collection('chat_messages').insertOne(chatMessage)
      } catch (e) {
        if (e?.code === 11000 && clientId) {
          const duplicate = await findDuplicate()
          if (duplicate) return duplicate
        }
        throw e
      }
      return handleCORS(NextResponse.json({ v: CHAT_PROTOCOL_VERSION, message: presentMessage(chatMessage, idMap), id: chatMessage.id }))
    }

    // Admin get all ride uploads
    if (route === '/admin/ride-uploads' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const uploads = await db.collection('ride_uploads').find({}).sort({ uploadedAt: -1 }).toArray()
      const cleanedUploads = uploads.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedUploads))
    }

    // Admin update ride upload status
    if (route.startsWith('/admin/ride-uploads/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const uploadId = path[2]
      const body = await request.json()
      await db.collection('ride_uploads').updateOne(
        { id: uploadId },
        { $set: { status: body.status, reviewedBy: user.id, reviewedAt: new Date(), notes: body.notes || '' } }
      )
      return handleCORS(NextResponse.json({ message: 'Upload status updated' }))
    }

    // ==================== ADMIN ROUTES (Protected) ====================
    
    // Admin dashboard stats
    if (route === '/admin/dashboard' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const [
        totalMembers, activeMembers, prospects, pendingApplications,
        totalRides, upcomingRides, totalEvents, unreadContacts
      ] = await Promise.all([
        db.collection('members').countDocuments(),
        db.collection('members').countDocuments({ status: 'active' }),
        db.collection('members').countDocuments({ status: 'prospect' }),
        db.collection('applications').countDocuments({ status: 'pending' }),
        db.collection('rides').countDocuments(),
        db.collection('rides').countDocuments({ date: { $gte: new Date() } }),
        db.collection('events').countDocuments(),
        db.collection('contacts').countDocuments({ read: false })
      ])
      
      // Recent attendance
      const recentAttendance = await db.collection('ride_attendance')
        .aggregate([
          { $match: { createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } } },
          { $group: { _id: null, total: { $sum: 1 }, present: { $sum: { $cond: ['$present', 1, 0] } } } }
        ]).toArray()

      const attendanceRate = recentAttendance[0] 
        ? Math.round((recentAttendance[0].present / recentAttendance[0].total) * 100) 
        : 0

      return handleCORS(NextResponse.json({
        totalMembers,
        activeMembers,
        prospects,
        pendingApplications,
        totalRides,
        upcomingRides,
        totalEvents,
        unreadContacts,
        attendanceRate
      }))
    }

    // ==================== MEMBERS CRUD ====================
    
    // Get all members (admin)
    if (route === '/admin/members' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      // Keep the list payload light: aadhaar/driving-license documents and the cover
      // image are multi-MB base64 blobs (up to 2MB each at signup) that no admin
      // section reads from the list. Sending them for every member made the
      // Members tab take tens of seconds on a VPS.
      const HEAVY_MEMBER_LIST_FIELDS = ['password', 'aadhaarCard', 'drivingLicense', 'coverImage', 'profilePicture']
      const listProjection = {}
      for (const k of HEAVY_MEMBER_LIST_FIELDS) listProjection[k] = 0
      const members = await db.collection('members').find({}, { projection: listProjection }).sort({ createdAt: -1 }).toArray()
      const cleanedMembers = members.map(({ _id, ...rest }) => ({ ...rest, profilePictureUrl: memberPictureUrl(rest) }))
      return handleCORS(NextResponse.json(cleanedMembers))
    }

    // Create member (admin creates with password)
    if (route === '/admin/members' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      const memberId = uuidv4()
      const emailNorm = normalizeEmail(body.email)
      let accountId = null
      let existingProfile = null

      // If password provided, create or reuse a member account for login
      if (body.password && emailNorm) {
        const hashedPassword = await bcrypt.hash(body.password, 12)
        const existingAccounts = await findAccountsByEmail(db, emailNorm)
        for (const acct of existingAccounts) {
          const profile = await db.collection('members').findOne({ accountId: acct.id })
          if (SETTLED_APPROVAL(profile?.approvalStatus || acct.approvalStatus)) {
            return handleCORS(NextResponse.json({ error: 'A member account with this email already exists' }, { status: 400 }))
          }
        }
        const reusable = existingAccounts.find((acct) => normalizeEmail(acct.email) === emailNorm) || existingAccounts[0]
        if (reusable) {
          // An earlier signup with this email is still pending (e.g. its form never
          // submitted). Take it over with the admin's credentials and approve it.
          accountId = reusable.id
          await db.collection('member_accounts').updateOne(
            { id: reusable.id },
            { $set: { email: emailNorm, password: hashedPassword, approvalStatus: 'approved', updatedAt: new Date() } }
          )
          existingProfile = await db.collection('members').findOne({ accountId })
        } else {
          accountId = memberId
          await db.collection('member_accounts').insertOne({
            id: memberId,
            email: emailNorm,
            password: hashedPassword,
            approvalStatus: 'approved',
            createdAt: new Date()
          })
        }
      }

      const member = {
        id: existingProfile?.id || memberId,
        accountId: accountId || null,
        name: body.name,
        roadName: body.roadName || '',
        email: emailNorm || body.email || '',
        phone: body.phone || '',
        bike: body.bike || '',
        rank: body.rank || '',
        position: body.position || '',
        chapter: body.chapter || '',
        memberType: body.memberType || 'prospect', // 'member' or 'prospect'
        status: body.status || 'active',
        ...(accountId ? { approvalStatus: 'approved' } : {}),
        totalKilometers: existingProfile?.totalKilometers || 0,
        ridesCount: existingProfile?.ridesCount || 0,
        createdAt: existingProfile?.createdAt || new Date(),
        updatedAt: new Date()
      }
      if (existingProfile) {
        await db.collection('members').updateOne({ id: existingProfile.id }, { $set: member })
      } else {
        await db.collection('members').insertOne(member)
      }
      return handleCORS(NextResponse.json(member, { status: 201 }))
    }

    // Update member
    if (route.startsWith('/admin/members/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const memberId = path[2]
      const body = await request.json()
      
      // Update password if provided
      if (body.newPassword) {
        const member = await db.collection('members').findOne({ id: memberId })
        if (member?.accountId) {
          const hashedPassword = await bcrypt.hash(body.newPassword, 12)
          await db.collection('member_accounts').updateOne(
            { id: member.accountId },
            { $set: { password: hashedPassword, updatedAt: new Date() } }
          )
        }
        delete body.newPassword
      }
      
      // Rank points are never edited here: they only change through the manual
      // +/- adjustment, event award, or yearly scorecard endpoints used by Member Manager
      delete body.rankPoints
      // never let this endpoint overwrite private/binary fields by accident
      delete body.coverImage
      delete body.socialLinks

      await db.collection('members').updateOne(
        { id: memberId },
        { $set: { ...body, updatedAt: new Date() } }
      )
      return handleCORS(NextResponse.json({ message: 'Member updated' }))
    }

    // Delete member
    if (route.startsWith('/admin/members/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'super_admin') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const memberId = path[2]
      // Also delete member account if exists
      const member = await db.collection('members').findOne({ id: memberId })
      if (member?.accountId) {
        await db.collection('member_accounts').deleteOne({ id: member.accountId })
      }
      await db.collection('members').deleteOne({ id: memberId })
      return handleCORS(NextResponse.json({ message: 'Member deleted' }))
    }

    // ==================== RIDES CRUD ====================
    
    // Get all rides (admin)
    if (route === '/admin/rides' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const rides = await db.collection('rides').find({}).sort({ date: -1 }).toArray()
      const cleanedRides = rides.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedRides))
    }

    // Create ride with image
    if (route === '/admin/rides' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin', 'ride_captain'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      const ride = {
        id: uuidv4(),
        title: body.title,
        description: body.description,
        date: new Date(body.date),
        startPoint: body.startPoint,
        endPoint: body.endPoint,
        distance: body.distance,
        difficulty: body.difficulty,
        imageUrl: body.imageUrl || '', // Ride image
        externalLink: body.externalLink || '',
        isPublic: body.isPublic ?? true,
        createdAt: new Date(),
        createdBy: user.id
      }
      await db.collection('rides').insertOne(ride)
      return handleCORS(NextResponse.json(ride, { status: 201 }))
    }

    // Update ride
    if (route.startsWith('/admin/rides/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const rideId = path[2]
      const body = await request.json()
      const updateData = { ...body, updatedAt: new Date() }
      if (body.date) updateData.date = new Date(body.date)
      await db.collection('rides').updateOne({ id: rideId }, { $set: updateData })
      return handleCORS(NextResponse.json({ message: 'Ride updated' }))
    }

    // Delete ride
    if (route.startsWith('/admin/rides/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const rideId = path[2]
      await db.collection('rides').deleteOne({ id: rideId })
      return handleCORS(NextResponse.json({ message: 'Ride deleted' }))
    }

    // ==================== ATTENDANCE ====================
    
    // Mark attendance
    if (route === '/admin/attendance' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const body = await request.json()
      const attendance = {
        id: uuidv4(),
        rideId: body.rideId,
        memberId: body.memberId,
        present: body.present,
        markedBy: user.id,
        createdAt: new Date()
      }
      
      // Upsert attendance
      await db.collection('ride_attendance').updateOne(
        { rideId: body.rideId, memberId: body.memberId },
        { $set: attendance },
        { upsert: true }
      )
      return handleCORS(NextResponse.json(attendance))
    }

    // Get ride attendance
    if (route.startsWith('/admin/attendance/') && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const rideId = path[2]
      const attendance = await db.collection('ride_attendance').find({ rideId }).toArray()
      const cleanedAttendance = attendance.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedAttendance))
    }

    // Get member attendance stats
    if (route === '/admin/attendance/stats' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const stats = await db.collection('ride_attendance').aggregate([
        { $group: { 
          _id: '$memberId', 
          totalRides: { $sum: 1 }, 
          attended: { $sum: { $cond: ['$present', 1, 0] } }
        }},
        { $project: {
          memberId: '$_id',
          totalRides: 1,
          attended: 1,
          rate: { $multiply: [{ $divide: ['$attended', '$totalRides'] }, 100] }
        }}
      ]).toArray()
      
      return handleCORS(NextResponse.json(stats))
    }

    // ==================== EVENTS CRUD ====================
    
    // Get all events (admin)
    if (route === '/admin/events' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const events = await db.collection('events').find({}).sort({ date: -1 }).toArray()
      const cleanedEvents = events.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedEvents))
    }

    // Create event
    if (route === '/admin/events' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      const event = {
        id: uuidv4(),
        title: body.title,
        description: body.description,
        date: new Date(body.date),
        venue: body.venue,
        type: body.type,
        imageUrl: body.imageUrl || '', // New: Event image
        externalLink: body.externalLink || '', // New: External link
        isPublic: body.isPublic ?? true,
        createdAt: new Date()
      }
      await db.collection('events').insertOne(event)
      return handleCORS(NextResponse.json(event, { status: 201 }))
    }

    // Update event
    if (route.startsWith('/admin/events/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const eventId = path[2]
      const body = await request.json()
      const updateData = {
        ...body,
        updatedAt: new Date()
      }
      if (body.date) updateData.date = new Date(body.date)
      
      await db.collection('events').updateOne({ id: eventId }, { $set: updateData })
      return handleCORS(NextResponse.json({ message: 'Event updated' }))
    }

    // Delete event
    if (route.startsWith('/admin/events/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const eventId = path[2]
      await db.collection('events').deleteOne({ id: eventId })
      return handleCORS(NextResponse.json({ message: 'Event deleted' }))
    }

    // ==================== APPLICATIONS ====================
    
    // Get applications (admin) - includes both signup applications and direct applications
    if (route === '/admin/applications' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      // Get traditional applications
      const applications = await db.collection('applications').find({}).sort({ createdAt: -1 }).toArray()
      
      // Get member accounts that have submitted forms (pending approval)
      const pendingMembers = await db.collection('members')
        .find({ approvalStatus: { $in: ['pending', 'form_submitted'] } })
        .sort({ formSubmittedAt: -1, createdAt: -1 })
        .toArray()
      
      // Combine both, marking the source
      const combinedApps = [
        ...pendingMembers.map(({ _id, ...m }) => ({
          ...m,
          source: 'signup',
          status: m.approvalStatus === 'form_submitted' ? 'pending' : 'incomplete'
        })),
        ...applications.map(({ _id, ...a }) => ({
          ...a,
          source: 'direct'
        }))
      ]
      
      return handleCORS(NextResponse.json(combinedApps))
    }

    // Update application status / Approve member
    if (route.startsWith('/admin/applications/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const appId = path[2]
      const body = await request.json()
      
      // Check if this is a member account or direct application
      const member = await db.collection('members').findOne({ id: appId })
      
      if (member && member.approvalStatus) {
        // This is a signup member - update their approval status
        const newStatus = body.status === 'approved' ? 'approved' : 'rejected'
        
        await db.collection('members').updateOne(
          { id: appId },
          { 
            $set: { 
              approvalStatus: newStatus,
              memberType: body.memberType || 'prospect',
              rank: newStatus === 'approved' ? 'Rubble' : undefined,
              position: newStatus === 'approved' ? 'Member' : undefined,
              status: newStatus === 'approved' ? 'active' : 'rejected',
              reviewedBy: user.id, 
              reviewedAt: new Date() 
            } 
          }
        )
        
        await db.collection('member_accounts').updateOne(
          { id: appId },
          { $set: { approvalStatus: newStatus } }
        )
        
        return handleCORS(NextResponse.json({ message: `Member ${newStatus}` }))
      } else {
        // Traditional application
        await db.collection('applications').updateOne(
          { id: appId },
          { $set: { status: body.status, memberType: body.memberType, reviewedBy: user.id, reviewedAt: new Date() } }
        )
        return handleCORS(NextResponse.json({ message: 'Application updated' }))
      }
    }

    // ==================== GALLERY ====================
    
    // Get all gallery items (admin)
    if (route === '/admin/gallery' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const gallery = await db.collection('gallery').find({}).sort({ createdAt: -1 }).toArray()
      const cleanedGallery = gallery.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedGallery))
    }

    // Add to gallery
    if (route === '/admin/gallery' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const body = await request.json()
      const item = {
        id: uuidv4(),
        title: body.title || '',
        description: body.description || '',
        imageUrl: body.imageUrl,
        category: body.category || 'general',
        isPublic: body.isPublic ?? true,
        createdAt: new Date(),
        uploadedBy: user.id
      }
      await db.collection('gallery').insertOne(item)
      return handleCORS(NextResponse.json(item, { status: 201 }))
    }

    // Update gallery item
    if (route.startsWith('/admin/gallery/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const itemId = path[2]
      const body = await request.json()
      await db.collection('gallery').updateOne(
        { id: itemId },
        { $set: { ...body, updatedAt: new Date() } }
      )
      return handleCORS(NextResponse.json({ message: 'Gallery item updated' }))
    }

    // Delete gallery item
    if (route.startsWith('/admin/gallery/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const itemId = path[2]
      await db.collection('gallery').deleteOne({ id: itemId })
      return handleCORS(NextResponse.json({ message: 'Gallery item deleted' }))
    }

    // ==================== SEO SETTINGS ====================
    
    // Get SEO settings
    if (route === '/admin/seo' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const seo = await db.collection('seo_settings').findOne({ key: 'global' })
      if (!seo) {
        return handleCORS(NextResponse.json({
          title: 'ILTMC - Intrepidus Leones Tripura Motorcycle Club',
          description: 'Elite motorcycle club based in Tripura, India. Est. 2013.',
          keywords: 'motorcycle club, Tripura, ILTMC, bikers',
          ogImage: '',
          robotsTxt: 'User-agent: *\nAllow: /\n\nSitemap: /sitemap.xml',
          analyticsId: '',
          facebookPixel: '',
          // Webmaster Verification
          googleVerification: '',
          bingVerification: '',
          yandexVerification: '',
          pinterestVerification: '',
          // Additional scripts
          headScripts: '',
          bodyScripts: ''
        }))
      }
      const { _id, ...cleanedSeo } = seo
      return handleCORS(NextResponse.json(cleanedSeo))
    }

    // Get public SEO settings (for frontend meta tags)
    if (route === '/seo' && method === 'GET') {
      const seo = await db.collection('seo_settings').findOne({ key: 'global' })
      if (!seo) {
        return handleCORS(NextResponse.json({
          title: 'ILTMC - Intrepidus Leones Tripura Motorcycle Club',
          description: 'Elite motorcycle club based in Tripura, India. Est. 2013.',
          keywords: 'motorcycle club, Tripura, ILTMC, bikers',
          googleVerification: '',
          bingVerification: '',
          analyticsId: ''
        }))
      }
      const { _id, key, ...publicSeo } = seo
      return handleCORS(NextResponse.json(publicSeo))
    }

    // Update SEO settings
    if (route === '/admin/seo' && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      const allowed = ['title', 'description', 'keywords', 'ogImage', 'robotsTxt', 'analyticsId', 'facebookPixel',
        'googleVerification', 'bingVerification', 'yandexVerification', 'pinterestVerification', 'headScripts', 'bodyScripts']
      const clean = {}
      for (const k of allowed) if (typeof body[k] === 'string') clean[k] = body[k].slice(0, k.endsWith('Scripts') || k === 'robotsTxt' ? 20000 : 600)
      if (clean.ogImage && !/^https?:\/\//i.test(clean.ogImage) && !clean.ogImage.startsWith('/')) {
        return handleCORS(NextResponse.json({ error: 'Share image must be a full URL starting with https://' }, { status: 400 }))
      }
      await db.collection('seo_settings').updateOne(
        { key: 'global' },
        { $set: { ...clean, key: 'global', updatedAt: new Date() } },
        { upsert: true }
      )
      return handleCORS(NextResponse.json({ message: 'SEO settings updated' }))
    }

    // ==================== CONTACTS ====================
    
    // Get contacts (admin)
    if (route === '/admin/contacts' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const contacts = await db.collection('contacts').find({}).sort({ createdAt: -1 }).toArray()
      const cleanedContacts = contacts.map(({ _id, ...rest }) => rest)
      return handleCORS(NextResponse.json(cleanedContacts))
    }

    // Mark contact as read
    if (route.startsWith('/admin/contacts/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const contactId = path[2]
      await db.collection('contacts').updateOne({ id: contactId }, { $set: { read: true } })
      return handleCORS(NextResponse.json({ message: 'Contact marked as read' }))
    }

    // ==================== WEBSITE CONTENT MANAGEMENT ====================
    
    // Get website content
    if (route === '/admin/content' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))

      const content = await db.collection('website_content').findOne({ key: 'main' })
      if (!content) {
        // Return default content
        return handleCORS(NextResponse.json({
          branding: {
            logo: '/iltmc-logo.png',
            clubName: 'ILTMC',
            clubFullName: 'Intrepidus Leones Tripura Motorcycle Club',
            tagline: 'Est. 2013',
            favicon: ''
          },
          stats: {
            members: { value: '50', label: 'Members', icon: 'users' },
            rides: { value: '200', label: 'Rides Completed', icon: 'mapPin' },
            distance: { value: '50,000+', label: 'KM Covered', icon: 'compass' },
            years: { value: '13', label: 'Years Strong', icon: 'calendar' }
          },
          hero: {
            title: 'INTREPIDUS LEONES',
            subtitle: 'TRIPURA MOTORCYCLE CLUB',
            tagline: 'Brotherhood • Freedom • Respect | Est. 2013',
            ctaText: 'JOIN THE PRIDE',
            ctaLink: '#join',
            secondaryCtaText: 'LEARN MORE',
            secondaryCtaLink: '#about',
            backgroundImage: 'https://images.unsplash.com/photo-1542227844-5e56c7c2687d?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1MTN8MHwxfHNlYXJjaHwxfHxtb3RvcmN5Y2xlJTIwcm9hZHxlbnwwfHx8YmxhY2t8MTc3MjI3NzA4MXww&ixlib=rb-4.1.0&q=85'
          },
          about: {
            badge: 'OUR STORY',
            title: 'ABOUT ILTMC',
            subtitle: 'A brotherhood forged on the open road, united by the love of motorcycles and the spirit of adventure.',
            sectionTitle: 'INTREPIDUS LEONES - The Fearless Lions',
            description1: 'Founded in 2013 in Agartala, Tripura, ILTMC (Intrepidus Leones Tripura Motorcycle Club) represents a brotherhood of passionate riders who share an unbreakable bond through their love for motorcycles and the open road.',
            description2: 'Our name, derived from Latin, means "Fearless Lions" - embodying the courage, strength, and pride that defines every member of our club. We ride together, stand together, and grow together.',
            values: ['Brotherhood', 'Freedom', 'Respect'],
            image: 'https://images.unsplash.com/photo-1597738620274-dfcefdcde990?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NTYxODF8MHwxfHNlYXJjaHwyfHxtb3RvcmN5Y2xlJTIwY2x1YnxlbnwwfHx8YmxhY2t8MTc3MjI3NzA3M3ww&ixlib=rb-4.1.0&q=85'
          },
          timeline: [
            { year: '2013', title: 'Foundation', description: 'ILTMC was founded by passionate riders in Tripura' },
            { year: '2015', title: 'First State Ride', description: 'Organized first statewide motorcycle rally' },
            { year: '2018', title: 'National Recognition', description: 'Joined the national motorcycle club federation' },
            { year: '2020', title: 'Community Service', description: 'Started charity rides and community programs' },
            { year: '2023', title: '10 Year Anniversary', description: 'Celebrated a decade of brotherhood and riding' }
          ],
          contact: {
            badge: 'GET IN TOUCH',
            title: 'CONTACT US',
            address: 'Agartala, Tripura, India',
            email: 'contact@iltmc.com',
            phone: '+91 XXXXXXXXXX',
            whatsapp: '+91 XXXXXXXXXX'
          },
          social: {
            facebook: '',
            instagram: '',
            youtube: ''
          },
          footer: {
            description: 'Brotherhood forged on the open road since 2013. United by the love of motorcycles and the spirit of adventure.',
            copyright: '© {year} ILTMC - Intrepidus Leones Tripura Motorcycle Club. All rights reserved.'
          }
        }))
      }
      const { _id, ...cleanedContent } = content
      return handleCORS(NextResponse.json(cleanedContent))
    }

    // Update website content
    if (route === '/admin/content' && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }

      const body = await request.json()
      await db.collection('website_content').updateOne(
        { key: 'main' },
        { $set: { ...body, key: 'main', updatedAt: new Date() } },
        { upsert: true }
      )
      return handleCORS(NextResponse.json({ message: 'Content updated successfully' }))
    }

    // Get public website content
    if (route === '/content' && method === 'GET') {
      const content = await db.collection('website_content').findOne({ key: 'main' })
      if (!content) {
        return handleCORS(NextResponse.json({
          hero: {
            title: 'INTREPIDUS LEONES',
            subtitle: 'TRIPURA MOTORCYCLE CLUB',
            tagline: 'Brotherhood • Freedom • Respect | Est. 2013'
          },
          about: {
            title: 'ABOUT ILTMC',
            subtitle: 'A brotherhood forged on the open road'
          },
          contact: {
            address: 'Agartala, Tripura, India',
            email: 'contact@iltmc.com'
          }
        }))
      }
      const { _id, key, updatedAt, ...publicContent } = content
      return handleCORS(NextResponse.json(publicContent))
    }

    // ==================== RANKS MANAGEMENT ====================
    
    // Update rank (admin)
    if (route.startsWith('/admin/ranks/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const rankId = path[2]
      const body = await request.json()
      if (body.minPoints !== undefined) body.minPoints = Math.max(0, round2(body.minPoints) || 0)
      cleanBadgeImage(body)
      await db.collection('ranks').updateOne({ id: rankId }, { $set: body })
      await recomputeAllRanks(db)
      return handleCORS(NextResponse.json({ message: 'Rank updated' }))
    }

    // Create rank (admin)
    if (route === '/admin/ranks' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const body = await request.json()
      cleanBadgeImage(body)
      const rank = { id: uuidv4(), ...body, minPoints: Math.max(0, round2(body.minPoints) || 0) }
      await db.collection('ranks').insertOne(rank)
      await recomputeAllRanks(db)
      return handleCORS(NextResponse.json(rank, { status: 201 }))
    }

    // Delete rank (admin)
    if (route.startsWith('/admin/ranks/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'super_admin') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const rankId = path[2]
      await db.collection('ranks').deleteOne({ id: rankId })
      return handleCORS(NextResponse.json({ message: 'Rank deleted' }))
    }

    // ==================== POSITIONS MANAGEMENT ====================
    
    // Update position (admin)
    if (route.startsWith('/admin/positions/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const positionId = path[2]
      const body = await request.json()
      cleanBadgeImage(body)
      await db.collection('positions').updateOne({ id: positionId }, { $set: body })
      return handleCORS(NextResponse.json({ message: 'Position updated' }))
    }

    // Create position (admin)
    if (route === '/admin/positions' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const body = await request.json()
      cleanBadgeImage(body)
      const position = { id: uuidv4(), ...body }
      await db.collection('positions').insertOne(position)
      return handleCORS(NextResponse.json(position, { status: 201 }))
    }

    // Delete position (admin)
    if (route.startsWith('/admin/positions/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'super_admin') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const positionId = path[2]
      await db.collection('positions').deleteOne({ id: positionId })
      return handleCORS(NextResponse.json({ message: 'Position deleted' }))
    }

    // ==================== CHAPTERS MANAGEMENT ====================
    
    // Update chapter (admin)
    if (route.startsWith('/admin/chapters/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const chapterId = path[2]
      const body = await request.json()
      await db.collection('chapters').updateOne({ id: chapterId }, { $set: body })
      return handleCORS(NextResponse.json({ message: 'Chapter updated' }))
    }

    // Create chapter (admin)
    if (route === '/admin/chapters' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const body = await request.json()
      const chapter = { id: uuidv4(), ...body, createdAt: new Date() }
      await db.collection('chapters').insertOne(chapter)
      return handleCORS(NextResponse.json(chapter, { status: 201 }))
    }

    // Delete chapter (admin)
    if (route.startsWith('/admin/chapters/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'super_admin') {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const chapterId = path[2]
      await db.collection('chapters').deleteOne({ id: chapterId })
      return handleCORS(NextResponse.json({ message: 'Chapter deleted' }))
    }


    // ==================== APPLICATION PERMANENT DELETE ====================
    if (route.startsWith('/admin/applications/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const appId = path[2]
      // Make sure documents are safely in the vault before the application disappears
      await syncVaultFromExisting(db)

      const direct = await db.collection('applications').findOne({ id: appId })
      if (direct) {
        await db.collection('applications').deleteOne({ id: appId })
        return handleCORS(NextResponse.json({ message: 'Application permanently deleted' }))
      }
      const member = await db.collection('members').findOne({ id: appId })
      if (member) {
        if (member.approvalStatus === 'approved') {
          return handleCORS(NextResponse.json({ error: 'This person is an approved member. Remove them from the Members tab instead.' }, { status: 400 }))
        }
        await db.collection('members').deleteOne({ id: appId })
        await db.collection('member_accounts').deleteOne({ $or: [{ id: member.accountId || appId }, { id: appId }] })
        return handleCORS(NextResponse.json({ message: 'Application permanently deleted' }))
      }
      return handleCORS(NextResponse.json({ error: 'Application not found' }, { status: 404 }))
    }

    // ==================== DOCUMENTS VAULT (admin) ====================
    if (route === '/admin/documents' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      await syncVaultFromExisting(db)
      const url = new URL(request.url)
      const type = url.searchParams.get('type')
      const q = (url.searchParams.get('q') || '').trim()
      const filter = {}
      if (type && VAULT_DOC_TYPES[type]) filter.docType = type
      if (q) {
        const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
        filter.$or = [{ applicantName: rx }, { email: rx }, { phone: rx }]
      }
      const docs = await db.collection('document_vault').find(filter).sort({ createdAt: -1 }).toArray()
      return handleCORS(NextResponse.json(docs.map(({ _id, storedName, ...d }) => d)))
    }

    if (route === '/admin/documents' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const body = await request.json()
      if (!body.applicantName || !VAULT_DOC_TYPES[body.docType] || !body.fileBase64) {
        return handleCORS(NextResponse.json({ error: 'Name, document type and file are required' }, { status: 400 }))
      }
      const doc = await saveVaultDocument(db, {
        docType: body.docType, base64: body.fileBase64, fileName: body.fileName,
        applicantName: body.applicantName, email: body.email, phone: body.phone,
        source: 'manual', sourceId: uuidv4(), force: true
      })
      if (!doc) return handleCORS(NextResponse.json({ error: 'Invalid file' }, { status: 400 }))
      const { _id, storedName, ...clean } = doc
      return handleCORS(NextResponse.json(clean, { status: 201 }))
    }

    if (route.startsWith('/admin/documents/') && route.endsWith('/file') && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const doc = await db.collection('document_vault').findOne({ id: path[2] })
      if (!doc) return handleCORS(NextResponse.json({ error: 'Document not found' }, { status: 404 }))
      let buf
      try {
        buf = await fsp.readFile(nodePath.join(VAULT_DIR, nodePath.basename(doc.storedName)))
      } catch (e) {
        return handleCORS(NextResponse.json({ error: 'File missing on server disk' }, { status: 404 }))
      }
      const download = new URL(request.url).searchParams.get('download') === '1'
      const safeName = (doc.fileName || doc.storedName).replace(/[^\w.\- ]/g, '_')
      return handleCORS(new NextResponse(buf, {
        status: 200,
        headers: {
          'Content-Type': doc.mimeType || 'application/octet-stream',
          'Content-Length': String(buf.length),
          'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
          'Cache-Control': 'private, no-store'
        }
      }))
    }

    if (route.startsWith('/admin/documents/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'super_admin') {
        return handleCORS(NextResponse.json({ error: 'Only the super admin can delete vault documents' }, { status: 403 }))
      }
      const doc = await db.collection('document_vault').findOne({ id: path[2] })
      if (!doc) return handleCORS(NextResponse.json({ error: 'Document not found' }, { status: 404 }))
      try { await fsp.unlink(nodePath.join(VAULT_DIR, nodePath.basename(doc.storedName))) } catch (e) {}
      await db.collection('document_vault').deleteOne({ id: doc.id })
      await db.collection('document_vault_removed').insertOne({ sourceId: doc.sourceId, docType: doc.docType, removedAt: new Date(), removedBy: user.id })
      return handleCORS(NextResponse.json({ message: 'Document deleted' }))
    }

    // ==================== ADMIN: MEMBER ROAD POINTS (every member's RP and all submitted records, editable) ====================
    if (route === '/admin/member-road-points' || route.startsWith('/admin/member-road-points/')) {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const bad = (msg, status = 400) => handleCORS(NextResponse.json({ error: msg }, { status }))
      const part = (i) => decodeURIComponent(path[i] || '')

      if (route === '/admin/member-road-points' && method === 'GET') {
        const members = await scorecardMembers(db)
        const ids = members.map(m => m.id)
        const [cards, subs, kms, claims, awards, exs] = await Promise.all([
          db.collection('rp_scorecards').aggregate([{ $match: { memberId: { $in: ids } } }, { $group: { _id: '$memberId', years: { $sum: 1 }, total: { $sum: '$total' }, last: { $max: '$year' } } }]).toArray(),
          db.collection('scorecard_submissions').aggregate([{ $match: { memberId: { $in: ids } } }, { $group: { _id: '$memberId', total: { $sum: 1 }, pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } } } }]).toArray(),
          db.collection('km_entries').aggregate([{ $match: { memberId: { $in: ids } } }, { $group: { _id: '$memberId', total: { $sum: 1 }, pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } }, km: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, '$km', 0] } } } }]).toArray(),
          db.collection('subscription_claims').aggregate([{ $match: { memberId: { $in: ids } } }, { $group: { _id: '$memberId', total: { $sum: 1 }, pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } } } }]).toArray(),
          db.collection('rp_awards').aggregate([{ $match: { memberId: { $in: ids } } }, { $group: { _id: '$memberId', total: { $sum: 1 }, points: { $sum: '$points' } } }]).toArray(),
          db.collection('subscription_exemptions').aggregate([{ $match: { memberId: { $in: ids } } }, { $group: { _id: '$memberId', total: { $sum: 1 }, pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } } } }]).toArray(),
        ])
        const byId = (rows) => Object.fromEntries(rows.map(({ _id, ...r }) => [_id, r]))
        const cardM = byId(cards), subM = byId(subs), kmM = byId(kms), claimM = byId(claims), awardM = byId(awards), exM = byId(exs)
        const rows = members.map(m => {
          const c = cardM[m.id] || {}, s = subM[m.id] || {}, k = kmM[m.id] || {}, cl = claimM[m.id] || {}, aw = awardM[m.id] || {}, ex = exM[m.id] || {}
          return {
            id: m.id, name: m.name || '', roadName: m.roadName || '', position: m.position || '', rank: m.rank || '',
            rankPoints: typeof m.rankPoints === 'number' ? m.rankPoints : 0,
            years: c.years || 0, scorecardTotal: round5(c.total || 0), lastYear: c.last || null,
            submissions: s.total || 0, pendingSubmissions: s.pending || 0,
            kmEntries: k.total || 0, pendingKm: k.pending || 0, approvedKm: Math.round((k.km || 0) * 10) / 10,
            claims: cl.total || 0, pendingClaims: cl.pending || 0,
            awards: aw.total || 0, awardPoints: round5(aw.points || 0),
            exemptions: ex.total || 0, pendingExemptions: ex.pending || 0,
            pendingTotal: (s.pending || 0) + (k.pending || 0) + (cl.pending || 0) + (ex.pending || 0),
            recordsTotal: (c.years || 0) + (s.total || 0) + (k.total || 0) + (cl.total || 0) + (aw.total || 0) + (ex.total || 0),
          }
        }).sort((a, b) => b.rankPoints - a.rankPoints || a.name.localeCompare(b.name))
        return handleCORS(NextResponse.json({
          members: rows, rules: await getScorecardRules(db), historicalRules: HISTORICAL_EVENT_RULES,
          summary: {
            members: rows.length,
            totalRP: round5(rows.reduce((sum, r) => sum + r.rankPoints, 0)),
            records: rows.reduce((sum, r) => sum + r.recordsTotal, 0),
            pending: rows.reduce((sum, r) => sum + r.pendingTotal, 0),
          },
        }))
      }

      // One member: totals plus every record they submitted (scorecards, km, claims, exemptions, awards, history)
      if (path[2] && !path[3] && method === 'GET') {
        const member = await db.collection('members').findOne({ id: part(2) })
        if (!member) return bad('Member not found', 404)
        const id = member.id
        const [cards, subs, kms, claims, exs, awards, history, rules, exYears] = await Promise.all([
          db.collection('rp_scorecards').find({ memberId: id }).sort({ year: -1 }).toArray(),
          db.collection('scorecard_submissions').find({ memberId: id }).sort({ year: -1 }).toArray(),
          db.collection('km_entries').find({ memberId: id }).sort({ date: -1, createdAt: -1 }).limit(300).toArray(),
          db.collection('subscription_claims').find({ memberId: id }).sort({ month: -1, createdAt: -1 }).limit(200).toArray(),
          db.collection('subscription_exemptions').find({ memberId: id }).sort({ createdAt: -1 }).limit(100).toArray(),
          db.collection('rp_awards').find({ memberId: id }).sort({ date: -1, createdAt: -1 }).limit(500).toArray(),
          db.collection('rank_points_history').find({ memberId: id }).sort({ appliedAt: -1 }).limit(200).toArray(),
          getScorecardRules(db),
          exemptionYearSet(db, id),
        ])
        const clean = (arr) => arr.map(({ _id, ...x }) => x)
        return handleCORS(NextResponse.json({
          member: {
            id, name: member.name || '', roadName: member.roadName || '', position: member.position || '', rank: member.rank || '',
            rankPoints: typeof member.rankPoints === 'number' ? member.rankPoints : 0,
            email: member.email || '', phone: member.phone || '',
          },
          rules, historicalRules: HISTORICAL_EVENT_RULES, exemptYears: [...exYears],
          scorecards: clean(cards), submissions: clean(subs), kmEntries: clean(kms), claims: clean(claims),
          exemptions: clean(exs), awards: clean(awards), history: clean(history),
        }))
      }

      // Edit a member's submitted yearly scorecard (recalculates, and updates RP if it was already approved)
      if (path[3] === 'submissions' && path[4] && method === 'PUT') {
        const sub = await db.collection('scorecard_submissions').findOne({ id: part(4), memberId: part(2) })
        if (!sub) return bad('Submission not found', 404)
        const member = await db.collection('members').findOne({ id: sub.memberId })
        if (!member) return bad('Member not found', 404)
        const year = Number(sub.year)
        if (!year || year < MIN_RIDE_YEAR || year > 2100) return bad(`Choose a valid ride year (${MIN_RIDE_YEAR} onwards)`)
        const b = await request.json().catch(() => ({}))
        const rules = await getScorecardRules(db)
        const input = normalizeScorecardInput(rules, year, b.counts, b.km, b.modes)
        const exempt = (await exemptionYearSet(db, member.id)).has(year)
        const existingCard = await db.collection('rp_scorecards').findOne({ memberId: member.id, year })
        const exemptEvents = sanitizeExemptEvents(rules, year, b.exemptEvents === undefined ? (sub.exemptEvents ?? existingCard?.exemptEvents ?? []) : b.exemptEvents)
        const calc = calcScorecard(rules, input.counts, input.km, year, exempt, input.historical ? input.modes : undefined, exemptEvents)
        let applied = null
        if (sub.status === 'approved') applied = await applyScorecard(db, member, year, b.counts, b.km, user.id, rules, b.modes, exemptEvents)
        const set = {
          counts: input.counts, km: input.km, total: calc.total,
          partsA: calc.partsA, partsB: calc.partsB, totalA: calc.totalA, totalB: calc.totalB, exempted: exempt, exemptEvents,
          updatedAt: new Date(), updatedBy: user.id, updatedByName: user.name || 'Admin',
        }
        if (input.historical) set.modes = input.modes
        await db.collection('scorecard_submissions').updateOne({ id: sub.id }, {
          $set: set, ...(input.historical ? {} : { $unset: { modes: '' } }),
        })
        const updated = await db.collection('scorecard_submissions').findOne({ id: sub.id })
        const { _id, ...cleanSub } = updated
        return handleCORS(NextResponse.json({
          message: `${year} record updated${applied ? ` — member total now ${applied.rankPoints} RP` : ''}${sub.status === 'pending' ? ' (still waiting for approval)' : ''}`,
          submission: cleanSub, rankPoints: applied ? applied.rankPoints : undefined, rank: applied ? applied.rank : undefined, delta: applied ? applied.delta : 0,
        }))
      }

      // Edit a pending club subscription payment claim
      if (path[3] === 'claims' && path[4] && method === 'PUT') {
        const cl = await db.collection('subscription_claims').findOne({ id: part(4), memberId: part(2) })
        if (!cl) return bad('Payment request not found', 404)
        if (cl.status !== 'pending') return bad('Only pending payment requests can be edited')
        const b = await request.json().catch(() => ({}))
        const month = String(b.month ?? cl.month).slice(0, 7)
        if (!isMonthStr(month)) return bad('Choose a valid month')
        const utr = String(b.utr ?? cl.utr ?? '').trim().toUpperCase()
        if (!/^[A-Z0-9-]{6,30}$/.test(utr)) return bad('Enter a valid UTR / transaction ID (6-30 letters or digits)')
        const paidOn = b.paidOn ? String(b.paidOn).slice(0, 10) : String(cl.paidOn || '').slice(0, 10)
        if (!isValidDateStr(paidOn)) return bad('Enter a valid payment date')
        if (paidOn > todayStr()) return bad('Payment date cannot be in the future')
        const amount = b.amount !== undefined && b.amount !== '' ? Math.max(0, Number(b.amount) || 0) : (Number(cl.amount) || 0)
        const dupUtr = await db.collection('subscription_claims').findOne({ id: { $ne: cl.id }, utr, memberId: { $ne: cl.memberId }, status: { $in: ['pending', 'approved'] } })
        if (dupUtr) return bad('This UTR ID is already used for another payment', 409)
        const dupMonth = await db.collection('subscription_claims').findOne({ id: { $ne: cl.id }, memberId: cl.memberId, month, status: 'pending' })
        if (dupMonth) return bad(`${month} already has another waiting payment request`, 409)
        await db.collection('subscription_claims').updateOne({ id: cl.id }, {
          $set: { month, utr, paidOn, amount, note: b.note !== undefined ? String(b.note).slice(0, 200) : (cl.note || ''), updatedAt: new Date(), updatedBy: user.id, updatedByName: user.name || 'Admin' },
        })
        const updated = await db.collection('subscription_claims').findOne({ id: cl.id })
        const { _id, ...cleanClaim } = updated
        return handleCORS(NextResponse.json({ message: `Payment request for ${month} updated`, claim: cleanClaim }))
      }

      return bad('Not found', 404)
    }

    // ==================== MANUAL KILOMETERS ====================
    const parseKm = (v) => {
      const n = Math.round(parseFloat(v) * 10) / 10
      return Number.isFinite(n) && n > 0 ? n : null
    }

    // Member: my entries
    if (route === '/member/km' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: user.id })
      if (!me) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const entries = await db.collection('km_entries').find({ memberId: me.id }).sort({ date: -1, createdAt: -1 }).toArray()
      return handleCORS(NextResponse.json(entries.map(({ _id, ...e }) => e)))
    }

    // Member: submit entry (needs admin approval)
    if (route === '/member/km' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: user.id })
      if (!me) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const body = await request.json()
      const km = parseKm(body.km)
      if (!km) return handleCORS(NextResponse.json({ error: 'Enter kilometers greater than 0' }, { status: 400 }))
      if (!isValidDateStr(body.date) || body.date > todayStr()) {
        return handleCORS(NextResponse.json({ error: 'Choose a valid date (not in the future)' }, { status: 400 }))
      }
      const entry = {
        id: uuidv4(), memberId: me.id, memberName: me.name, km, date: body.date,
        note: String(body.note || '').slice(0, 300),
        status: 'pending', source: 'member', createdAt: new Date()
      }
      await db.collection('km_entries').insertOne(entry)
      const { _id, ...clean } = entry
      return handleCORS(NextResponse.json(clean, { status: 201 }))
    }

    // Member: withdraw own pending entry
    if (route.startsWith('/member/km/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: user.id })
      const r = await db.collection('km_entries').deleteOne({ id: path[2], memberId: me?.id, status: 'pending' })
      if (!r.deletedCount) return handleCORS(NextResponse.json({ error: 'Only your pending entries can be withdrawn' }, { status: 400 }))
      return handleCORS(NextResponse.json({ message: 'Entry withdrawn' }))
    }

    // Leaderboard (members + admins)
    if (route === '/leaderboard/km' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const period = new URL(request.url).searchParams.get('period') || 'all'
      const match = { status: 'approved' }
      const now = todayStr()
      if (period === 'month') match.date = { $gte: now.slice(0, 7) + '-01' }
      else if (period === 'year') match.date = { $gte: now.slice(0, 4) + '-01-01' }
      const rows = await db.collection('km_entries').aggregate([
        { $match: match },
        { $group: { _id: '$memberId', totalKm: { $sum: '$km' }, entries: { $sum: 1 } } },
        { $sort: { totalKm: -1 } },
        { $limit: 100 }
      ]).toArray()
      const members = await db.collection('members').find({ id: { $in: rows.map(r => r._id) } }).project({ id: 1, name: 1, roadName: 1, chapter: 1 }).toArray()
      const byId = Object.fromEntries(members.map(m => [m.id, m]))
      let myId = null
      if (user.role === 'member') myId = (await db.collection('members').findOne({ accountId: user.id }))?.id
      const board = rows.map((r, i) => ({
        rank: i + 1, memberId: r._id,
        name: byId[r._id]?.name || 'Member', roadName: byId[r._id]?.roadName || '', chapter: byId[r._id]?.chapter || '',
        totalKm: Math.round(r.totalKm * 10) / 10, entries: r.entries, isMe: r._id === myId
      }))
      return handleCORS(NextResponse.json({ period, leaderboard: board }))
    }

    // Admin: members list for the "add km" dropdown
    if (route === '/admin/km/members' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const members = await db.collection('members')
        .find({ $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }] })
        .project({ id: 1, name: 1, roadName: 1 }).sort({ name: 1 }).toArray()
      return handleCORS(NextResponse.json(members.map(({ _id, ...m }) => m)))
    }

    // Admin: list entries
    if (route === '/admin/km' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const status = new URL(request.url).searchParams.get('status')
      const filter = ['pending', 'approved', 'rejected'].includes(status) ? { status } : {}
      const entries = await db.collection('km_entries').find(filter).sort({ createdAt: -1 }).limit(500).toArray()
      const pendingCount = await db.collection('km_entries').countDocuments({ status: 'pending' })
      const members = await db.collection('members').find({ id: { $in: entries.map(e => e.memberId) } }).project({ id: 1, name: 1, roadName: 1 }).toArray()
      const byId = Object.fromEntries(members.map(m => [m.id, m]))
      return handleCORS(NextResponse.json({
        pendingCount,
        entries: entries.map(({ _id, ...e }) => ({ ...e, memberName: byId[e.memberId]?.name || e.memberName, roadName: byId[e.memberId]?.roadName || '' }))
      }))
    }

    // Admin: add entry for a member (auto-approved)
    if (route === '/admin/km' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const body = await request.json()
      const member = await db.collection('members').findOne({ id: body.memberId })
      if (!member) return handleCORS(NextResponse.json({ error: 'Select a member' }, { status: 400 }))
      const km = parseKm(body.km)
      if (!km) return handleCORS(NextResponse.json({ error: 'Enter kilometers greater than 0' }, { status: 400 }))
      if (!isValidDateStr(body.date)) return handleCORS(NextResponse.json({ error: 'Choose a valid date' }, { status: 400 }))
      const entry = {
        id: uuidv4(), memberId: member.id, memberName: member.name, km, date: body.date,
        note: String(body.note || '').slice(0, 300),
        status: 'approved', source: 'admin', addedBy: user.id, reviewedBy: user.id, reviewedAt: new Date(), createdAt: new Date()
      }
      await db.collection('km_entries').insertOne(entry)
      const { _id, ...clean } = entry
      return handleCORS(NextResponse.json(clean, { status: 201 }))
    }

    // Admin: edit / approve / reject
    if (route.startsWith('/admin/km/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const body = await request.json()
      const existing = await db.collection('km_entries').findOne({ id: path[2] })
      if (!existing) return handleCORS(NextResponse.json({ error: 'Entry not found' }, { status: 404 }))
      const set = { updatedAt: new Date(), updatedBy: user.id }
      if (body.km !== undefined) {
        const km = parseKm(body.km)
        if (!km) return handleCORS(NextResponse.json({ error: 'Enter kilometers greater than 0' }, { status: 400 }))
        set.km = km
      }
      if (body.date !== undefined) {
        if (!isValidDateStr(body.date)) return handleCORS(NextResponse.json({ error: 'Choose a valid date' }, { status: 400 }))
        set.date = body.date
      }
      if (body.note !== undefined) set.note = String(body.note).slice(0, 300)
      if (body.memberId && body.memberId !== existing.memberId) {
        const m = await db.collection('members').findOne({ id: body.memberId })
        if (!m) return handleCORS(NextResponse.json({ error: 'Member not found' }, { status: 400 }))
        set.memberId = m.id
        set.memberName = m.name
      }
      if (body.status !== undefined) {
        if (!['pending', 'approved', 'rejected'].includes(body.status)) return handleCORS(NextResponse.json({ error: 'Invalid status' }, { status: 400 }))
        set.status = body.status
        set.reviewedBy = user.id
        set.reviewedAt = new Date()
      }
      await db.collection('km_entries').updateOne({ id: path[2] }, { $set: set })
      return handleCORS(NextResponse.json({ message: 'Entry updated' }))
    }

    // Admin: delete entry
    if (route.startsWith('/admin/km/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      await db.collection('km_entries').deleteOne({ id: path[2] })
      return handleCORS(NextResponse.json({ message: 'Entry deleted' }))
    }


    // ==================== RP SHEET: set which upload shows on profile / read sheet ====================
    if (route.startsWith('/member/ride-excel/') && method === 'PUT') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: user.id })
      const body = await request.json()
      const upload = await db.collection('ride_uploads').findOne({ id: path[2], memberId: me?.id || user.id }, { projection: { id: 1 } })
      if (!upload) return handleCORS(NextResponse.json({ error: 'Upload not found' }, { status: 404 }))
      if (body.showOnProfile) await db.collection('ride_uploads').updateMany({ memberId: me?.id || user.id }, { $set: { showOnProfile: false } })
      await db.collection('ride_uploads').updateOne({ id: path[2] }, { $set: { showOnProfile: !!body.showOnProfile } })
      return handleCORS(NextResponse.json({ message: 'Updated' }))
    }

    if (route.startsWith('/member/ride-excel/') && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: user.id })
      const r = await db.collection('ride_uploads').deleteOne({ id: path[2], memberId: me?.id || user.id })
      if (!r.deletedCount) return handleCORS(NextResponse.json({ error: 'Upload not found' }, { status: 404 }))
      return handleCORS(NextResponse.json({ message: 'Upload removed' }))
    }

    // Read a member's profile RP sheet (Excel/CSV) as table data - logged-in members & admins only
    if (route.startsWith('/members/') && route.endsWith('/rp-sheet') && method === 'GET') {
      const viewer = await authenticateRequest(request)
      if (!viewer || !['member', 'admin', 'super_admin'].includes(viewer.role)) {
        return handleCORS(NextResponse.json({ error: 'Login required' }, { status: 401 }))
      }
      const upload = await db.collection('ride_uploads').findOne({ memberId: path[1], showOnProfile: true })
      if (!upload) return handleCORS(NextResponse.json({ error: 'No sheet uploaded' }, { status: 404 }))
      const buf = Buffer.from(upload.fileData || '', 'base64')
      if (new URL(request.url).searchParams.get('download') === '1') {
        const safe = String(upload.fileName).replace(/[^\w.\- ]/g, '_')
        return handleCORS(new NextResponse(buf, { status: 200, headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${safe}"`,
          'Cache-Control': 'private, no-store'
        } }))
      }
      try {
        const wb = XLSX.read(buf, { type: 'buffer' })
        const sheets = wb.SheetNames.slice(0, 5).map((name) => {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false })
          return { name, rows: rows.slice(0, 300).map(r => r.slice(0, 20).map(c => String(c).slice(0, 200))), truncated: rows.length > 300 }
        })
        return handleCORS(NextResponse.json({ fileName: upload.fileName, uploadedAt: upload.uploadedAt, sheets }))
      } catch (e) {
        return handleCORS(NextResponse.json({ error: 'Could not read this file. Try downloading it instead.' }, { status: 422 }))
      }
    }

    // ==================== WEEKEND RIDES ====================
    // Who is calling? returns { role: 'admin'|'member', member?, canCreate }
    const weekendActor = async () => {
      const u = await authenticateRequest(request)
      if (!u) return null
      if (['super_admin', 'admin'].includes(u.role)) return { user: u, role: 'admin', canCreate: true }
      if (u.role === 'member') {
        const member = await db.collection('members').findOne({ accountId: u.id })
        if (!member || (member.approvalStatus && member.approvalStatus !== 'approved')) return null
        return { user: u, role: 'member', member, canCreate: isCoordinator(member) }
      }
      return null
    }
    const cleanRideInput = (b) => {
      const out = {}
      if (b.title !== undefined) out.title = String(b.title).trim().slice(0, 120)
      if (b.description !== undefined) out.description = String(b.description).slice(0, 1000)
      if (b.date !== undefined) out.date = b.date
      if (b.time !== undefined) out.time = String(b.time).slice(0, 10)
      if (b.meetingPoint !== undefined) out.meetingPoint = String(b.meetingPoint).slice(0, 200)
      if (b.destination !== undefined) out.destination = String(b.destination).slice(0, 200)
      if (b.distanceKm !== undefined) out.distanceKm = Math.max(0, parseFloat(b.distanceKm) || 0)
      if (b.maxRiders !== undefined) out.maxRiders = Math.max(0, parseInt(b.maxRiders) || 0)
      return out
    }

    if (route === '/weekend-rides' && method === 'GET') {
      const actor = await weekendActor()
      if (!actor) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const rides = await db.collection('weekend_rides').find({}).sort({ date: -1, createdAt: -1 }).limit(200).toArray()
      const myId = actor.member?.id
      const out = rides.map(({ _id, ...r }) => {
        const participants = r.participants || []
        const attended = new Set(r.attendedIds || [])
        return {
          ...r,
          participantCount: participants.length,
          attendedCount: attended.size,
          attendanceMarked: !!r.attendanceMarkedAt,
          joined: !!myId && participants.some(p => p.memberId === myId),
          attendedByMe: !!myId && attended.has(myId),
          canManage: actor.role === 'admin' || r.createdById === actor.user.id,
          participants: participants.map(p => {
            const base = actor.role === 'admin' ? p : { memberId: p.memberId, name: p.name, roadName: p.roadName, joinedAt: p.joinedAt }
            return { ...base, attended: attended.has(p.memberId) }
          })
        }
      })
      return handleCORS(NextResponse.json({ canCreate: actor.canCreate, role: actor.role, rides: out }))
    }

    if (route === '/weekend-rides' && method === 'POST') {
      const actor = await weekendActor()
      if (!actor) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      if (!actor.canCreate) return handleCORS(NextResponse.json({ error: 'Only admins and Ride Coordinators can create rides' }, { status: 403 }))
      const input = cleanRideInput(await request.json())
      if (!input.title || !isValidDateStr(input.date) || !input.meetingPoint) {
        return handleCORS(NextResponse.json({ error: 'Title, date and meeting point are required' }, { status: 400 }))
      }
      const ride = {
        id: uuidv4(), distanceKm: 0, maxRiders: 0, time: '', description: '', destination: '', ...input,
        status: 'open', participants: [],
        createdById: actor.user.id,
        createdByName: actor.role === 'admin' ? (actor.user.name || 'Admin') : actor.member.name,
        createdByRole: actor.role === 'admin' ? 'Admin' : 'Ride Coordinator',
        createdAt: new Date()
      }
      await db.collection('weekend_rides').insertOne(ride)
      const { _id, ...clean } = ride
      return handleCORS(NextResponse.json(clean, { status: 201 }))
    }

    if (route.startsWith('/weekend-rides/') && route.endsWith('/join') && method === 'POST') {
      const actor = await weekendActor()
      if (!actor || actor.role !== 'member') return handleCORS(NextResponse.json({ error: 'Only members can join rides' }, { status: 401 }))
      const ride = await db.collection('weekend_rides').findOne({ id: path[1] })
      if (!ride) return handleCORS(NextResponse.json({ error: 'Ride not found' }, { status: 404 }))
      if (ride.status !== 'open') return handleCORS(NextResponse.json({ error: 'This ride is not open for joining' }, { status: 400 }))
      if (ride.date < todayStr()) return handleCORS(NextResponse.json({ error: 'This ride date has passed' }, { status: 400 }))
      const m = actor.member
      const filter = { id: ride.id, 'participants.memberId': { $ne: m.id } }
      if (ride.maxRiders > 0) filter[`participants.${ride.maxRiders - 1}`] = { $exists: false }
      const r = await db.collection('weekend_rides').updateOne(filter, {
        $push: { participants: { memberId: m.id, name: m.name, roadName: m.roadName || '', phone: m.phone || '', joinedAt: new Date() } }
      })
      if (!r.modifiedCount) {
        const joined = (ride.participants || []).some(p => p.memberId === m.id)
        return handleCORS(NextResponse.json({ error: joined ? 'You already joined this ride' : 'This ride is full' }, { status: 400 }))
      }
      return handleCORS(NextResponse.json({ message: 'You joined the ride!' }))
    }

    if (route.startsWith('/weekend-rides/') && route.endsWith('/leave') && method === 'POST') {
      const actor = await weekendActor()
      if (!actor || actor.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const ride = await db.collection('weekend_rides').findOne({ id: path[1] })
      await db.collection('weekend_rides').updateOne({ id: path[1] }, { $pull: { participants: { memberId: actor.member.id }, attendedIds: actor.member.id } })
      const aw = await db.collection('rp_awards').findOne({ sessionId: `weekend:${path[1]}`, memberId: actor.member.id, kind: 'award' })
      if (aw) await removeRoadAward(db, aw, actor.user.id)
      if (ride?.attendedIds?.includes(actor.member.id)) {
        await syncRideKm(db, await db.collection('weekend_rides').findOne({ id: path[1] }))
      }
      return handleCORS(NextResponse.json({ message: 'You left the ride' }))
    }

    if (route.startsWith('/weekend-rides/') && path.length === 2 && method === 'PUT') {
      const actor = await weekendActor()
      if (!actor) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const ride = await db.collection('weekend_rides').findOne({ id: path[1] })
      if (!ride) return handleCORS(NextResponse.json({ error: 'Ride not found' }, { status: 404 }))
      if (actor.role !== 'admin' && ride.createdById !== actor.user.id) {
        return handleCORS(NextResponse.json({ error: 'You can only manage rides you created' }, { status: 403 }))
      }
      const body = await request.json()
      const set = cleanRideInput(body)
      if (set.date !== undefined && !isValidDateStr(set.date)) return handleCORS(NextResponse.json({ error: 'Invalid date' }, { status: 400 }))
      if (set.title !== undefined && !set.title) return handleCORS(NextResponse.json({ error: 'Title is required' }, { status: 400 }))
      if (body.status !== undefined) {
        if (!['open', 'cancelled', 'completed'].includes(body.status)) return handleCORS(NextResponse.json({ error: 'Invalid status' }, { status: 400 }))
        set.status = body.status
      }
      set.updatedAt = new Date()
      await db.collection('weekend_rides').updateOne({ id: ride.id }, { $set: set })
      const awardSet = {}
      if (set.title !== undefined) awardSet.eventTitle = set.title
      if (set.date !== undefined) awardSet.date = set.date
      if (Object.keys(awardSet).length) {
        await db.collection('rp_awards').updateMany({ sessionId: `weekend:${ride.id}`, kind: 'award' }, { $set: awardSet })
      }
      if ((ride.attendedIds || []).length) {
        await syncRideKm(db, await db.collection('weekend_rides').findOne({ id: ride.id }))
      }
      return handleCORS(NextResponse.json({ message: 'Ride updated' }))
    }

    if (route.startsWith('/weekend-rides/') && path.length === 2 && method === 'DELETE') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Only admins can delete ride records' }, { status: 403 }))
      const awards = await db.collection('rp_awards').find({ sessionId: `weekend:${path[1]}`, kind: 'award' }).toArray()
      for (const aw of awards) await removeRoadAward(db, aw, user.id)
      await db.collection('weekend_rides').deleteOne({ id: path[1] })
      await db.collection('km_entries').deleteMany({ rideId: path[1], source: 'weekend_ride' })
      return handleCORS(NextResponse.json({ message: 'Ride record deleted' }))
    }


    // ==================== ATTENDANCE (weekend rides) ====================
    if (route.startsWith('/weekend-rides/') && route.endsWith('/attendance') && method === 'POST') {
      const actor = await weekendActor()
      if (!actor) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const ride = await db.collection('weekend_rides').findOne({ id: path[1] })
      if (!ride) return handleCORS(NextResponse.json({ error: 'Ride not found' }, { status: 404 }))
      if (actor.role !== 'admin' && ride.createdById !== actor.user.id) {
        return handleCORS(NextResponse.json({ error: 'Only the ride organiser or an admin can mark attendance' }, { status: 403 }))
      }
      if (ride.status === 'cancelled') return handleCORS(NextResponse.json({ error: 'This ride was cancelled' }, { status: 400 }))
      if (ride.date > todayStr()) return handleCORS(NextResponse.json({ error: 'Attendance can be marked on or after the ride date' }, { status: 400 }))
      const body = await request.json()
      const allowed = new Set((ride.participants || []).map(p => p.memberId))
      const attendedIds = [...new Set((body.memberIds || []).filter(id => allowed.has(id)))]
      await db.collection('weekend_rides').updateOne({ id: ride.id }, {
        $set: { attendedIds, attendanceMarkedAt: new Date(), attendanceMarkedBy: actor.user.id, status: 'completed' }
      })
      const updated = await db.collection('weekend_rides').findOne({ id: ride.id })
      await syncRideKm(db, updated)
      // ILT Charity / Club Rides RP: 0.5 per attended ride, pending until the minimum (3) is reached, max 10 per year
      const sessionId = `weekend:${ride.id}`
      const category = await db.collection('rp_categories').findOne({ key: 'ilt_charity' })
      let rpAwarded = 0, rpPending = 0
      if (category) {
        const prevAttended = new Set(ride.attendedIds || [])
        const nextAttended = new Set(attendedIds)
        for (const memberId of prevAttended) {
          if (nextAttended.has(memberId)) continue
          const aw = await db.collection('rp_awards').findOne({ sessionId, memberId, kind: 'award' })
          if (aw) await removeRoadAward(db, aw, actor.user.id)
        }
        const addedIds = attendedIds.filter(id => !prevAttended.has(id))
        const addedMembers = await db.collection('members').find({ id: { $in: addedIds } }).toArray()
        for (const m of addedMembers) {
          const r = await awardRoadPoints(db, { member: m, category, date: ride.date, sessionId, eventTitle: ride.title, source: 'weekend_ride', adminId: actor.user.id })
          if (r.pointsApplied > 0) rpAwarded++
          else if (r.pendingMinimum) rpPending++
        }
      }
      const minRequired = Number(category?.minRequired || 0)
      const rpNote = !category ? '' : rpAwarded ? `, ${rpAwarded} got ILT Charity ride RP` : rpPending ? `, ${rpPending} pending the ${minRequired}-ride minimum` : ''
      return handleCORS(NextResponse.json({
        message: `Attendance saved: ${attendedIds.length} rider(s)${rpNote}`,
        credited: ride.distanceKm > 0 ? attendedIds.length : 0, kmEach: ride.distanceKm || 0, rpAwarded, rpPending
      }))
    }

    // ==================== BADGE IMAGES ====================
    if (route === '/admin/badge-image' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const body = await request.json()
      const raw = String(body.fileBase64 || '').replace(/^data:[^,]+,/, '')
      const buf = Buffer.from(raw, 'base64')
      if (!buf.length || buf.length > 1_500_000) return handleCORS(NextResponse.json({ error: 'Image must be under 1.5 MB' }, { status: 400 }))
      const { ext } = detectFileType(buf, '')
      if (!['png', 'jpg', 'webp', 'gif'].includes(ext)) return handleCORS(NextResponse.json({ error: 'Please upload a PNG, JPG, WebP or GIF image' }, { status: 400 }))
      await fsp.mkdir(BADGE_DIR, { recursive: true })
      const name = `${uuidv4()}.${ext}`
      await fsp.writeFile(nodePath.join(BADGE_DIR, name), buf)
      return handleCORS(NextResponse.json({ url: `/api/badges/${name}` }, { status: 201 }))
    }

    if (route.startsWith('/badges/') && method === 'GET') {
      const file = nodePath.basename(path[1] || '')
      if (!/^[a-f0-9-]+\.(png|jpg|webp|gif)$/.test(file)) return handleCORS(NextResponse.json({ error: 'Not found' }, { status: 404 }))
      try {
        const buf = await fsp.readFile(nodePath.join(BADGE_DIR, file))
        const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[file.split('.').pop()]
        return handleCORS(new NextResponse(buf, { status: 200, headers: { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } }))
      } catch (e) {
        return handleCORS(NextResponse.json({ error: 'Not found' }, { status: 404 }))
      }
    }

    // ==================== BULK RANK POINTS (admin) ====================
    if (route === '/admin/rank-points/template' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const wb = XLSX.utils.book_new()
      const ws = XLSX.utils.aoa_to_sheet([['Name', 'Total Accumulated RP', 'Year'], ['Full Name Of Member', 99.04, 2026]])
      ws['!cols'] = [{ wch: 28 }, { wch: 22 }, { wch: 10 }]
      XLSX.utils.book_append_sheet(wb, ws, 'RP Master List')
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
      return handleCORS(new NextResponse(buf, { status: 200, headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="iltmc-rank-points-template.xlsx"'
      } }))
    }

    if (route === '/admin/rank-points/preview' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const body = await request.json()
      const mode = body.mode === 'individual' ? 'individual' : 'master'
      const wantedYear = body.year ? String(body.year) : ''
      const files = Array.isArray(body.files) ? body.files.slice(0, 60) : []
      if (!files.length) return handleCORS(NextResponse.json({ error: 'Choose at least one file' }, { status: 400 }))

      const members = await db.collection('members').find({}).project({ id: 1, name: 1, rank: 1, rankPoints: 1, approvalStatus: 1 }).toArray()
      const ranks = await db.collection('ranks').find({}).toArray()
      const candidatesList = members.map(m => ({ id: m.id, name: m.name }))
      const rows = []
      const years = new Set()
      const problems = []

      for (const f of files) {
        try {
          if (!/\.(xlsx|xls|csv)$/i.test(f.fileName || '')) throw new Error('Only .xlsx, .xls or .csv files')
          const buf = Buffer.from(String(f.fileData || ''), 'base64')
          if (!buf.length || buf.length > 8_000_000) throw new Error('File is empty or too large')
          const wb = XLSX.read(buf, { type: 'buffer' })
          let found = []
          if (mode === 'master') {
            found = parseMasterList(wb, wantedYear).map(r => ({ ...r, source: f.fileName }))
          } else {
            const fileLabel = String(f.fileName).replace(/\.(xlsx|xls|csv)$/i, '').replace(/[_-]+/g, ' ')
              .replace(/\b(rp|sheet|points|tracker|road|ilt|expired)\b/gi, ' ').replace(/\s+/g, ' ').trim()
            for (const tab of wb.SheetNames) {
              const blocks = extractYearBlocks(sheetRows(wb.Sheets[tab]))
              blocks.forEach(b => years.add(String(b.startYear)))
              const block = pickYearBlock(blocks, wantedYear)
              if (!block) continue
              const generic = /^(sheet\s*\d*|rank details|rp|summary)$/i.test(tab.trim())
              found.push({ name: generic ? fileLabel : tab, points: block.points, label: block.label, source: `${f.fileName} › ${tab}`, fileLabel })
            }
            if (!found.length) throw new Error(wantedYear ? `No "Total Accumulated RP" found for ride year ${wantedYear}` : 'No "RIDE YEAR ... Total Accumulated RP" block found')
          }
          for (const r of found) {
            let m = matchMember(members, r.name)
            if (m.type === 'none' && r.fileLabel) m = matchMember(members, r.fileLabel)
            const pts = round2(r.points)
            rows.push({
              source: r.source, name: r.name, label: r.label || '', points: pts,
              matchType: m.type,
              memberId: m.member?.id || '', memberName: m.member?.name || '',
              currentPoints: typeof m.member?.rankPoints === 'number' ? m.member.rankPoints : 0,
              currentRank: m.member?.rank || '',
              newRank: pickRank(ranks, pts)?.name || ''
            })
          }
        } catch (e) {
          problems.push({ file: f.fileName, error: e.message })
        }
      }
      return handleCORS(NextResponse.json({ mode, rows, problems, years: [...years].sort(), members: candidatesList }))
    }

    if (route === '/admin/rank-points/apply' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const body = await request.json()
      const rideYear = String(body.rideYear || '').slice(0, 60)
      const ranks = await db.collection('ranks').find({}).toArray()
      let updated = 0
      const changes = []
      const seen = new Set()
      for (const r of (Array.isArray(body.rows) ? body.rows.slice(0, 500) : [])) {
        const pts = toNumber(r.points)
        if (!r.memberId || pts === null || pts < 0 || seen.has(r.memberId)) continue
        const member = await db.collection('members').findOne({ id: r.memberId })
        if (!member) continue
        seen.add(r.memberId)
        const points = round2(pts)
        const rank = pickRank(ranks, points)
        const set = { rankPoints: points, rankPointsYear: rideYear, rankPointsUpdatedAt: new Date() }
        if (rank) set.rank = rank.name
        await db.collection('members').updateOne({ id: member.id }, { $set: set })
        await db.collection('rank_points_history').insertOne({
          id: uuidv4(), memberId: member.id, memberName: member.name, points, rideYear,
          previousPoints: typeof member.rankPoints === 'number' ? member.rankPoints : null,
          previousRank: member.rank || '',
          rank: rank?.name || member.rank || '', source: String(r.source || '').slice(0, 200),
          appliedBy: user.id, appliedAt: new Date()
        })
        updated++
        changes.push({ name: member.name, points, rank: rank?.name || '' })
      }
      return handleCORS(NextResponse.json({ message: `Updated ${updated} member(s)`, updated, changes }))
    }


    // ==================== SHEETS AUTO-SYNC (read each member's Google Sheet link) ====================
    if (route === '/admin/rank-points/sync-preview' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const body = await request.json()
      const wantedYear = body.year ? String(body.year) : ''
      const ranks = await db.collection('ranks').find({}).toArray()
      const all = await db.collection('members').find({ rankPointsLink: { $exists: true, $nin: ['', null] } })
        .project({ id: 1, name: 1, rank: 1, rankPoints: 1, rankPointsLink: 1 }).limit(150).toArray()
      const totalMembers = await db.collection('members').countDocuments({})
      const rows = []
      const problems = []
      const years = new Set()

      const fetchOne = async (m) => {
        const idMatch = String(m.rankPointsLink).match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)/)
        if (!idMatch) throw new Error('Link is not a Google Sheets link')
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 20000)
        let buf
        try {
          const res = await fetch(`https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=xlsx`, { signal: ctrl.signal, redirect: 'follow' })
          if (!res.ok) throw new Error('Sheet is private - ask the member to share it as "Anyone with the link can view"')
          buf = Buffer.from(await res.arrayBuffer())
        } catch (e) {
          if (e.name === 'AbortError') throw new Error('Google took too long to respond')
          throw e
        } finally { clearTimeout(timer) }
        if (buf.length > 10_000_000) throw new Error('Sheet is too large')
        if (!(buf[0] === 0x50 && buf[1] === 0x4B)) throw new Error('Sheet is private - ask the member to share it as "Anyone with the link can view"')
        const wb = XLSX.read(buf, { type: 'buffer' })
        const blocks = []
        for (const tab of wb.SheetNames) blocks.push(...extractYearBlocks(sheetRows(wb.Sheets[tab])))
        blocks.forEach(b => years.add(String(b.startYear)))
        const block = pickYearBlock(blocks, wantedYear)
        if (!block) throw new Error(wantedYear ? `No "Total Accumulated RP" found for ride year ${wantedYear}` : 'No "RIDE YEAR ... Total Accumulated RP" block found')
        return block
      }

      for (let i = 0; i < all.length; i += 6) {
        await Promise.all(all.slice(i, i + 6).map(async (m) => {
          try {
            const block = await fetchOne(m)
            rows.push({
              source: 'Google Sheet link', name: m.name, label: block.label, points: block.points,
              matchType: 'exact', memberId: m.id, memberName: m.name,
              currentPoints: typeof m.rankPoints === 'number' ? m.rankPoints : 0, currentRank: m.rank || '',
              newRank: pickRank(ranks, block.points)?.name || ''
            })
          } catch (e) {
            problems.push({ file: m.name, error: e.message })
          }
        }))
      }
      rows.sort((a, b) => a.name.localeCompare(b.name))
      return handleCORS(NextResponse.json({
        mode: 'sync', rows, problems, years: [...years].sort(), members: [],
        withLink: all.length, withoutLink: Math.max(0, totalMembers - all.length)
      }))
    }

    // ==================== MEMBER POINTS HISTORY ====================
    if (route === '/member/points-history' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: user.id })
      if (!me) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const ranks = await db.collection('ranks').find({}).toArray()
      const rankByName = Object.fromEntries(ranks.map(r => [r.name, r]))
      const asc = await db.collection('rank_points_history').find({ memberId: me.id }).sort({ appliedAt: 1 }).toArray()
      const history = asc.map((h, i) => {
        const prevPts = h.previousPoints ?? (i > 0 ? asc[i - 1].points : null)
        const prevRank = h.previousRank ?? (i > 0 ? asc[i - 1].rank : null)
        const a = rankByName[h.rank]?.minPoints, b = rankByName[prevRank]?.minPoints
        return {
          id: h.id, rideYear: h.rideYear, points: h.points, previousPoints: prevPts,
          change: prevPts === null || prevPts === undefined ? null : round2(h.points - prevPts),
          rank: h.rank, previousRank: prevRank || '',
          rankChanged: !!prevRank && prevRank !== h.rank,
          rankDirection: !prevRank || prevRank === h.rank || a === undefined || b === undefined ? 'same' : (a > b ? 'up' : 'down'),
          rankBadge: rankByName[h.rank]?.badge || '', rankBadgeImage: rankByName[h.rank]?.badgeImage || '',
          date: h.appliedAt
        }
      }).reverse()
      const cur = rankByName[me.rank]
      return handleCORS(NextResponse.json({
        currentPoints: typeof me.rankPoints === 'number' ? me.rankPoints : 0,
        currentRank: me.rank || '', rankBadge: cur?.badge || '', rankBadgeImage: cur?.badgeImage || '',
        history
      }))
    }


    // ==================== ROAD POINTS (admin) ====================
    if (route.startsWith('/admin/rp/') || route.startsWith('/admin/attendance-sessions') || (route.startsWith('/admin/events/') && (route.endsWith('/award') || route.endsWith('/awards'))) || route === '/admin/rank-points/reminder') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const categoryByKey = async (key) => db.collection('rp_categories').findOne({ key })

      // --- categories ---
      if (route === '/admin/rp/categories' && method === 'GET') {
        const cats = await db.collection('rp_categories').find({}).toArray()
        const order = RP_DEFAULT_CATEGORIES.map(c => c.key)
        cats.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
        return handleCORS(NextResponse.json(cats.map(({ _id, ...c }) => c)))
      }
      if (route.startsWith('/admin/rp/categories/') && method === 'PUT') {
        const b = await request.json()
        const set = {}
        if (b.name !== undefined) set.name = String(b.name).slice(0, 80)
        for (const k of ['points', 'maxPerYear', 'minRequired']) if (b[k] !== undefined) set[k] = Math.max(0, round2(b[k]) || 0)
        if (b.penalty !== undefined) set.penalty = -Math.abs(round2(b.penalty) || 0)
        const before = await db.collection('rp_categories').findOne({ id: path[3] })
        await db.collection('rp_categories').updateOne({ id: path[3] }, { $set: set })
        const updated = await db.collection('rp_categories').findOne({ id: path[3] })
        const rulesChanged = ['points', 'maxPerYear', 'minRequired'].some(k => b[k] !== undefined)
        if (updated && rulesChanged && (hasMinimumAttendance(before) || hasMinimumAttendance(updated))) {
          const groups = await db.collection('rp_awards').aggregate([
            { $match: { categoryKey: updated.key, kind: 'award' } },
            { $group: { _id: { memberId: '$memberId', rideYear: '$rideYear' } } }
          ]).toArray()
          for (const g of groups) {
            await reconcileCategoryAwards(db, { memberId: g._id.memberId, category: updated, rideYear: g._id.rideYear, adminId: user.id, source: 'category-rule-change' })
          }
        }
        return handleCORS(NextResponse.json({ message: 'Saved' }))
      }

      // --- awards ledger ---
      if (route === '/admin/rp/awards' && method === 'GET') {
        const sp = new URL(request.url).searchParams
        const year = parseInt(sp.get('year'))
        const memberId = sp.get('memberId')
        const filter = { ...(year ? { rideYear: year } : {}), ...(memberId ? { memberId } : {}) }
        const awards = await db.collection('rp_awards').find(filter).sort({ createdAt: -1 }).limit(300).toArray()
        return handleCORS(NextResponse.json(awards.map(({ _id, ...a }) => a)))
      }
      if (route.startsWith('/admin/rp/awards/') && method === 'DELETE') {
        const award = await db.collection('rp_awards').findOne({ id: path[3] })
        if (!award) return handleCORS(NextResponse.json({ error: 'Award not found' }, { status: 404 }))
        await removeRoadAward(db, award, user.id)
        return handleCORS(NextResponse.json({ message: 'Award removed and points reversed' }))
      }

      // --- single member road points award (no event needed) ---
      if (route === '/admin/rp/award' && method === 'POST') {
        const b = await request.json().catch(() => ({}))
        const member = b.memberId ? await db.collection('members').findOne({ id: b.memberId }) : null
        if (!member) return handleCORS(NextResponse.json({ error: 'Member not found' }, { status: 404 }))
        const category = await categoryByKey(b.categoryKey)
        if (!category) return handleCORS(NextResponse.json({ error: 'Choose a points type' }, { status: 400 }))
        let units
        if (category.perUnit) {
          const km = Math.min(Math.max(Number(b.km) || 0, 0), 200000)
          if (km <= 0) return handleCORS(NextResponse.json({ error: 'Enter the ride distance in km' }, { status: 400 }))
          units = km / 5000
        } else {
          units = Math.max(1, Math.min(Math.floor(Number(b.units) || 1), 100))
        }
        // Non-distance types: each "time" is one attendance/event and counts separately against the yearly limit
        const times = category.perUnit ? 1 : units
        const dateStr = isValidDateStr(String(b.date || '').slice(0, 10)) ? String(b.date).slice(0, 10) : todayStr()
        let added = 0, totalApplied = 0, pending = 0, skipped = null, maxed = false, usedAfter = null
        for (let i = 0; i < times; i++) {
          const r = await awardRoadPoints(db, { member, category, date: dateStr, units: category.perUnit ? units : 1, source: 'manual', adminId: user.id })
          if (r.skipped) {
            skipped = r.skipped
            if (r.skipped === 'yearly limit reached') { maxed = true; usedAfter = r.used }
            break
          }
          added++
          totalApplied = round2(totalApplied + (r.pointsApplied || 0))
          if (r.pendingMinimum) pending++
          if (r.capped) maxed = true
        }
        if (!usedAfter && !category.perUnit) {
          usedAfter = await db.collection('rp_awards').countDocuments({ memberId: member.id, categoryKey: category.key, rideYear: Number(dateStr.slice(0, 4)), kind: 'award' })
        }
        let msg
        if (added === 0 && maxed) msg = `${category.name}: yearly limit reached (${usedAfter} of ${category.maxPerYear} already counted this ride year)`
        else if (added === 0 && skipped === 'subscription frozen') msg = `Skipped: pending club subscription blocks this ride year's RP`
        else if (added === 0 && skipped === 'exempt year') msg = 'Skipped: exempt year stays at 0 RP'
        else if (added === 0) msg = `Skipped: ${skipped || 'not awarded'}`
        else {
          const partsText = category.perUnit ? `${round2(units)} × 5,000 km` : `${added} time${added === 1 ? '' : 's'}`
          msg = `${category.name}: ${totalApplied > 0 ? `${totalApplied} RP added` : 'recorded'} (${partsText})`
          if (pending && totalApplied === 0) msg += ` — pending, minimum ${category.minRequired} attendances not met yet`
          else if (pending) msg += ` — includes earlier pending entries now applied`
          if (maxed) msg += usedAfter !== null && usedAfter !== undefined && usedAfter < category.maxPerYear
            ? ` — yearly limit reached (${usedAfter} of ${category.maxPerYear})`
            : ` — yearly limit reached (only ${category.maxPerYear} count per ride year; extra entries recorded as attendance only)`
        }
        return handleCORS(NextResponse.json({ message: msg, added, pointsApplied: totalApplied, pending, capped: maxed, used: usedAfter }))
      }

      // --- event awards ---
      if (route.startsWith('/admin/events/') && route.endsWith('/awards') && method === 'GET') {
        const awards = await db.collection('rp_awards').find({ eventId: path[2] }).sort({ createdAt: -1 }).toArray()
        return handleCORS(NextResponse.json(awards.map(({ _id, ...a }) => a)))
      }
      if (route.startsWith('/admin/events/') && route.endsWith('/award') && method === 'POST') {
        const event = await db.collection('events').findOne({ id: path[2] })
        if (!event) return handleCORS(NextResponse.json({ error: 'Event not found' }, { status: 404 }))
        const b = await request.json()
        const category = await categoryByKey(b.categoryKey)
        if (!category) return handleCORS(NextResponse.json({ error: 'Choose an event type' }, { status: 400 }))
        const ids = [...new Set(Array.isArray(b.memberIds) ? b.memberIds : [])].slice(0, 300)
        if (!ids.length) return handleCORS(NextResponse.json({ error: 'Select at least one member' }, { status: 400 }))
        const members = await db.collection('members').find({ id: { $in: ids } }).toArray()
        const results = []
        for (const m of members) {
          // Distance rides: points are per 5000 km, so convert each member's kilometres to units
          let units = b.units
          if (category.perUnit) {
            const kmRaw = b.kmByMember && b.kmByMember[m.id] !== undefined && b.kmByMember[m.id] !== '' ? b.kmByMember[m.id] : b.km
            if (kmRaw !== undefined && kmRaw !== null && kmRaw !== '') {
              const km = Math.min(Math.max(Number(kmRaw) || 0, 0), 200000)
              units = km / 5000
            }
          }
          const r = await awardRoadPoints(db, { member: m, category, date: event.date, eventId: event.id, eventTitle: event.title, units, source: 'event', adminId: user.id })
          results.push({ memberId: m.id, name: m.name, ...r })
        }
        const given = results.filter(r => r.pointsApplied > 0).length
        return handleCORS(NextResponse.json({ message: `Points awarded to ${given} member(s)`, results }))
      }

      // --- attendance sessions (Sunday rides / club meetings) ---
      if (route === '/admin/attendance-sessions' && method === 'GET') {
        const type = new URL(request.url).searchParams.get('type')
        const filter = SESSION_TYPES[type] ? { type } : {}
        const sessions = await db.collection('attendance_sessions').find(filter).sort({ date: -1, createdAt: -1 }).limit(200).toArray()
        return handleCORS(NextResponse.json(sessions.map(({ _id, ...x }) => x)))
      }
      if (route === '/admin/attendance-sessions' && method === 'POST') {
        const b = await request.json()
        const type = SESSION_TYPES[b.type] ? b.type : null
        const dateStr = String(b.date || '')
        if (!type || !isValidDateStr(dateStr)) return handleCORS(NextResponse.json({ error: 'Choose the type and a valid date' }, { status: 400 }))
        if (dateStr > todayStr()) return handleCORS(NextResponse.json({ error: 'Date cannot be in the future' }, { status: 400 }))
        const ids = [...new Set(Array.isArray(b.memberIds) ? b.memberIds : [])].slice(0, 300)
        const members = await db.collection('members').find({ id: { $in: ids } }).toArray()
        const session = {
          id: uuidv4(), type, title: String(b.title || SESSION_TYPES[type].label).slice(0, 120), date: dateStr, notes: String(b.notes || '').slice(0, 500),
          attendeeIds: members.map(m => m.id), createdBy: user.id, createdAt: new Date()
        }
        await db.collection('attendance_sessions').insertOne(session)
        const category = await categoryByKey(SESSION_TYPES[type].categoryKey)
        let awarded = 0, capped = 0, pendingMinimum = 0
        for (const m of members) {
          const r = await awardRoadPoints(db, { member: m, category, date: dateStr, sessionId: session.id, eventTitle: session.title, source: 'attendance', adminId: user.id })
          if (r.capped) capped++; else if (r.pointsApplied > 0) awarded++
          else if (r.pendingMinimum) pendingMinimum++
        }
        const minNote = pendingMinimum ? `, ${pendingMinimum} pending the ${category.minRequired}-attendance minimum` : ''
        return handleCORS(NextResponse.json({ message: `Saved. ${awarded} member(s) got points${minNote}${capped ? `, ${capped} reached the yearly limit` : ''}`, id: session.id }, { status: 201 }))
      }
      if (route.startsWith('/admin/attendance-sessions/') && method === 'PUT') {
        const session = await db.collection('attendance_sessions').findOne({ id: path[2] })
        if (!session) return handleCORS(NextResponse.json({ error: 'Session not found' }, { status: 404 }))
        const b = await request.json()
        const nextIds = [...new Set(Array.isArray(b.memberIds) ? b.memberIds : session.attendeeIds)].slice(0, 300)
        const removed = session.attendeeIds.filter(id => !nextIds.includes(id))
        const added = nextIds.filter(id => !session.attendeeIds.includes(id))
        for (const id of removed) {
          const aw = await db.collection('rp_awards').findOne({ sessionId: session.id, memberId: id, kind: 'award' })
          if (aw) await removeRoadAward(db, aw, user.id)
        }
        const category = await categoryByKey(SESSION_TYPES[session.type].categoryKey)
        const newMembers = await db.collection('members').find({ id: { $in: added } }).toArray()
        for (const m of newMembers) await awardRoadPoints(db, { member: m, category, date: session.date, sessionId: session.id, eventTitle: session.title, source: 'attendance', adminId: user.id })
        await db.collection('attendance_sessions').updateOne({ id: session.id }, { $set: {
          attendeeIds: nextIds, title: b.title !== undefined ? String(b.title).slice(0, 120) : session.title,
          notes: b.notes !== undefined ? String(b.notes).slice(0, 500) : session.notes, updatedAt: new Date()
        } })
        return handleCORS(NextResponse.json({ message: 'Attendance updated' }))
      }
      if (route.startsWith('/admin/attendance-sessions/') && method === 'DELETE') {
        const awards = await db.collection('rp_awards').find({ sessionId: path[2] }).toArray()
        for (const aw of awards) await removeRoadAward(db, aw, user.id)
        await db.collection('attendance_sessions').deleteOne({ id: path[2] })
        return handleCORS(NextResponse.json({ message: 'Session deleted and its points reversed' }))
      }

      // --- year-end penalty report ---
      if (route === '/admin/rp/penalty-report' && method === 'GET') {
        const year = parseInt(new URL(request.url).searchParams.get('year')) || clubYear()
        const cats = (await db.collection('rp_categories').find({ penalty: { $lt: 0 } }).toArray())
        const members = await db.collection('members').find({ memberType: 'member', status: { $in: ['active', 'veteran'] } }).project({ id: 1, name: 1, roadName: 1 }).sort({ name: 1 }).toArray()
        const awards = await db.collection('rp_awards').find({ rideYear: year }).project({ memberId: 1, categoryKey: 1, kind: 1 }).toArray()
        const heldCats = new Set(awards.filter(a => a.kind === 'award').map(a => a.categoryKey))
        const rows = []
        for (const m of members) {
          const items = []
          for (const c of cats) {
            if (!heldCats.has(c.key)) continue // nobody attended this type this year => treated as not held
            const attended = awards.filter(a => a.memberId === m.id && a.categoryKey === c.key && a.kind === 'award').length
            const already = awards.some(a => a.memberId === m.id && a.categoryKey === c.key && a.kind === 'penalty')
            if (attended < c.minRequired && !already) items.push({ categoryKey: c.key, name: c.name, attended, required: c.minRequired, penalty: c.penalty })
          }
          if (items.length) rows.push({ memberId: m.id, name: m.name, roadName: m.roadName || '', items, total: round2(items.reduce((t, i) => t + i.penalty, 0)) })
        }
        return handleCORS(NextResponse.json({ year, rows, skippedCategories: cats.filter(c => !heldCats.has(c.key)).map(c => c.name) }))
      }
      if (route === '/admin/rp/penalty-apply' && method === 'POST') {
        const b = await request.json()
        const year = parseInt(b.year) || clubYear()
        let applied = 0
        for (const it of (Array.isArray(b.items) ? b.items.slice(0, 1000) : [])) {
          const cat = await categoryByKey(it.categoryKey)
          const member = await db.collection('members').findOne({ id: it.memberId })
          if (!cat || !member || !(cat.penalty < 0)) continue
          if ((await exemptionYearSet(db, member.id)).has(year)) continue
          if (await db.collection('rp_awards').findOne({ memberId: member.id, categoryKey: cat.key, rideYear: year, kind: 'penalty' })) continue
          const awardId = uuidv4()
          const ch = await changeMemberPoints(db, member, cat.penalty, `Penalty ${year}: ${cat.name}`, 'penalty', { awardId, appliedBy: user.id })
          await db.collection('rp_awards').insertOne({
            id: awardId, kind: 'penalty', memberId: member.id, memberName: member.name, categoryKey: cat.key, categoryName: cat.name,
            eventId: null, eventTitle: `Penalty ${year}`, sessionId: null, date: `${year}-12-31`, rideYear: year, units: 1,
            pointsWanted: cat.penalty, pointsApplied: ch.applied, capped: false, source: 'penalty', awardedBy: user.id, createdAt: new Date()
          })
          applied++
        }
        return handleCORS(NextResponse.json({ message: `Penalties applied to ${applied} entr${applied === 1 ? 'y' : 'ies'}` }))
      }

      // --- yearly reminder email ---
      if (route === '/admin/rank-points/reminder' && method === 'POST') {
        const b = await request.json()
        const filter = { email: { $exists: true, $nin: ['', null] }, status: { $in: ['active', 'veteran'] } }
        if (b.audience === 'no_link') filter.$or = [{ rankPointsLink: { $exists: false } }, { rankPointsLink: '' }]
        const members = await db.collection('members').find(filter).project({ name: 1, email: 1 }).limit(500).toArray()
        if (b.dryRun) return handleCORS(NextResponse.json({ count: members.length, sample: members.slice(0, 5).map(m => m.name) }))
        const subject = String(b.subject || 'Please re-share your RP sheet link').slice(0, 150)
        const baseMsg = String(b.message || '').slice(0, 3000)
        const base = process.env.NEXT_PUBLIC_BASE_URL || ''
        let sent = 0, failed = 0
        for (const m of members) {
          const safe = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
          const html = `<div style="font-family:Arial,sans-serif;max-width:560px"><h2 style="color:#dc2626">ILTMC</h2><p>Hi ${safe(m.name)},</p>` +
            `<p style="white-space:pre-line">${safe(baseMsg)}</p>` +
            `<p><a href="${base}/member" style="background:#dc2626;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Open Member Portal &rarr; RP Sheet</a></p>` +
            `<p style="color:#888;font-size:12px">Share the sheet as "Anyone with the link can view".</p></div>`
          const ok = await sendEmailNotification(subject, html, m.email)
          if (ok) sent++; else failed++
        }
        return handleCORS(NextResponse.json({ message: `Reminder sent to ${sent} member(s)${failed ? `, ${failed} failed` : ''}`, sent, failed }))
      }
    }


    // ==================== MEMBER: my attendance & road points by year ====================
    if (route === '/member/road-points' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || user.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: user.id })
      if (!me) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const thisYear = clubYear()
      const year = parseInt(new URL(request.url).searchParams.get('year')) || thisYear

      const mine = await db.collection('rp_awards').find({ memberId: me.id }).sort({ date: -1, createdAt: -1 }).toArray()
      const rides = await db.collection('weekend_rides').find({ attendedIds: me.id }).toArray()
      const years = [...new Set([thisYear, ...mine.map(a => a.rideYear), ...rides.map(r => Number(String(r.date).slice(0, 4)))])].filter(Boolean).sort((a, b) => b - a)

      const yearAwards = mine.filter(a => a.rideYear === year)
      const cats = await db.collection('rp_categories').find({}).toArray()
      const heldKeys = new Set(await db.collection('rp_awards').distinct('categoryKey', { rideYear: year, kind: 'award' }))
      const summary = cats.map(c => {
        const list = yearAwards.filter(a => a.categoryKey === c.key && a.kind === 'award')
        const earned = round2(list.reduce((t, a) => t + (a.pointsApplied || 0), 0))
        return {
          key: c.key, name: c.name, attended: list.length, earned,
          minRequired: c.minRequired || 0, maxPerYear: c.maxPerYear || 0, penalty: c.penalty || 0,
          held: heldKeys.has(c.key),
          onTrack: !(c.minRequired > 0) || list.length >= c.minRequired,
          pendingMinimum: c.minRequired > 1 && list.length < c.minRequired
        }
      }).filter(c => c.attended > 0 || (c.minRequired > 0 && c.held))
      const yearRides = rides.filter(r => String(r.date).startsWith(String(year))).sort((a, b) => b.date.localeCompare(a.date))
      const earned = round2(yearAwards.filter(a => a.kind === 'award').reduce((t, a) => t + (a.pointsApplied || 0), 0))
      const penalties = round2(yearAwards.filter(a => a.kind === 'penalty').reduce((t, a) => t + (a.pointsApplied || 0), 0))

      return handleCORS(NextResponse.json({
        year, years, totalPoints: typeof me.rankPoints === 'number' ? me.rankPoints : 0, rank: me.rank || '',
        earned, penalties, summary,
        attendance: yearAwards.map(a => ({
          id: a.id, kind: a.kind, category: a.categoryName, title: a.eventTitle, date: a.date,
          points: a.pointsApplied, capped: !!a.capped, pendingMinimum: !!a.pendingMinimum, source: a.source
        })),
        weekendRides: yearRides.map(r => ({ id: r.id, title: r.title, date: r.date, distanceKm: r.distanceKm || 0 }))
      }))
    }


    // ==================== MEMBER EXEMPTION REQUESTS & APPROVALS ====================
    if (route === '/member/exemptions' || route === '/exemptions' || route.startsWith('/exemptions/')) {
      const u = await authenticateRequest(request)
      if (!u) return handleCORS(NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 }))
      const bad = (msg, status = 400, code = 'VALIDATION_ERROR') => handleCORS(NextResponse.json({ error: msg, code }, { status }))
      const badJson = (obj, status = 400) => handleCORS(NextResponse.json(obj, { status }))
      const me = u.role === 'member' ? await db.collection('members').findOne({ accountId: u.id }) : null
      const actor = exemptionActor(u, me)
      const isOwnRequest = (ex) => ex.requestedByAccountId ? ex.requestedByAccountId === u.id : ex.requestedBy === actor?.id
      const readBody = async () => { try { const b = await request.json(); return b && typeof b === 'object' && !Array.isArray(b) ? b : null } catch { return null } }

      if (route === '/member/exemptions' && method === 'GET') {
        if (u.role !== 'member' || !me) return bad('Member profile not found', 403, 'FORBIDDEN')
        const [requests, eligibility] = await Promise.all([
          db.collection('subscription_exemptions').find({ memberId: me.id }).sort({ createdAt: -1 }).limit(100).toArray(),
          exemptionEligibilityFor(db, me),
        ])
        return handleCORS(NextResponse.json({
          types: exemptionTypeList(),
          eligibility,
          requests: requests.map(publicExemption),
          canApprove: !!actor,
          approverRole: actor?.role || null,
        }))
      }

      if (route === '/member/exemptions' && method === 'POST') {
        if (u.role !== 'member' || !me) return bad('Member profile not found', 403, 'FORBIDDEN')
        const b = await readBody()
        if (!b) return bad('Request body must be a JSON object')
        const allowed = ['type', 'anchorMonth', 'fromMonth', 'toMonth', 'joiningDate', 'note']
        const extra = Object.keys(b).filter(k => !allowed.includes(k))
        if (extra.length) return bad(`Unexpected field(s): ${extra.join(', ')}`)
        const type = String(b.type || '')
        const typeInfo = exemptionTypeInfo(type)
        if (!typeInfo) return bad('Choose a valid exemption reason')
        let fromMonth, toMonth, anchorMonth = '', joiningDate = ''
        if (typeInfo.dateOnly) {
          const v = validateJoiningDate(b.joiningDate)
          if (v.error) return bad(v.error)
          joiningDate = b.joiningDate
          fromMonth = v.range.fromMonth
          toMonth = v.range.toMonth
          anchorMonth = fromMonth
        } else if (!typeInfo.openEnded) {
          const range = exemptionRange(type, b.anchorMonth)
          if (!range) return bad(`Choose a valid ${typeInfo.anchorLabel.toLowerCase()}`)
          anchorMonth = b.anchorMonth
          fromMonth = range.fromMonth
          toMonth = range.toMonth
        } else {
          fromMonth = b.fromMonth
          toMonth = b.toMonth
          if (!isMonthStr(fromMonth)) return bad('Choose the start month')
          if (!isMonthStr(toMonth) || toMonth < fromMonth) return bad('Choose an end month on or after the start month')
          if (fromMonth < '2000-01' || toMonth > '2100-12' || monthRange(fromMonth, toMonth).length > 60) {
            return bad('Exemption period must be within 2000-01 to 2100-12 and at most 60 months')
          }
          anchorMonth = fromMonth
        }
        const note = b.note == null ? '' : String(b.note).trim()
        if (note.length > 500) return bad('Note must be 500 characters or fewer')
        const eligibility = await exemptionEligibilityFor(db, me)
        if (!eligibility.ok) {
          return badJson({ error: eligibility.message, code: 'EXEMPTION_BLOCKED_NEGATIVE_RP', points: eligibility.points, pendingCount: eligibility.pendingCount })
        }
        const duplicate = await db.collection('subscription_exemptions').findOne({
          memberId: me.id, type, status: { $in: ['pending', 'approved'] },
          fromMonth: { $lte: toMonth },
          $or: [{ toMonth: '' }, { toMonth: { $exists: false } }, { toMonth: { $gte: fromMonth } }],
        })
        if (duplicate) {
          return badJson({ error: `You already have a ${duplicate.status} ${typeInfo.label} exemption covering part of these months`, code: 'EXEMPTION_OVERLAP', exemptionId: duplicate.id }, 409)
        }
        const doc = {
          id: uuidv4(), memberId: me.id, memberName: me.name || '',
          type, typeLabel: typeInfo.label, reason: typeInfo.label, note,
          fromMonth, toMonth, anchorMonth,
          ...(joiningDate ? { joiningDate } : {}),
          status: 'pending',
          requestedBy: me.id, requestedByAccountId: u.id, requestedByMemberId: me.id,
          requestedByName: me.name || 'Member', requestedByRole: me.position || 'Member',
          createdBy: u.id, createdByName: me.name || 'Member', createdAt: new Date(),
        }
        await db.collection('subscription_exemptions').insertOne(doc)
        return handleCORS(NextResponse.json({
          message: 'Exemption request submitted — it applies once approved by an admin, President, Vice President or Secretary',
          exemption: publicExemption(doc),
        }, { status: 201 }))
      }

      if (route === '/exemptions' && method === 'GET') {
        if (!actor) return bad('Only admins, the President, Vice President or Secretary can review exemptions', 403, 'EXEMPTION_FORBIDDEN')
        const url = new URL(request.url)
        const status = url.searchParams.get('status') || 'pending'
        if (!['pending', 'approved', 'rejected', 'all'].includes(status)) return bad('status must be pending, approved, rejected or all')
        const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 100))
        const filter = status === 'all' ? {} : { status }
        const [docs, pending, approved, rejected] = await Promise.all([
          db.collection('subscription_exemptions').find(filter).sort({ createdAt: -1 }).limit(limit).toArray(),
          db.collection('subscription_exemptions').countDocuments({ status: 'pending' }),
          db.collection('subscription_exemptions').countDocuments({ status: 'approved' }),
          db.collection('subscription_exemptions').countDocuments({ status: 'rejected' }),
        ])
        const memberIds = [...new Set(docs.map(d => d.memberId))]
        const members = memberIds.length ? await db.collection('members').find({ id: { $in: memberIds } }).toArray() : []
        const memberById = new Map(members.map(m => [m.id, m]))
        const requests = docs.map(d => {
          const m = memberById.get(d.memberId)
          return {
            ...publicExemption(d),
            memberName: m?.name || d.memberName || 'Member',
            memberPosition: m?.position || '',
            memberRankPoints: m ? round2(Number(m.rankPoints) || 0) : null,
            memberStatus: m?.status || 'active',
            canDecide: d.status === 'pending' && !isOwnRequest(d),
            isOwn: isOwnRequest(d),
          }
        })
        return handleCORS(NextResponse.json({
          actorRole: actor.role, canApprove: true, status, limit,
          counts: { pending, approved, rejected },
          requests,
        }))
      }

      if (route.startsWith('/exemptions/') && (route.endsWith('/approve') || route.endsWith('/reject')) && method === 'POST') {
        const action = route.endsWith('/approve') ? 'approve' : 'reject'
        if (!actor) return bad(`Only admins, the President, Vice President or Secretary can ${action} exemptions`, 403, 'EXEMPTION_FORBIDDEN')
        const b = await readBody()
        if (!b) return bad('Request body must be a JSON object')
        const extra = Object.keys(b).filter(k => k !== 'note')
        if (extra.length) return bad(`Unexpected field(s): ${extra.join(', ')}`)
        const note = b.note == null ? '' : String(b.note).trim()
        if (note.length > 300) return bad('Note must be 300 characters or fewer')
        const id = path[1]
        const ex = await db.collection('subscription_exemptions').findOne({ id })
        if (!ex) return bad('Exemption not found', 404, 'NOT_FOUND')
        if (isOwnRequest(ex)) return bad('You cannot review your own exemption request', 403, 'EXEMPTION_SELF_APPROVAL')
        if (ex.status !== 'pending') {
          return badJson({ error: `Exemption has already been ${ex.status === 'approved' ? 'approved' : 'rejected'}`, code: 'EXEMPTION_ALREADY_REVIEWED' }, 409)
        }
        const member = await db.collection('members').findOne({ id: ex.memberId })
        if (!member) return bad('Member not found', 404, 'NOT_FOUND')
        const now = new Date()
        if (action === 'approve') {
          const eligibility = await exemptionEligibilityFor(db, member)
          if (!eligibility.ok) {
            return badJson({ error: eligibility.message, code: 'EXEMPTION_BLOCKED_NEGATIVE_RP', points: eligibility.points, pendingCount: eligibility.pendingCount })
          }
          const res = await db.collection('subscription_exemptions').updateOne({ id: ex.id, status: 'pending' }, {
            $set: {
              status: 'approved', approvedBy: actor.id, approvedByAccountId: u.id,
              approvedByName: actor.name, approvedByRole: actor.role, approvedAt: now,
              reviewedBy: actor.id, reviewedByName: actor.name, reviewedByRole: actor.role, reviewedAt: now,
              decisionNote: note,
            }
          })
          if (!res.modifiedCount) return badJson({ error: 'Exemption has already been reviewed', code: 'EXEMPTION_ALREADY_REVIEWED' }, 409)
          await syncExemptionAward(db, member, ex, actor.id)
          await applyExemptionNegatives(db, member.id, actor.id)
          const updated = await db.collection('subscription_exemptions').findOne({ id: ex.id })
          return handleCORS(NextResponse.json({ message: 'Exemption approved and applied', exemption: publicExemption(updated) }))
        }
        const res = await db.collection('subscription_exemptions').updateOne({ id: ex.id, status: 'pending' }, {
          $set: {
            status: 'rejected', rejectedBy: actor.id, rejectedByAccountId: u.id,
            rejectedByName: actor.name, rejectedByRole: actor.role, rejectedAt: now,
            reviewedBy: actor.id, reviewedByName: actor.name, reviewedByRole: actor.role, reviewedAt: now,
            decisionNote: note,
          }
        })
        if (!res.modifiedCount) return badJson({ error: 'Exemption has already been reviewed', code: 'EXEMPTION_ALREADY_REVIEWED' }, 409)
        const updated = await db.collection('subscription_exemptions').findOne({ id: ex.id })
        return handleCORS(NextResponse.json({ message: 'Exemption rejected', exemption: publicExemption(updated) }))
      }
    }

    // ==================== CLUB SUBSCRIPTION ROUTES ====================
    if (route === '/member/subscription' && method === 'GET') {
      const u = await authenticateRequest(request)
      if (!u || u.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: u.id })
      if (!me) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const settings = await getSubSettings(db)
      const { pays, exs } = await loadSubData(db, [me.id])
      const st = subStatus(me, settings, pays[me.id] || [], exs[me.id] || [])
      const year = parseInt(new URL(request.url).searchParams.get('year')) || clubYear()
      const award = await db.collection('rp_awards').findOne({ memberId: me.id, categoryKey: 'club_subscription', rideYear: year, kind: 'award' })
      const nextTier = [...SUB_TIERS].reverse().find(t => st.pendingCount < t.min)
      return handleCORS(NextResponse.json({
        tracked: !me.status || me.status === 'active',
        canManage: String(me.position || '').toLowerCase() === 'treasurer' && !!settings.treasurerEnabled,
        year, dueDay: st.dueDay, monthlyAmount: settings.monthlyAmount || 0, trackFrom: st.startMonth,
        pendingCount: st.pendingCount, overdue: st.overdue, tier: st.tier ? { key: st.tier.key, label: st.tier.label, points: st.tier.points, demote: !!st.tier.demote } : null,
        monthsToNextTier: nextTier ? nextTier.min - st.pendingCount : 0, nextTierLabel: nextTier ? nextTier.label : '',
        frozen: me.rpFrozenYear === clubYear(),
        onTimeAwarded: !!award && award.pointsApplied > 0, grid: subYearGrid(st, year),
        claims: (await db.collection('subscription_claims').find({ memberId: me.id }).sort({ createdAt: -1 }).limit(60).toArray()).map(({ _id, ...c }) => c)
      }))
    }

    if (route === '/member/subscription/claims' && method === 'POST') {
      const u = await authenticateRequest(request)
      if (!u || u.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: u.id })
      if (!me) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const b = await request.json().catch(() => null)
      if (!b) return handleCORS(NextResponse.json({ error: 'Invalid request' }, { status: 400 }))
      const utr = String(b.utr || '').trim().toUpperCase()
      if (!/^[A-Z0-9-]{6,30}$/.test(utr)) return handleCORS(NextResponse.json({ error: 'Enter a valid UTR / transaction ID (6-30 letters or digits)' }, { status: 400 }))
      const months = [...new Set(Array.isArray(b.months) ? b.months : [])].filter(isMonthStr).sort().slice(0, 12)
      if (!months.length) return handleCORS(NextResponse.json({ error: 'Select at least one month you paid' }, { status: 400 }))
      const paidOn = b.paidOn ? String(b.paidOn).slice(0, 10) : todayStr()
      if (!isValidDateStr(paidOn)) return handleCORS(NextResponse.json({ error: 'Enter a valid payment date' }, { status: 400 }))
      if (paidOn > todayStr()) return handleCORS(NextResponse.json({ error: 'Payment date cannot be in the future' }, { status: 400 }))
      const amount = b.amount !== undefined && b.amount !== '' ? Math.max(0, Number(b.amount) || 0) : 0
      const settings = await getSubSettings(db)
      const { pays, exs } = await loadSubData(db, [me.id])
      const st = subStatus(me, settings, pays[me.id] || [], exs[me.id] || [])
      const curMonth = todayStr().slice(0, 7)
      const badMonths = months.filter(m => m < st.startMonth || m > curMonth)
      if (badMonths.length) return handleCORS(NextResponse.json({ error: `Month ${badMonths[0]} is not open for payment` }, { status: 400 }))
      const alreadyPaid = months.filter(m => st.paid[m])
      if (alreadyPaid.length) return handleCORS(NextResponse.json({ error: `${alreadyPaid[0]} is already marked as paid` }, { status: 400 }))
      const existingClaims = await db.collection('subscription_claims').find({ memberId: me.id, status: 'pending', month: { $in: months } }).toArray()
      if (existingClaims.length) return handleCORS(NextResponse.json({ error: `${existingClaims[0].month} is already waiting for review` }, { status: 400 }))
      const dupUtr = await db.collection('subscription_claims').findOne({ utr, memberId: { $ne: me.id }, status: { $in: ['pending', 'approved'] } })
      if (dupUtr) return handleCORS(NextResponse.json({ error: 'This UTR ID is already used for another payment' }, { status: 409 }))
      const now = new Date()
      for (const month of months) {
        await db.collection('subscription_claims').insertOne({
          id: uuidv4(), memberId: me.id, memberName: me.name, roadName: me.roadName || '', month, utr,
          paidOn, amount, note: String(b.note || '').slice(0, 200), status: 'pending',
          submittedBy: me.id, submittedByName: me.name, createdAt: now
        })
      }
      return handleCORS(NextResponse.json({ message: `${months.length} month(s) sent to the Treasurer for review` }, { status: 201 }))
    }
    if (route.startsWith('/member/subscription/claims/') && method === 'DELETE') {
      const u = await authenticateRequest(request)
      if (!u || u.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: u.id })
      if (!me) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const id = decodeURIComponent(route.split('/')[4] || '')
      const cl = await db.collection('subscription_claims').findOne({ id, memberId: me.id })
      if (!cl) return handleCORS(NextResponse.json({ error: 'Request not found' }, { status: 404 }))
      if (cl.status !== 'pending') return handleCORS(NextResponse.json({ error: 'Only pending requests can be cancelled' }, { status: 400 }))
      await db.collection('subscription_claims').deleteOne({ id: cl.id, status: 'pending' })
      return handleCORS(NextResponse.json({ message: 'Payment request cancelled' }))
    }

    if (route === '/admin/rank-points/manual' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      }
      const body = await request.json().catch(() => null)
      if (!body || !body.memberId) return handleCORS(NextResponse.json({ error: 'Select a member' }, { status: 400 }))
      let delta = Number(body.delta)
      if (!Number.isFinite(delta) && body.points !== undefined) {
        delta = Math.abs(Number(body.points)) * (String(body.direction).toLowerCase() === 'reduce' ? -1 : 1)
      }
      if (!Number.isFinite(delta) || delta === 0) return handleCORS(NextResponse.json({ error: 'Enter a non-zero number of RP points' }, { status: 400 }))
      delta = round2(delta)
      if (Math.abs(delta) > 100000) return handleCORS(NextResponse.json({ error: 'Enter a smaller adjustment (max 100000 RP)' }, { status: 400 }))
      const member = await db.collection('members').findOne({ id: body.memberId })
      if (!member) return handleCORS(NextResponse.json({ error: 'Member not found' }, { status: 404 }))
      const reason = String(body.reason || '').trim() || (delta > 0 ? 'Manual RP increase' : 'Manual RP reduction')
      const result = await changeMemberPoints(db, member, delta, reason, 'manual', {
        appliedBy: user.id, appliedByName: user.name || user.email || 'Admin'
      }, { allowNegative: true })
      return handleCORS(NextResponse.json({
        message: `${delta > 0 ? 'Added' : 'Reduced'} ${Math.abs(result.applied)} RP for ${member.name}`,
        memberId: member.id, before: result.before, after: result.after, applied: result.applied, rank: result.rank
      }))
    }

    if (route.startsWith('/subscriptions')) {
      const u = await authenticateRequest(request)
      if (!u) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const settings = await getSubSettings(db)
      let actor = null
      if (['super_admin', 'admin'].includes(u.role)) actor = { role: 'admin', id: u.id, name: u.name || 'Admin' }
      else if (u.role === 'member') {
        const me = await db.collection('members').findOne({ accountId: u.id })
        const pos = String(me?.position || '').toLowerCase()
        if (me && pos === 'president') actor = { role: 'president', id: me.id, name: me.name }
        else if (me && pos === 'vice president') actor = { role: 'vice_president', id: me.id, name: me.name }
        else if (me && pos === 'treasurer' && settings.treasurerEnabled) actor = { role: 'treasurer', id: me.id, name: me.name }
        else if (me && pos === 'secretary') actor = { role: 'secretary', id: me.id, name: me.name }
      }
      if (!actor) return handleCORS(NextResponse.json({ error: 'Only admins, the Treasurer, President, Vice President or Secretary can manage subscriptions' }, { status: 403 }))
      const thisYear = clubYear()
      const bad = (msg, status = 400) => handleCORS(NextResponse.json({ error: msg }, { status }))
      const badJson = (obj, status = 400) => handleCORS(NextResponse.json(obj, { status }))
      const isApprover = ['admin', 'president', 'vice_president'].includes(actor.role)
      const canManageMoney = ['admin', 'treasurer', 'president', 'secretary'].includes(actor.role)
      // Exemptions apply only when the member has no negative RP caused by pending CS
      const exemptionEligibility = async (m) => {
        const [{ pays, exs }, pen] = await Promise.all([
          loadSubData(db, [m.id]),
          db.collection('subscription_penalties').findOne({ memberId: m.id, kind: 'tier' }),
        ])
        const st = subStatus(m, settings, pays[m.id] || [], exs[m.id] || [])
        const pts = round2(Number(m.rankPoints) || 0)
        if (pts < 0 && (st.pendingCount > 0 || pen)) {
          return {
            ok: false, points: pts, pendingCount: st.pendingCount,
            message: `Exemption cannot be applied: ${m.name} has ${pts} RP (negative) caused by pending club subscription${st.pendingCount ? ` (${st.pendingCount} month(s) pending)` : ''}. Clear the pending CS / negative RP first.`
          }
        }
        return { ok: true, points: pts, pendingCount: st.pendingCount }
      }

      if (route === '/subscriptions/settings' && method === 'GET') return handleCORS(NextResponse.json({ ...settings, actorRole: actor.role }))
      if (route === '/subscriptions/settings' && method === 'PUT') {
        if (actor.role !== 'admin') return bad('Only admins can change settings', 403)
        const b = await request.json()
        const set = {}
        if (b.trackFrom !== undefined) { if (!isMonthStr(b.trackFrom)) return bad('Choose a valid start month'); set.trackFrom = b.trackFrom }
        if (b.dueDay !== undefined) set.dueDay = Math.min(28, Math.max(1, parseInt(b.dueDay) || 10))
        if (b.monthlyAmount !== undefined) set.monthlyAmount = Math.max(0, Number(b.monthlyAmount) || 0)
        if (b.treasurerEnabled !== undefined) set.treasurerEnabled = !!b.treasurerEnabled
        await db.collection('subscription_settings').updateOne({ id: 'main' }, { $set: set })
        return handleCORS(NextResponse.json({ message: 'Subscription settings saved' }))
      }

      if (route === '/subscriptions/overview' && method === 'GET') {
        const year = parseInt(new URL(request.url).searchParams.get('year')) || thisYear
        const members = await subTrackedMembers(db)
        const ids = members.map(m => m.id)
        const [{ pays, exs }, awards] = await Promise.all([
          loadSubData(db, ids),
          db.collection('rp_awards').find({ memberId: { $in: ids }, categoryKey: 'club_subscription', rideYear: year, kind: 'award' }).toArray()
        ])
        const awarded = new Set(awards.filter(a => a.pointsApplied > 0).map(a => a.memberId))
        const cur = todayStr().slice(0, 7)
        const rows = members.map(m => {
          const st = subStatus(m, settings, pays[m.id] || [], exs[m.id] || [])
          const paidMonths = Object.keys(st.paid).sort()
          return {
            id: m.id, name: m.name, roadName: m.roadName || '', rank: m.rank || '', position: m.position || '',
            pendingCount: st.pendingCount, tier: st.tier?.key || '', paidThisMonth: !!st.paid[cur], exemptNow: st.exempt(cur),
            lastPaidMonth: paidMonths[paidMonths.length - 1] || '', paidThisYear: paidMonths.filter(x => x.startsWith(String(year))).length,
            onTimeAwarded: awarded.has(m.id), frozen: m.rpFrozenYear === thisYear
          }
        }).sort((a, b) => b.pendingCount - a.pendingCount || String(a.name).localeCompare(String(b.name)))
        return handleCORS(NextResponse.json({
          year, settings, actorRole: actor.role, members: rows,
          totals: { members: rows.length, paidThisMonth: rows.filter(r => r.paidThisMonth).length, behind: rows.filter(r => r.pendingCount > 0).length, onTime: rows.filter(r => r.onTimeAwarded).length }
        }))
      }

      if (route.startsWith('/subscriptions/member/') && method === 'GET') {
        const m = await db.collection('members').findOne({ id: path[2] })
        if (!m) return bad('Member not found', 404)
        const year = parseInt(new URL(request.url).searchParams.get('year')) || thisYear
        const { pays, exs } = await loadSubData(db, [m.id])
        const st = subStatus(m, settings, pays[m.id] || [], exs[m.id] || [])
        const pens = await db.collection('subscription_penalties').find({ memberId: m.id }).sort({ createdAt: -1 }).limit(30).toArray()
        const elig = await exemptionEligibility(m)
        return handleCORS(NextResponse.json({
          member: { id: m.id, name: m.name, roadName: m.roadName || '', rank: m.rank || '', rankPoints: round2(Number(m.rankPoints) || 0), frozen: m.rpFrozenYear === thisYear },
          year, grid: subYearGrid(st, year), pendingCount: st.pendingCount, overdue: st.overdue, tier: st.tier ? st.tier.key : '',
          eligibleOnTime: subOnTimeEligible(st, year), trackedFrom: st.startMonth,
          actorRole: actor.role, canApproveExemptions: isApprover,
          exemptionOk: elig.ok, exemptionBlock: elig.ok ? null : elig.message,
          exemptionTypes: Object.entries(EXEMPTION_TYPES).map(([key, t]) => ({ key, label: t.label, duration: t.duration, openEnded: !!t.openEnded, dateOnly: !!t.dateOnly, dateLabel: t.dateLabel || null, anchorLabel: t.anchorLabel })),
          exemptions: (exs[m.id] || []).map(({ _id, ...e }) => e).sort((a, b) => String(b.fromMonth).localeCompare(String(a.fromMonth))),
          penalties: pens.map(({ _id, ...x }) => x)
        }))
      }

      if (route === '/subscriptions/claims' && method === 'GET') {
        const status = String(new URL(request.url).searchParams.get('status') || 'pending')
        const filter = status === 'all' ? {} : { status }
        const claims = await db.collection('subscription_claims').find(filter).sort({ createdAt: -1 }).limit(200).toArray()
        const pendingCount = await db.collection('subscription_claims').countDocuments({ status: 'pending' })
        return handleCORS(NextResponse.json({ claims: claims.map(({ _id, ...c }) => c), pendingCount, actorRole: actor.role }))
      }
      if (route.startsWith('/subscriptions/claims/') && (route.endsWith('/approve') || route.endsWith('/reject')) && method === 'POST') {
        if (!canManageMoney) return bad('Only admins or the Treasurer can review payments', 403)
        const claimId = decodeURIComponent(route.split('/')[3] || '')
        const decision = route.endsWith('/approve') ? 'approve' : 'reject'
        const cl = await db.collection('subscription_claims').findOne({ id: claimId })
        if (!cl) return bad('Request not found', 404)
        if (cl.status !== 'pending') return bad('This request has already been reviewed', 409)
        if (decision === 'reject') {
          const b = await request.json().catch(() => ({}))
          const reason = String(b?.reason || '').slice(0, 200)
          const r = await db.collection('subscription_claims').updateOne({ id: cl.id, status: 'pending' }, { $set: { status: 'rejected', rejectReason: reason, reviewedBy: actor.id, reviewedByName: actor.name, reviewedByRole: actor.role, reviewedAt: new Date() } })
          if (!r.modifiedCount) return bad('This request has already been reviewed', 409)
          return handleCORS(NextResponse.json({ message: 'Payment request rejected' }))
        }
        const m = await db.collection('members').findOne({ id: cl.memberId })
        if (!m) return bad('Member not found', 404)
        if (await db.collection('subscription_payments').findOne({ memberId: m.id, month: cl.month })) return bad(`${cl.month} is already marked as paid`, 409)
        const dueDay = Math.min(28, Math.max(1, Number(settings.dueDay) || 10))
        const payId = uuidv4()
        await db.collection('subscription_payments').insertOne({
          id: payId, memberId: m.id, memberName: m.name, month: cl.month, amount: cl.amount || 0, paidOn: cl.paidOn,
          onTime: cl.paidOn <= `${cl.month}-${pad2(dueDay)}`, utr: cl.utr, note: cl.note || '', claimId: cl.id,
          recordedBy: actor.id, recordedByName: actor.name, recordedByRole: actor.role, createdAt: new Date()
        })
        const r = await db.collection('subscription_claims').updateOne({ id: cl.id, status: 'pending' }, { $set: { status: 'approved', paymentId: payId, reviewedBy: actor.id, reviewedByName: actor.name, reviewedByRole: actor.role, reviewedAt: new Date() } })
        if (!r.modifiedCount) { await db.collection('subscription_payments').deleteOne({ id: payId }); return bad('This request has already been reviewed', 409) }
        const { pays, exs } = await loadSubData(db, [m.id])
        const st = subStatus(m, settings, pays[m.id] || [], exs[m.id] || [])
        if (m.rpFrozenYear && st.pendingCount === 0) await db.collection('members').updateOne({ id: m.id }, { $unset: { rpFrozenYear: '' } })
        const result = await syncOnTimeAward(db, m, Number(cl.month.slice(0, 4)), actor.id)
        return handleCORS(NextResponse.json({ message: `Payment for ${cl.month} approved${result === 'awarded' ? '. On-time point awarded!' : ''}`, onTimeAwarded: result === 'awarded' }))
      }
      if (route === '/subscriptions/payments' && method === 'POST') {
        if (!canManageMoney) return bad('Only admins or the Treasurer can record payments', 403)
        const b = await request.json()
        const m = await db.collection('members').findOne({ id: b.memberId })
        if (!m) return bad('Choose a member')
        const months = [...new Set(Array.isArray(b.months) ? b.months : [])].filter(isMonthStr).slice(0, 36)
        if (!months.length) return bad('Choose at least one month')
        const paidOn = b.paidOn ? String(b.paidOn).slice(0, 10) : todayStr()
        if (!isValidDateStr(paidOn)) return bad('Enter a valid payment date')
        if (paidOn > todayStr()) return bad('Payment date cannot be in the future')
        const dueDay = Math.min(28, Math.max(1, Number(settings.dueDay) || 10))
        const amount = b.amount !== undefined && b.amount !== '' ? Math.max(0, Number(b.amount) || 0) : (settings.monthlyAmount || 0)
        let added = 0, skipped = 0
        for (const month of months) {
          if (await db.collection('subscription_payments').findOne({ memberId: m.id, month })) { skipped++; continue }
          await db.collection('subscription_payments').insertOne({
            id: uuidv4(), memberId: m.id, memberName: m.name, month, amount, paidOn,
            onTime: b.markOnTime === true ? true : paidOn <= `${month}-${pad2(dueDay)}`,
            note: String(b.note || '').slice(0, 200), recordedBy: actor.id, recordedByName: actor.name, recordedByRole: actor.role, createdAt: new Date()
          })
          added++
        }
        // paying everything off lifts a demotion freeze
        const { pays, exs } = await loadSubData(db, [m.id])
        const st = subStatus(m, settings, pays[m.id] || [], exs[m.id] || [])
        if (m.rpFrozenYear && st.pendingCount === 0) await db.collection('members').updateOne({ id: m.id }, { $unset: { rpFrozenYear: '' } })
        const results = []
        for (const y of [...new Set(months.map(x => Number(x.slice(0, 4))))]) results.push(await syncOnTimeAward(db, m, y, actor.id))
        const awardedNow = results.includes('awarded')
        return handleCORS(NextResponse.json({
          message: `${added} month(s) recorded${skipped ? `, ${skipped} already paid` : ''}${awardedNow ? '. On-time point awarded!' : ''}`, added, skipped, onTimeAwarded: awardedNow
        }, { status: 201 }))
      }
      if (route.startsWith('/subscriptions/payments/') && method === 'DELETE') {
        if (!canManageMoney) return bad('Only admins or the Treasurer can remove payments', 403)
        const pay = await db.collection('subscription_payments').findOne({ id: path[2] })
        if (!pay) return bad('Payment not found', 404)
        await db.collection('subscription_payments').deleteOne({ id: pay.id })
        const m = await db.collection('members').findOne({ id: pay.memberId })
        if (m) await syncOnTimeAward(db, m, Number(pay.month.slice(0, 4)), actor.id)
        return handleCORS(NextResponse.json({ message: 'Payment removed' }))
      }

      if (route === '/subscriptions/exemptions' && method === 'POST') {
        const b = await request.json()
        const m = await db.collection('members').findOne({ id: b.memberId })
        if (!m) return bad('Choose a member')
        const type = b.type ? String(b.type) : 'other'
        const typeInfo = type === 'other' ? null : exemptionTypeInfo(type)
        if (type !== 'other' && !typeInfo) return bad('Choose a valid exemption type')
        let fromMonth = b.fromMonth
        let toMonth = b.toMonth || ''
        let joiningDate = ''
        if (typeInfo) {
          if (typeInfo.dateOnly) {
            const v = validateJoiningDate(b.joiningDate || b.anchorMonth || b.fromMonth)
            if (v.error) return bad(v.error)
            joiningDate = b.joiningDate || b.anchorMonth || b.fromMonth
            fromMonth = v.range.fromMonth
            toMonth = v.range.toMonth
          } else if (!typeInfo.openEnded) {
            const range = exemptionRange(type, b.anchorMonth || b.fromMonth)
            if (!range) return bad(`Choose a valid ${typeInfo.anchorLabel.toLowerCase()}`)
            fromMonth = range.fromMonth
            toMonth = range.toMonth
          } else {
            if (!isMonthStr(fromMonth)) return bad('Choose the start month')
            if (!isMonthStr(toMonth) || toMonth < fromMonth) return bad('Choose an end month on or after the start month')
          }
        } else {
          if (!isMonthStr(fromMonth)) return bad('Choose the first exempt month')
          if (toMonth && (!isMonthStr(toMonth) || toMonth < fromMonth)) return bad('End month must be after the start month')
        }
        const elig = await exemptionEligibility(m)
        if (!elig.ok) {
          return badJson({ error: elig.message, code: 'EXEMPTION_BLOCKED_NEGATIVE_RP', points: elig.points, pendingCount: elig.pendingCount })
        }
        const approved = isApprover
        const doc = {
          id: uuidv4(), memberId: m.id, type, reason: typeInfo ? typeInfo.label : String(b.reason || 'Exemption').slice(0, 80),
          note: String(b.note || '').slice(0, 200), fromMonth, toMonth,
          ...(joiningDate ? { joiningDate } : {}),
          status: approved ? 'approved' : 'pending',
          requestedBy: actor.id, requestedByName: actor.name, requestedByRole: actor.role,
          createdBy: actor.id, createdByName: actor.name, createdAt: new Date()
        }
        if (approved) {
          doc.approvedBy = actor.id; doc.approvedByName = actor.name; doc.approvedByRole = actor.role; doc.approvedAt = new Date()
        }
        await db.collection('subscription_exemptions').insertOne(doc)
        if (approved) {
          const last = toMonth && Number(toMonth.slice(0, 4)) < thisYear ? Number(toMonth.slice(0, 4)) : thisYear
          for (let y = Number(fromMonth.slice(0, 4)); y <= last && y < Number(fromMonth.slice(0, 4)) + 5; y++) await syncOnTimeAward(db, m, y, actor.id)
        }
        return handleCORS(NextResponse.json({
          message: approved ? 'Exemption approved and applied' : 'Exemption request submitted — it applies once approved by an admin, President, Vice President or Secretary',
          exemption: doc, status: doc.status, needsApproval: !approved
        }, { status: 201 }))
      }
      if (route.startsWith('/subscriptions/exemptions/') && route.endsWith('/approve') && method === 'POST') {
        if (!isApprover) return bad('Only admins, the President, Vice President or Secretary can approve exemptions', 403)
        const ex = await db.collection('subscription_exemptions').findOne({ id: path[2] })
        if (!ex) return bad('Exemption not found', 404)
        if (ex.requestedBy === actor.id) return bad('You cannot review your own exemption request', 403)
        if (ex.status === 'approved') return bad('Exemption is already approved')
        const m = await db.collection('members').findOne({ id: ex.memberId })
        if (!m) return bad('Member not found', 404)
        const elig = await exemptionEligibility(m)
        if (!elig.ok) {
          return badJson({ error: elig.message, code: 'EXEMPTION_BLOCKED_NEGATIVE_RP', points: elig.points, pendingCount: elig.pendingCount })
        }
        await db.collection('subscription_exemptions').updateOne({ id: ex.id }, {
          $set: { status: 'approved', approvedBy: actor.id, approvedByName: actor.name, approvedByRole: actor.role, approvedAt: new Date() }
        })
        const last = ex.toMonth && Number(ex.toMonth.slice(0, 4)) < thisYear ? Number(String(ex.toMonth).slice(0, 4)) : thisYear
        for (let y = Number(ex.fromMonth.slice(0, 4)); y <= last && y < Number(ex.fromMonth.slice(0, 4)) + 5; y++) await syncOnTimeAward(db, m, y, actor.id)
        return handleCORS(NextResponse.json({ message: 'Exemption approved and applied' }))
      }
      if (route.startsWith('/subscriptions/exemptions/') && route.endsWith('/reject') && method === 'POST') {
        if (!isApprover) return bad('Only admins, the President, Vice President or Secretary can reject exemptions', 403)
        const ex = await db.collection('subscription_exemptions').findOne({ id: path[2] })
        if (!ex) return bad('Exemption not found', 404)
        if (ex.requestedBy === actor.id) return bad('You cannot review your own exemption request', 403)
        await db.collection('subscription_exemptions').updateOne({ id: ex.id }, {
          $set: { status: 'rejected', rejectedBy: actor.id, rejectedByName: actor.name, rejectedAt: new Date() }
        })
        return handleCORS(NextResponse.json({ message: 'Exemption rejected' }))
      }
      if (route.startsWith('/subscriptions/exemptions/') && method === 'DELETE') {
        if (!isApprover && actor.role !== 'admin') return bad('Only the President or Vice President can remove an approved exemption', 403)
        const ex = await db.collection('subscription_exemptions').findOne({ id: path[2] })
        if (!ex) return bad('Exemption not found', 404)
        await db.collection('subscription_exemptions').deleteOne({ id: ex.id })
        const m = await db.collection('members').findOne({ id: ex.memberId })
        if (m) await syncOnTimeAward(db, m, thisYear, actor.id)
        return handleCORS(NextResponse.json({ message: 'Exemption removed' }))
      }

      if (route === '/subscriptions/sync-on-time' && method === 'POST') {
        const b = await request.json().catch(() => ({}))
        const year = parseInt(b.year) || thisYear
        const members = await subTrackedMembers(db)
        let awarded = 0, revoked = 0
        for (const m of members) {
          const r = await syncOnTimeAward(db, m, year, actor.id)
          if (r === 'awarded') awarded++
          if (r === 'revoked') revoked++
        }
        return handleCORS(NextResponse.json({ message: `On-time check for ${year}: ${awarded} awarded${revoked ? `, ${revoked} taken back` : ''}`, awarded, revoked }))
      }

      if (route === '/subscriptions/penalty-report' && method === 'GET') {
        return handleCORS(NextResponse.json(await subPenaltyRows(db, settings)))
      }
      if (route === '/subscriptions/penalty-apply' && method === 'POST') {
        if (!canManageMoney) return bad('Only admins, the Treasurer, President or Secretary can apply subscription penalties', 403)
        const b = await request.json()
        const want = new Set(Array.isArray(b.memberIds) ? b.memberIds : [])
        if (!want.size) return bad('Select at least one member')
        const { year, rows } = await subPenaltyRows(db, settings)
        let penalised = 0, demoted = 0, cancelledYears = 0, zeroed = 0
        for (const row of rows.filter(r => want.has(r.memberId))) {
          let m = await db.collection('members').findOne({ id: row.memberId })
          if (!m) continue
          if (row.delta < 0) {
            const ch = await changeMemberPoints(db, m, row.delta, `Subscription pending ${row.pendingCount} months`, 'subscription-penalty', { appliedBy: actor.id }, { allowNegative: true })
            await db.collection('subscription_penalties').insertOne({ id: uuidv4(), memberId: m.id, memberName: m.name, year, kind: 'tier', tier: row.tier, points: row.delta, applied: ch.applied, pendingCount: row.pendingCount, appliedBy: actor.id, appliedByName: actor.name, createdAt: new Date() })
            penalised++
            m = await db.collection('members').findOne({ id: m.id })
          }
          if (row.cancelYear) {
            // RP of the current year is cancelled: the year's scorecard total goes to 0 and no new points this year
            const card = await db.collection('rp_scorecards').findOne({ memberId: m.id, year })
            const yearRp = round2(Number(card?.total) || 0)
            const revert = yearRp === 0 ? 0 : -yearRp
            const ch = revert !== 0 ? await changeMemberPoints(db, m, revert, `${row.pendingCount} months of dues pending: ${year} RP cancelled`, 'subscription-cancel', { appliedBy: actor.id }, { allowNegative: true }) : { applied: 0 }
            await db.collection('members').updateOne({ id: m.id }, { $set: { rpFrozenYear: year } })
            await db.collection('subscription_penalties').insertOne({ id: uuidv4(), memberId: m.id, memberName: m.name, year, kind: 'cancel', points: revert, applied: ch.applied, pendingCount: row.pendingCount, appliedBy: actor.id, appliedByName: actor.name, createdAt: new Date() })
            cancelledYears++
            m = await db.collection('members').findOne({ id: m.id })
          }
          if (row.zero) {
            // Straight 0 RP: the member's whole RP balance goes to 0 and no new points this year
            const total = round2(Number(m.rankPoints) || 0)
            const revert = total === 0 ? 0 : -total
            const ch = revert !== 0 ? await changeMemberPoints(db, m, revert, `${row.pendingCount} months of dues pending: RP set to 0`, 'subscription-zero', { appliedBy: actor.id }, { allowNegative: true }) : { applied: 0 }
            await db.collection('members').updateOne({ id: m.id }, { $set: { rpFrozenYear: year } })
            await db.collection('subscription_penalties').insertOne({ id: uuidv4(), memberId: m.id, memberName: m.name, year, kind: 'zero', points: revert, applied: ch.applied, pendingCount: row.pendingCount, appliedBy: actor.id, appliedByName: actor.name, createdAt: new Date() })
            zeroed++
            m = await db.collection('members').findOne({ id: m.id })
          }
          if (row.demote) {
            // take back everything earned this riding year and stop new points until dues are cleared
            const card = await db.collection('rp_scorecards').findOne({ memberId: m.id, year })
            const yearRp = round2(Number(card?.total) || 0)
            const revert = yearRp > 0 ? -yearRp : 0
            const ch = revert < 0 ? await changeMemberPoints(db, m, revert, `Demoted: ${row.pendingCount} months of dues pending`, 'subscription-demotion', { appliedBy: actor.id }, { allowNegative: true }) : { applied: 0 }
            await db.collection('members').updateOne({ id: m.id }, { $set: { rpFrozenYear: year } })
            await db.collection('subscription_penalties').insertOne({ id: uuidv4(), memberId: m.id, memberName: m.name, year, kind: 'demotion', points: revert, applied: ch.applied, pendingCount: row.pendingCount, appliedBy: actor.id, appliedByName: actor.name, createdAt: new Date() })
            demoted++
          }
        }
        const parts = [`${penalised} penalty(ies)`, `${cancelledYears} year-RP cancellation(s)`, `${zeroed} RP zeroing`, `${demoted} demotion(s)`]
        return handleCORS(NextResponse.json({ message: `${parts.join(', ')} applied`, penalised, cancelledYears, zeroed, demoted }))
      }
      if (route === '/subscriptions/unfreeze' && method === 'POST') {
        const b = await request.json()
        await db.collection('members').updateOne({ id: b.memberId }, { $unset: { rpFrozenYear: '' } })
        return handleCORS(NextResponse.json({ message: 'Road Points enabled again' }))
      }
      return bad('Not found', 404)
    }




    // ==================== RP SHEET EXCEL EXPORT ====================
    if (route === '/admin/rp-export' && method === 'GET') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const memberId = new URL(request.url).searchParams.get('memberId')
      if (memberId) {
        const m = await db.collection('members').findOne({ id: memberId })
        if (!m) return handleCORS(NextResponse.json({ error: 'Member not found' }, { status: 404 }))
        return handleCORS(xlsxResponse(await buildMemberWorkbook(db, m), `RP-Sheet-${fileSafe(m.name)}.xlsx`))
      }
      const members = await scorecardMembers(db)
      return handleCORS(xlsxResponse(await buildBulkWorkbook(db, members), `ILTMC-RP-Sheet-All-Members-${todayStr()}.xlsx`))
    }
    if (route === '/member/rp-export' && method === 'GET') {
      const u = await authenticateRequest(request)
      if (!u || u.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: u.id })
      if (!me || (me.approvalStatus && me.approvalStatus !== 'approved')) return handleCORS(NextResponse.json({ error: 'Your membership is not approved yet' }, { status: 403 }))
      return handleCORS(xlsxResponse(await buildMemberWorkbook(db, me), `RP-Sheet-${fileSafe(me.name)}.xlsx`))
    }

    // ==================== MEMBER SCORECARD (self entry, needs approval) ====================
    if (route === '/member/scorecard' && (method === 'GET' || method === 'POST')) {
      const u = await authenticateRequest(request)
      if (!u || u.role !== 'member') return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const me = await db.collection('members').findOne({ accountId: u.id })
      if (!me || (me.approvalStatus && me.approvalStatus !== 'approved')) return handleCORS(NextResponse.json({ error: 'Your membership is not approved yet' }, { status: 403 }))
      const rules = await getScorecardRules(db)
      const currentYear = clubYear()
      if (method === 'POST') {
        const b = await request.json()
        const requestedYear = b.year === undefined || b.year === null || b.year === '' ? currentYear : Number(b.year)
        const maxYear = currentYear + 10
        if (!Number.isInteger(requestedYear) || requestedYear < MIN_RIDE_YEAR || requestedYear > maxYear) {
          return handleCORS(NextResponse.json({ error: `Choose a valid ride year (${MIN_RIDE_YEAR} to ${maxYear})` }, { status: 400 }))
        }
        const input = normalizeScorecardInput(rules, requestedYear, b.counts, b.km, b.modes)
        const exSet = await exemptionYearSet(db, me.id)
        const [existingSub, existingCard] = await Promise.all([
          db.collection('scorecard_submissions').findOne({ memberId: me.id, year: requestedYear }),
          db.collection('rp_scorecards').findOne({ memberId: me.id, year: requestedYear }),
        ])
        const exemptEvents = sanitizeExemptEvents(rules, requestedYear, existingSub?.exemptEvents ?? existingCard?.exemptEvents ?? [])
        const calc = calcScorecard(rules, input.counts, input.km, requestedYear, exSet.has(requestedYear), input.historical ? input.modes : undefined, exemptEvents)
        const setDoc = { memberId: me.id, memberName: me.name, year: requestedYear, counts: input.counts, km: input.km, total: calc.total, status: 'pending', note: '', submittedAt: new Date(), exemptEvents }
        const unsetDoc = { reviewedBy: '', reviewedByName: '', reviewedAt: '' }
        if (input.historical) setDoc.modes = input.modes
        else unsetDoc.modes = ''
        await db.collection('scorecard_submissions').updateOne({ memberId: me.id, year: requestedYear }, {
          $set: setDoc,
          $unset: unsetDoc,
          $setOnInsert: { id: uuidv4() }
        }, { upsert: true })
        return handleCORS(NextResponse.json({ message: `Submitted! Your ${requestedYear} scorecard will count once an admin, President or Secretary approves it.`, total: calc.total, year: requestedYear }))
      }
      const cards = await db.collection('rp_scorecards').find({ memberId: me.id }).sort({ year: -1 }).toArray()
      const subs = await db.collection('scorecard_submissions').find({ memberId: me.id }).sort({ year: -1 }).toArray()
      const shapeSub = (sub) => ({ year: sub.year, status: sub.status, counts: sub.counts, km: sub.km, modes: sub.modes || null, total: sub.total, note: sub.note || '', submittedAt: sub.submittedAt, reviewedByName: sub.reviewedByName || '', reviewedAt: sub.reviewedAt || null, exemptEvents: sanitizeExemptEvents(rules, sub.year, sub.exemptEvents) })
      const submissions = subs.map(shapeSub)
      return handleCORS(NextResponse.json({
        currentYear, rules: { milestones: rules.milestones, distance: rules.distance },
        historicalRules: HISTORICAL_EVENT_RULES,
        rankPoints: typeof me.rankPoints === 'number' ? me.rankPoints : 0, rank: me.rank || '',
        cards: cards.map(c => ({ year: c.year, counts: c.counts, km: c.km, modes: c.modes || null, partsA: c.partsA, partsB: c.partsB, totalA: c.totalA, totalB: c.totalB, total: c.total, exempted: !!c.exempted, exemptEvents: sanitizeExemptEvents(rules, c.year, c.exemptEvents) })),
        exemptYears: [...(await exemptionYearSet(db, me.id))],
        submissions,
        submission: submissions.find(s => s.year === currentYear) || null
      }))
    }

    // ==================== SCORECARD REVIEW (admins, President, Secretary) ====================
    if (route.startsWith('/scorecard-review')) {
      const rv = await scorecardReviewer(db, request)
      if (!rv) return handleCORS(NextResponse.json({ error: 'Not allowed' }, { status: 403 }))
      if (route === '/scorecard-review/access' && method === 'GET') return handleCORS(NextResponse.json({ canReview: true, role: rv.role }))
      if (route === '/scorecard-review/pending' && method === 'GET') {
        const rules = await getScorecardRules(db)
        const subs = await db.collection('scorecard_submissions').find({ status: 'pending' }).sort({ submittedAt: 1 }).toArray()
        // Batch the member and scorecard lookups: one query per submission made this
        // endpoint slow once the pending queue grew on the club's server.
        const ids = [...new Set(subs.map(sb => sb.memberId))]
        const [memberDocs, cards] = ids.length
          ? await Promise.all([
              db.collection('members').find({ id: { $in: ids } }).toArray(),
              db.collection('rp_scorecards').find({ memberId: { $in: ids } }).toArray(),
            ])
          : [[], []]
        const memberById = Object.fromEntries(memberDocs.map(m => [m.id, m]))
        const cardByMemberYear = Object.fromEntries(cards.map(c => [`${c.memberId}:${c.year}`, c]))
        const exMap = await exemptionYearMap(db, ids)
        const out = []
        for (const sb of subs) {
          const m = memberById[sb.memberId]
          if (!m) continue
          const card = cardByMemberYear[`${sb.memberId}:${sb.year}`]
          const exemptEvents = sanitizeExemptEvents(rules, sb.year, sb.exemptEvents ?? card?.exemptEvents ?? [])
          const c = calcScorecard(rules, sb.counts, sb.km, sb.year, (exMap.get(sb.memberId) || new Set()).has(sb.year), sb.modes, exemptEvents)
          out.push({
            id: sb.id, year: sb.year, member: scorecardMemberView(db, m), counts: sb.counts, km: sb.km, modes: sb.modes || null, partsA: c.partsA, partsB: c.partsB,
            total: c.total, previousTotal: card ? card.total : null, submittedAt: sb.submittedAt, own: rv.memberId === m.id, exemptEvents
          })
        }
        return handleCORS(NextResponse.json({ rules: { milestones: rules.milestones, distance: rules.distance }, historicalRules: HISTORICAL_EVENT_RULES, submissions: out, role: rv.role }))
      }
      if (route.startsWith('/scorecard-review/') && method === 'POST') {
        const sb = await db.collection('scorecard_submissions').findOne({ id: path[1] })
        if (!sb || sb.status !== 'pending') return handleCORS(NextResponse.json({ error: 'Submission not found or already reviewed' }, { status: 404 }))
        if (rv.memberId && rv.memberId === sb.memberId) return handleCORS(NextResponse.json({ error: 'You cannot review your own scorecard' }, { status: 403 }))
        const m = await db.collection('members').findOne({ id: sb.memberId })
        if (!m) return handleCORS(NextResponse.json({ error: 'Member not found' }, { status: 404 }))
        const action = path[2]
        const stamp = { reviewedBy: rv.id, reviewedByName: rv.name, reviewedAt: new Date() }
        if (action === 'approve') {
          const res = await applyScorecard(db, m, sb.year, sb.counts, sb.km, rv.id, undefined, sb.modes, sb.exemptEvents)
          await db.collection('scorecard_submissions').updateOne({ id: sb.id }, { $set: { status: 'approved', note: '', ...stamp } })
          return handleCORS(NextResponse.json({ message: `Approved. ${res.message}` }))
        }
        if (action === 'reject') {
          const b = await request.json().catch(() => ({}))
          await db.collection('scorecard_submissions').updateOne({ id: sb.id }, { $set: { status: 'rejected', note: String(b.note || '').slice(0, 200), ...stamp } })
          return handleCORS(NextResponse.json({ message: 'Submission rejected' }))
        }
      }
      return handleCORS(NextResponse.json({ error: 'Not found' }, { status: 404 }))
    }

    // ==================== YEARLY SCORECARD (admin) ====================
    if (route.startsWith('/admin/scorecard')) {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const bad = (msg, status = 400) => handleCORS(NextResponse.json({ error: msg }, { status }))

      if (route === '/admin/scorecard/rules' && method === 'GET') {
        const doc = await db.collection('scorecard_rules').findOne({ id: 'main' })
        return handleCORS(NextResponse.json({ ...(await getScorecardRules(db)), reviewersEnabled: !(doc && doc.reviewersEnabled === false) }))
      }
      if (route === '/admin/scorecard/rules' && method === 'PUT') {
        const b = await request.json()
        const cur = await getScorecardRules(db)
        const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d)
        const milestones = cur.milestones.map(m => {
          const x = (b.milestones || []).find(y => y.key === m.key) || {}
          return { ...m, mode: x.mode === 'flat' ? 'flat' : x.mode === 'each' ? 'each' : m.mode,
            pointsEach: Math.max(0, num(x.pointsEach, m.pointsEach)), minRequired: Math.max(0, Math.floor(num(x.minRequired, m.minRequired))),
            penalty: -Math.abs(num(x.penalty, m.penalty)), maxCounted: Math.max(0, Math.floor(num(x.maxCounted, m.maxCounted))) }
        })
        const distance = cur.distance.map(d => {
          const x = (b.distance || []).find(y => y.key === d.key) || {}
          return { ...d, per5k: Math.max(0, num(x.per5k, d.per5k)) }
        })
        await db.collection('scorecard_rules').updateOne({ id: 'main' }, { $set: { id: 'main', milestones, distance, ...(b.reviewersEnabled !== undefined ? { reviewersEnabled: !!b.reviewersEnabled } : {}), updatedAt: new Date() } }, { upsert: true })
        return handleCORS(NextResponse.json({ message: 'Scorecard rules saved' }))
      }
      if (route === '/admin/scorecard/rules/reset' && method === 'POST') {
        await db.collection('scorecard_rules').updateOne({ id: 'main' }, { $unset: { milestones: '', distance: '' } })
        return handleCORS(NextResponse.json({ message: 'Rules reset to the sheet values' }))
      }

      if (route === '/admin/scorecard' && method === 'GET') {
        const year = parseInt(new URL(request.url).searchParams.get('year')) || clubYear()
        const rules = await getScorecardRules(db)
        const members = await scorecardMembers(db)
        const cards = await db.collection('rp_scorecards').find({ year, memberId: { $in: members.map(m => m.id) } }).toArray()
        const byMember = Object.fromEntries(cards.map(c => [c.memberId, c]))
        const exMap = await exemptionYearMap(db, members.map(m => m.id))
        const rows = members.map(m => {
          const c = byMember[m.id]
          const exempted = (exMap.get(m.id) || new Set()).has(year)
          return {
            id: m.id, name: m.name, roadName: m.roadName || '', position: m.position || '', status: m.status || '',
            rank: m.rank || '', rankPoints: typeof m.rankPoints === 'number' ? m.rankPoints : 0,
            exempted,
            card: c ? { counts: c.counts || {}, km: c.km || {}, modes: c.modes || null, exemptEvents: sanitizeExemptEvents(rules, year, c.exemptEvents), total: c.total, updatedAt: c.updatedAt } : null
          }
        }).sort((a, b) => String(a.name).localeCompare(String(b.name)))
        const rdoc = await db.collection('scorecard_rules').findOne({ id: 'main' })
        return handleCORS(NextResponse.json({ year, rules: { ...rules, reviewersEnabled: !(rdoc && rdoc.reviewersEnabled === false) }, historicalRules: HISTORICAL_EVENT_RULES, members: rows }))
      }

      if (route.startsWith('/admin/scorecard/') && method === 'PUT') {
        const memberId = path[2]
        const b = await request.json()
        const year = parseInt(b.year)
        if (!year || year < MIN_RIDE_YEAR || year > 2100) return bad(`Choose a valid ride year (${MIN_RIDE_YEAR} onwards)`)
        const m = await db.collection('members').findOne({ id: memberId })
        if (!m) return bad('Member not found', 404)
        const res = await applyScorecard(db, m, year, b.counts, b.km, user.id, undefined, b.modes, b.exemptEvents)
        return handleCORS(NextResponse.json(res))
      }
      if (route.startsWith('/admin/scorecard/') && method === 'DELETE') {
        const memberId = path[2]
        const year = parseInt(new URL(request.url).searchParams.get('year'))
        const card = await db.collection('rp_scorecards').findOne({ memberId, year })
        if (!card) return bad('No scorecard saved for that year', 404)
        const m = await db.collection('members').findOne({ id: memberId })
        if (m && card.total) await changeMemberPoints(db, m, -card.total, `${year} scorecard removed`, 'scorecard', { appliedBy: user.id, scorecardYear: year })
        await db.collection('rp_scorecards').deleteOne({ memberId, year })
        return handleCORS(NextResponse.json({ message: `${year} scorecard removed and its points reversed` }))
      }
      return bad('Not found', 404)
    }

    // ==================== YEARLY EXECUTIVE ELECTIONS ====================
    if ((route === '/elections' || route.startsWith('/elections/')) && method === 'GET') {
      const u = await authenticateRequest(request)
      if (!u) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      if (!['super_admin', 'admin', 'member'].includes(u.role)) {
        return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 403 }))
      }
      let electionActor = null
      if (['super_admin', 'admin'].includes(u.role)) {
        electionActor = { role: 'admin', id: u.id, name: u.name || 'Admin' }
      } else {
        const member = await db.collection('members').findOne({ accountId: u.id })
        if (member) electionActor = { role: 'member', id: member.id, member, name: member.name || 'Member' }
      }
      if (!electionActor) return handleCORS(NextResponse.json({ error: 'Profile not found' }, { status: 404 }))
      const now = new Date()
      const canManage = canManageElections(electionActor)

      const presentElection = async (election) => {
        const votes = await db.collection('election_votes').find({ electionId: election.id }).toArray()
        const memberIds = new Set()
        for (const ids of Object.values(election.candidates || {})) for (const id of ids || []) memberIds.add(id)
        for (const v of votes) { memberIds.add(v.voterId); memberIds.add(v.candidateId) }
        const memberDocs = memberIds.size
          ? await db.collection('members').find({ id: { $in: [...memberIds] } })
              .project({ _id: 0, id: 1, name: 1, roadName: 1, chapter: 1, position: 1 }).toArray()
          : []
        const byId = new Map(memberDocs.map((m) => [m.id, m]))
        const phase = electionPhase(election, now)
        const window = electionWindow(election)
        const myBallot = {}
        if (electionActor.role === 'member') {
          for (const v of votes) if (v.voterId === electionActor.id) myBallot[v.position] = v.candidateId
        }
        const overview = EXEC_POSITIONS.map((p) => ({ key: p.key, label: p.label }))
        return {
          id: election.id,
          year: election.year,
          status: election.status,
          phase,
          votingDate: electionVotingDay(election),
          isDefaultVotingDate: !isValidVotingDate(election.votingDate),
          votingStartAt: window.start.toISOString(),
          votingEndAt: window.end.toISOString(),
          votingStartLabel: formatIstDateTime(window.start),
          votingEndLabel: formatIstDateTime(window.end),
          publishedAt: election.publishedAt || null,
          closedAt: election.closedAt || null,
          updatedAt: election.updatedAt || null,
          positions: overview,
          myBallot,
          // Results are published to members only after voting is closed; the admin, President
          // and Vice President see the live voting ratio and each voter's name at all times.
          results: (canManage || phase === 'closed') ? tallyElection(election, votes, byId).map((seat) => ({
            ...seat,
            candidates: seat.candidates.map((c) => {
              const m = byId.get(c.id)
              return { ...c, position: m?.position || '', roadName: m?.roadName || '', chapter: m?.chapter || '' }
            }),
          })) : null,
          turnout: (canManage || phase === 'closed') ? await (async () => {
            const voted = new Set(votes.map((v) => v.voterId)).size
            const eligible = (await db.collection('members').find({ memberType: 'member' }).project({ _id: 0, id: 1, memberType: 1, approvalStatus: 1 }).toArray())
              .filter(isRegisteredMember).length
            return { voted, eligible, percent: eligible > 0 ? Math.round((voted / eligible) * 1000) / 10 : 0 }
          })() : null,
        }
      }

      const all = await db.collection('elections').find({}).sort({ year: -1 }).toArray()
      const visible = canManage ? all : all.filter((e) => e.status !== 'draft')
      const voteTotals = await db.collection('election_votes').aggregate([
        { $group: { _id: '$electionId', count: { $sum: 1 } } },
      ]).toArray()
      const voteCountById = new Map(voteTotals.map((r) => [r._id, r.count]))
      const summary = visible.map((e) => ({
        id: e.id, year: e.year, status: e.status, phase: electionPhase(e, now),
        votes: voteCountById.get(e.id) || 0,
      }))
      const requestedYear = parseInt(new URL(request.url).searchParams.get('year'), 10)
      const thisYear = clubYear(now)
      const chosen = visible.find((e) => e.year === requestedYear)
        || visible.find((e) => e.year === thisYear)
        || visible[0]
        || null
      // There are no pre-set candidates: any registered member can be voted for, so the ballot lists all of them.
      const ballotMembers = await db.collection('members')
        .find({ memberType: 'member', $or: [{ approvalStatus: 'approved' }, { approvalStatus: { $exists: false } }] })
        .project({ _id: 0, id: 1, name: 1, position: 1, chapter: 1 })
        .sort({ name: 1 }).toArray()
      const registeredVoters = ballotMembers.length
      // Year-wise archive of published results and winners, visible to every member.
      const history = (await db.collection('election_history').find({}).sort({ year: -1 }).toArray())
        .map(({ _id, ...rec }) => rec)

      return handleCORS(NextResponse.json({
        history,
        today: clubToday(now),
        votingDay: votingDayFor(thisYear).slice(5),
        canManage,
        me: {
          role: electionActor.role,
          id: electionActor.id,
          name: electionActor.name,
          registered: electionActor.role === 'admin' ? false : isRegisteredMember(electionActor.member),
          currentSeat: electionActor.role === 'member' ? positionForMember(electionActor.member) : null,
          currentSeatLabel: electionActor.role === 'member' ? positionLabel(positionForMember(electionActor.member)) : '',
          isPresident: electionActor.role === 'member' && positionForMember(electionActor.member) === 'president',
        },
        elections: summary,
        ballotMembers: electionActor.role === 'member' ? ballotMembers : [],
        registeredVoters,
        selected: chosen ? await presentElection(chosen) : null,
      }))
    }

    if (route === '/elections' && method === 'POST') {
      const u = await authenticateRequest(request)
      if (!u) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      let actor = null
      if (['super_admin', 'admin'].includes(u.role)) actor = { role: 'admin', id: u.id, name: u.name || 'Admin' }
      else if (u.role === 'member') {
        const member = await db.collection('members').findOne({ accountId: u.id })
        if (member) actor = { role: 'member', id: member.id, member, name: member.name }
      }
      if (!canManageElections(actor)) {
        return handleCORS(NextResponse.json({ error: 'Only the admin, President or Vice President can arrange elections' }, { status: 403 }))
      }
      const body = await request.json().catch(() => ({}))
      const year = parseInt(body.year, 10)
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return handleCORS(NextResponse.json({ error: 'Enter a valid election year' }, { status: 400 }))
      }
      const existing = await db.collection('elections').findOne({ year })
      if (existing) return handleCORS(NextResponse.json({ message: `Election for ${year} already exists`, id: existing.id, year }))
      const now = new Date()
      const election = {
        id: uuidv4(),
        year,
        status: 'draft',
        createdBy: actor.id,
        createdByName: actor.name || '',
        createdAt: now,
        updatedAt: now,
      }
      try {
        await db.collection('elections').insertOne(election)
      } catch (e) {
        const again = await db.collection('elections').findOne({ year })
        if (again) return handleCORS(NextResponse.json({ message: `Election for ${year} already exists`, id: again.id, year }))
        throw e
      }
      return handleCORS(NextResponse.json({ message: `Election ${year} created as a draft`, id: election.id, year }, { status: 201 }))
    }

    if (route.startsWith('/elections/') && path[2] === 'vote' && method === 'POST') {
      const u = await authenticateRequest(request)
      if (!u || u.role !== 'member') return handleCORS(NextResponse.json({ error: 'Only registered members can vote' }, { status: 403 }))
      const voter = await db.collection('members').findOne({ accountId: u.id })
      if (!isRegisteredMember(voter)) {
        return handleCORS(NextResponse.json({ error: 'Only registered members can vote' }, { status: 403 }))
      }
      const election = await db.collection('elections').findOne({ id: path[1] })
      if (!election) return handleCORS(NextResponse.json({ error: 'Election not found' }, { status: 404 }))
      const body = await request.json().catch(() => ({}))
      const candidate = body.candidateId ? await db.collection('members').findOne({ id: body.candidateId }) : null
      const check = validateBallot({ election, voter, position: body.position, candidateId: body.candidateId, candidate, now: new Date() })
      if (!check.ok) return handleCORS(NextResponse.json({ error: check.error }, { status: 400 }))
      const now = new Date()
      await db.collection('election_votes').updateOne(
        { electionId: election.id, voterId: voter.id, position: body.position },
        {
          $set: { candidateId: body.candidateId, updatedAt: now },
          $setOnInsert: { id: uuidv4(), electionId: election.id, year: election.year, voterId: voter.id, position: body.position, castAt: now },
        },
        { upsert: true }
      )
      const label = positionLabel(body.position)
      return handleCORS(NextResponse.json({ message: `Vote recorded for ${label}`, position: body.position, candidateId: body.candidateId }))
    }

    if (route.startsWith('/elections/') && path[2] === 'tiebreak' && method === 'POST') {
      const u = await authenticateRequest(request)
      if (!u || u.role !== 'member') return handleCORS(NextResponse.json({ error: 'Only the current President can break a tie' }, { status: 403 }))
      const president = await db.collection('members').findOne({ accountId: u.id })
      const election = await db.collection('elections').findOne({ id: path[1] })
      if (!election) return handleCORS(NextResponse.json({ error: 'Election not found' }, { status: 404 }))
      const body = await request.json().catch(() => ({}))
      const votes = await db.collection('election_votes').find({ electionId: election.id }).toArray()
      const memberIds = new Set()
      for (const v of votes) { memberIds.add(v.voterId); memberIds.add(v.candidateId) }
      if (body.candidateId) memberIds.add(body.candidateId)
      const memberDocs = await db.collection('members').find({ id: { $in: [...memberIds] } })
        .project({ _id: 0, id: 1, name: 1 }).toArray()
      const byId = new Map(memberDocs.map((m) => [m.id, m]))
      const results = tallyElection(election, votes, byId)
      const check = validateTiebreak({ election, president, position: body.position, candidateId: body.candidateId, results, now: new Date() })
      if (!check.ok) return handleCORS(NextResponse.json({ error: check.error }, { status: 400 }))
      const now = new Date()
      await db.collection('elections').updateOne(
        { id: election.id },
        { $set: { [`tiebreaks.${body.position}`]: { candidateId: body.candidateId, byId: president.id, byName: president.name || 'President', at: now }, updatedAt: now } }
      )
      const closedElection = await db.collection('elections').findOne({ id: election.id })
      await syncElectionOutcome(db, closedElection, now)
      const winnerName = byId.get(body.candidateId)?.name || 'Tied member'
      return handleCORS(NextResponse.json({
        message: `Tie broken: ${winnerName} wins ${positionLabel(body.position)}`,
        position: body.position, candidateId: body.candidateId,
      }))
    }

    if (route.startsWith('/elections/') && method === 'DELETE') {
      const u = await authenticateRequest(request)
      if (!u) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      let actor = null
      if (['super_admin', 'admin'].includes(u.role)) actor = { role: 'admin', id: u.id, name: u.name || 'Admin' }
      else if (u.role === 'member') {
        const member = await db.collection('members').findOne({ accountId: u.id })
        if (member) actor = { role: 'member', id: member.id, member, name: member.name }
      }
      if (!canManageElections(actor)) {
        return handleCORS(NextResponse.json({ error: 'Only the admin, President or Vice President can delete elections' }, { status: 403 }))
      }
      const election = await db.collection('elections').findOne({ id: path[1] })
      if (!election) return handleCORS(NextResponse.json({ error: 'Election not found' }, { status: 404 }))
      const votes = await db.collection('election_votes').find({ electionId: election.id }).toArray()
      const historyRecord = await db.collection('election_history').findOne({ $or: [{ electionId: election.id }, { year: election.year }] })
      const winners = historyRecord?.winners?.length
        ? historyRecord.winners
        : electionWinners(tallyElection(election, votes, new Map()))
      const now = new Date()
      for (const w of winners) {
        // Undo the office this election gave, unless the member's role was changed since.
        await db.collection('members').updateOne(
          { id: w.memberId, position: w.label },
          { $set: { position: 'Member', updatedAt: now } }
        )
      }
      await db.collection('election_votes').deleteMany({ electionId: election.id })
      await db.collection('election_history').deleteMany({ $or: [{ electionId: election.id }, { year: election.year }] })
      await db.collection('elections').deleteOne({ id: election.id })
      return handleCORS(NextResponse.json({
        message: `${election.year} election deleted along with ${votes.length} vote${votes.length === 1 ? '' : 's'}`,
        year: election.year, votesDeleted: votes.length,
      }))
    }

    if (route.startsWith('/elections/') && method === 'PUT') {
      const u = await authenticateRequest(request)
      if (!u) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      let actor = null
      if (['super_admin', 'admin'].includes(u.role)) actor = { role: 'admin', id: u.id, name: u.name || 'Admin' }
      else if (u.role === 'member') {
        const member = await db.collection('members').findOne({ accountId: u.id })
        if (member) actor = { role: 'member', id: member.id, member, name: member.name }
      }
      if (!canManageElections(actor)) {
        return handleCORS(NextResponse.json({ error: 'Only the admin, President or Vice President can arrange elections' }, { status: 403 }))
      }
      const election = await db.collection('elections').findOne({ id: path[1] })
      if (!election) return handleCORS(NextResponse.json({ error: 'Election not found' }, { status: 404 }))
      const body = await request.json().catch(() => ({}))
      const update = { updatedAt: new Date(), updatedBy: actor.id }

      if (body.votingDate !== undefined) {
        if (body.votingDate === null || body.votingDate === '') {
          update.votingDate = null
        } else {
          if (!isValidVotingDate(body.votingDate)) {
            return handleCORS(NextResponse.json({ error: 'Enter a valid voting date (YYYY-MM-DD)' }, { status: 400 }))
          }
          if (Number(body.votingDate.slice(0, 4)) !== Number(election.year)) {
            return handleCORS(NextResponse.json({ error: `Voting date must be in ${election.year}` }, { status: 400 }))
          }
          update.votingDate = body.votingDate
          update.votingStartAt = null
          update.votingEndAt = null
        }
      }

      if (body.votingStartAt !== undefined || body.votingEndAt !== undefined) {
        const start = parseElectionDateTime(body.votingStartAt)
        const end = parseElectionDateTime(body.votingEndAt)
        if (!start || !end) {
          return handleCORS(NextResponse.json({ error: 'Enter a valid voting start and end time' }, { status: 400 }))
        }
        if (clubYear(start) !== Number(election.year) || clubYear(end) !== Number(election.year)) {
          return handleCORS(NextResponse.json({ error: `Voting start and end time must be in ${election.year}` }, { status: 400 }))
        }
        if (end.getTime() <= start.getTime()) {
          return handleCORS(NextResponse.json({ error: 'Voting end time must be after the start time' }, { status: 400 }))
        }
        update.votingStartAt = start.toISOString()
        update.votingEndAt = end.toISOString()
      }

      if (body.status !== undefined) {
        if (!ELECTION_STATUSES.includes(body.status)) {
          return handleCORS(NextResponse.json({ error: 'Invalid election status' }, { status: 400 }))
        }
        update.status = body.status
        if (body.status === 'active' && election.status !== 'active') update.publishedAt = new Date()
        if (body.status === 'closed') update.closedAt = new Date()
        if (body.status !== 'closed') update.closedAt = null
      }

      // Reopening voting starts fresh: any earlier tie-break is cleared.
      const updateOp = update.status === 'active' ? { $set: update, $unset: { tiebreaks: '' } } : { $set: update }
      await db.collection('elections').updateOne({ id: election.id }, updateOp)
      if (update.status === 'closed') {
        const closedElection = await db.collection('elections').findOne({ id: election.id })
        await syncElectionOutcome(db, closedElection, update.closedAt || new Date())
      } else if (update.status === 'active' && election.status === 'closed') {
        // Reopened voting hides results again, so the archived year is withdrawn.
        await db.collection('election_history').deleteOne({ electionId: election.id })
      }
      const nextWindow = electionWindow({ ...election, ...update })
      const startLabel = formatIstDateTime(nextWindow.start)
      const endLabel = formatIstDateTime(nextWindow.end)
      const message = update.status === 'active' && election.status !== 'active'
        ? `Election published — voting opens ${startLabel} and closes ${endLabel}`
        : update.status === 'closed' ? 'Voting closed — results are now visible to all members'
          : update.status === 'active' ? `Voting reopened — closes ${endLabel}`
            : (body.votingDate !== undefined || body.votingStartAt !== undefined || body.votingEndAt !== undefined)
              ? `Voting will open ${startLabel} and close ${endLabel}` : 'Election saved'
      return handleCORS(NextResponse.json({ message }))
    }

    // ==================== CLEAR CACHE (admin) ====================
    if (route === '/admin/clear-cache' && method === 'POST') {
      const user = await authenticateRequest(request)
      if (!user || !['super_admin', 'admin'].includes(user.role)) return handleCORS(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
      const cleared = { captchas: await db.collection('captchas').countDocuments(), onlineStatuses: onlineUsers.size }
      await db.collection('captchas').deleteMany({})
      onlineUsers.clear()
      emailTransporter = null
      try { revalidatePath('/', 'layout'); cleared.pagesRefreshed = true } catch (e) { cleared.pagesRefreshed = false }
      return handleCORS(NextResponse.json({ message: 'Server cache cleared', cleared }))
    }

    // Route not found
    return handleCORS(NextResponse.json(
      { error: `Route ${route} not found` }, 
      { status: 404 }
    ))

  } catch (error) {
    console.error('API Error:', error)
    return handleCORS(NextResponse.json(
      { error: "Internal server error", details: error.message }, 
      { status: 500 }
    ))
  }
}

export const dynamic = 'force-dynamic'
export const revalidate = 0

// Export all HTTP methods
export const GET = handleRoute
export const POST = handleRoute
export const PUT = handleRoute
export const DELETE = handleRoute
export const PATCH = handleRoute
