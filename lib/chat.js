import jwt from 'jsonwebtoken'

// Shared chat helpers: identity, presence, message shaping and the SSE stream registry.
// Chat identity is always the member document's `id`; legacy rows may still carry the
// account (JWT) id, so every read maps both to the member id.

export const CHAT_PROTOCOL_VERSION = 1
export const ONLINE_WINDOW_MS = 70 * 1000
export const MAX_MESSAGE_LENGTH = 2000
export const MAX_STREAMS_PER_MEMBER = 4
export const MAX_STREAM_BUFFER_BYTES = 256 * 1024
export const STREAM_POLL_MS = 500
export const STREAM_PING_MS = 15000
export const PRESENCE_POLL_MS = 5000
export const SEND_LIMIT = 30
export const SEND_WINDOW_MS = 60 * 1000

const JWT_SECRET = process.env.JWT_SECRET || 'iltmc-super-secret-key-2013'
const UNSEEN_LIMIT = 400

export function getChatAuth(request) {
  const authHeader = request.headers.get('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null
  try {
    return jwt.verify(authHeader.substring(7), JWT_SECRET)
  } catch (e) {
    return null
  }
}

export async function resolveChatMember(db, user) {
  if (!user || user.role !== 'member') return null
  const member = await db.collection('members').findOne(
    { accountId: user.id },
    { projection: { _id: 0, id: 1, accountId: 1, name: 1, roadName: 1, approvalStatus: 1, status: 1, updatedAt: 1, lastSeen: 1 } }
  )
  const memberId = member?.id || user.id
  return {
    accountId: user.id,
    memberId,
    name: member?.name || user.name || 'Member',
    roadName: member?.roadName || '',
    member,
  }
}

export function idsOf(...values) {
  return [...new Set(values.flat().filter(Boolean))]
}

export function toTime(value) {
  if (!value) return 0
  const d = value instanceof Date ? value : new Date(value)
  const t = d.getTime()
  return Number.isNaN(t) ? 0 : t
}

export function isRecentlyOnline(lastSeen, now = Date.now()) {
  const t = toTime(lastSeen)
  return t > 0 && now - t < ONLINE_WINDOW_MS
}

export async function touchPresence(db, memberId) {
  await db.collection('members').updateOne(
    { id: memberId },
    { $set: { lastSeen: new Date(), isOnline: true } }
  )
}

export async function onlineMembers(db, now = Date.now()) {
  const rows = await db.collection('members')
    .find({ lastSeen: { $gte: new Date(now - ONLINE_WINDOW_MS) } })
    .project({ _id: 0, id: 1, lastSeen: 1 })
    .limit(1000)
    .toArray()
  return rows.filter((m) => m.id).map((m) => ({ id: m.id, lastSeen: m.lastSeen }))
}

export function pictureUrl(m) {
  if (!m || !m.id) return ''
  const v = m.updatedAt ? new Date(m.updatedAt).getTime() : 0
  return `/api/members/${m.id}/picture?v=${v}`
}

export async function canonicalIdMap(db, rawIds, seed) {
  const map = new Map(seed || [])
  const unknown = idsOf(rawIds).filter((id) => !map.has(id))
  if (!unknown.length) return map
  const members = await db.collection('members')
    .find({ $or: [{ id: { $in: unknown } }, { accountId: { $in: unknown } }] })
    .project({ _id: 0, id: 1, accountId: 1 })
    .toArray()
  for (const m of members) {
    if (m.accountId) map.set(m.accountId, m.id)
    if (m.id) map.set(m.id, m.id)
  }
  return map
}

export function presentMessage(doc, idMap) {
  const canonical = (id) => idMap.get(id) || id
  return {
    id: doc.id,
    clientId: doc.clientId || null,
    senderId: canonical(doc.senderId),
    receiverId: canonical(doc.receiverId),
    senderName: doc.senderName || '',
    message: doc.message,
    read: !!doc.read,
    createdAt: doc.createdAt,
    readAt: doc.readAt || null,
  }
}

export async function findPartner(db, partnerId) {
  if (!partnerId) return null
  return db.collection('members').findOne(
    { $or: [{ id: partnerId }, { accountId: partnerId }] },
    { projection: { _id: 0, id: 1, accountId: 1, name: 1, roadName: 1, updatedAt: 1, lastSeen: 1, approvalStatus: 1 } }
  )
}

export function threadIds(me, partner, partnerId) {
  return {
    myIds: idsOf(me.memberId, me.accountId),
    partnerIds: idsOf(partner?.id, partner?.accountId, partnerId),
  }
}

export async function buildConversations(db, me) {
  const myIds = idsOf(me.memberId, me.accountId)
  const mySet = new Set(myIds)
  const messages = await db.collection('chat_messages')
    .find({ $or: [{ senderId: { $in: myIds } }, { receiverId: { $in: myIds } }] })
    .sort({ createdAt: -1 })
    .limit(UNSEEN_LIMIT)
    .project({ _id: 0, senderId: 1, receiverId: 1, message: 1, read: 1, createdAt: 1 })
    .toArray()
  if (!messages.length) return []

  const rawPartners = messages.map((m) => (mySet.has(m.senderId) ? m.receiverId : m.senderId))
  const idMap = await canonicalIdMap(db, rawPartners, myIds.map((id) => [id, me.memberId]))
  const partnerIds = idsOf(rawPartners.map((id) => idMap.get(id) || id)).filter((id) => !mySet.has(id))
  const partners = partnerIds.length
    ? await db.collection('members')
      .find({ id: { $in: partnerIds } })
      .project({ _id: 0, id: 1, name: 1, roadName: 1, updatedAt: 1, lastSeen: 1 })
      .toArray()
    : []
  const partnerById = new Map(partners.map((p) => [p.id, p]))

  const conversations = new Map()
  for (const msg of messages) {
    const partnerId = idMap.get(mySet.has(msg.senderId) ? msg.receiverId : msg.senderId) || (mySet.has(msg.senderId) ? msg.receiverId : msg.senderId)
    if (mySet.has(partnerId)) continue
    let conv = conversations.get(partnerId)
    if (!conv) {
      conv = {
        partnerId,
        lastMessage: msg.message || '',
        lastMessageTime: msg.createdAt,
        unreadCount: 0,
        unread: 0,
      }
      conversations.set(partnerId, conv)
    }
    if (mySet.has(msg.receiverId) && !msg.read) {
      conv.unreadCount += 1
      conv.unread += 1
    }
  }

  const now = Date.now()
  return Array.from(conversations.values()).map((conv) => {
    const p = partnerById.get(conv.partnerId)
    return {
      ...conv,
      partnerName: p?.name || 'Unknown',
      partnerRoadName: p?.roadName || '',
      partnerPicture: p ? pictureUrl(p) : '',
      isOnline: isRecentlyOnline(p?.lastSeen, now),
      lastSeen: p?.lastSeen || null,
    }
  })
}

export async function buildContacts(db, me) {
  const members = await db.collection('members')
    .find({
      status: { $in: ['active', 'veteran'] },
      id: { $ne: me.memberId },
      approvalStatus: { $nin: ['pending', 'form_submitted', 'rejected'] },
    })
    .project({ _id: 0, id: 1, name: 1, roadName: 1, rank: 1, updatedAt: 1, lastSeen: 1 })
    .sort({ name: 1 })
    .limit(1000)
    .toArray()
  const now = Date.now()
  return members.map((m) => ({
    id: m.id,
    name: m.name,
    roadName: m.roadName || '',
    rank: m.rank || '',
    picture: pictureUrl(m),
    isOnline: isRecentlyOnline(m.lastSeen, now),
    lastSeen: m.lastSeen || null,
  }))
}

export function takeSendToken(memberId, now = Date.now()) {
  if (!globalThis.__iltmcChatSendTokens) globalThis.__iltmcChatSendTokens = new Map()
  const tokens = globalThis.__iltmcChatSendTokens.get(memberId) || []
  const fresh = tokens.filter((t) => now - t < SEND_WINDOW_MS)
  if (fresh.length >= SEND_LIMIT) {
    globalThis.__iltmcChatSendTokens.set(memberId, fresh)
    return false
  }
  fresh.push(now)
  globalThis.__iltmcChatSendTokens.set(memberId, fresh)
  return true
}

function streamHub() {
  if (!globalThis.__iltmcChatStreams) globalThis.__iltmcChatStreams = new Map()
  return globalThis.__iltmcChatStreams
}

export function registerStream(memberId, conn) {
  const hub = streamHub()
  let set = hub.get(memberId)
  if (!set) {
    set = new Set()
    hub.set(memberId, set)
  }
  if (set.size >= MAX_STREAMS_PER_MEMBER) return false
  set.add(conn)
  return true
}

export function unregisterStream(memberId, conn) {
  const hub = streamHub()
  const set = hub.get(memberId)
  if (!set) return
  set.delete(conn)
  if (!set.size) hub.delete(memberId)
}

export function streamCount() {
  let n = 0
  for (const set of streamHub().values()) n += set.size
  return n
}

export function sseFrame(event, data, id) {
  let frame = ''
  if (id) frame += `id: ${id}\n`
  if (event) frame += `event: ${event}\n`
  return `${frame}data: ${JSON.stringify(data)}\n\n`
}
