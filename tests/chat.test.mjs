import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { MongoClient } from 'mongodb'
import bcrypt from 'bcryptjs'

// End-to-end live chat tests against a running app and its MongoDB.
// Run: node --test tests/chat.test.mjs   (app at CHAT_TEST_URL, default http://127.0.0.1:3000)

const BASE = process.env.CHAT_TEST_URL || 'http://127.0.0.1:3000'

function loadEnv() {
  try {
    const env = {}
    for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      if (!line || line.startsWith('#') || !line.includes('=')) continue
      const i = line.indexOf('=')
      env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')
    }
    return env
  } catch (e) {
    return {}
  }
}

const env = loadEnv()
const mongoUrl = env.MONGO_URL || process.env.MONGO_URL
const dbName = env.DB_NAME || process.env.DB_NAME || 'iltmc'
const client = new MongoClient(mongoUrl)
let db
const created = { userIds: [], memberIds: [], emails: [] }
const streams = []

async function seedMember(tag, { lastSeen } = {}) {
  const accountId = randomUUID()
  const memberId = randomUUID()
  const email = `chat-test-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.invalid`
  const password = 'TestPass123!'
  const passwordHash = await bcrypt.hash(password, 4)
  const user = { id: accountId, email, password: passwordHash, role: 'member', name: `Chat Test ${tag}` }
  const member = {
    id: memberId,
    accountId,
    name: `Chat Test ${tag}`,
    roadName: `Tester ${tag}`,
    rank: 'Member',
    status: 'active',
    approvalStatus: 'approved',
    createdAt: new Date(),
    updatedAt: new Date(),
  }
  if (lastSeen) member.lastSeen = lastSeen
  await db.collection('users').insertOne(user)
  await db.collection('members').insertOne(member)
  created.userIds.push(accountId)
  created.memberIds.push(memberId)
  created.emails.push(email)

  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  assert.equal(res.status, 200, 'test member can log in')
  const data = await res.json()
  return { tag, accountId, memberId, email, token: data.token, auth: { Authorization: `Bearer ${data.token}` } }
}

function parseFrame(raw) {
  let event = 'message'
  let id = null
  const dataLines = []
  for (const line of raw.split('\n')) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('id:')) id = line.slice(3).trim()
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
  }
  if (!dataLines.length) return null
  try {
    return { event, id, data: JSON.parse(dataLines.join('\n')) }
  } catch (e) {
    return null
  }
}

function openStream(member, { since } = {}) {
  const controller = new AbortController()
  const events = []
  const waiters = []
  const url = `${BASE}/api/chat/stream${since ? `?since=${encodeURIComponent(since)}` : ''}`
  const response = fetch(url, { headers: member.auth, signal: controller.signal })
  const ready = response.then(async (res) => {
    if (!res.ok || !res.body) return res
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    ;(async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let idx
          while ((idx = buffer.indexOf('\n\n')) !== -1) {
            const raw = buffer.slice(0, idx)
            buffer = buffer.slice(idx + 2)
            const ev = parseFrame(raw)
            if (!ev) continue
            events.push(ev)
            for (const w of [...waiters]) {
              if (w.match(ev)) {
                waiters.splice(waiters.indexOf(w), 1)
                w.resolve(ev)
              }
            }
          }
        }
      } catch (e) { /* aborted */ }
    })()
    return res
  })
  const waitFor = (match, timeoutMs = 6000, fromIndex = 0) => {
    const existing = events.slice(fromIndex).find(match)
    if (existing) return Promise.resolve(existing)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = waiters.indexOf(waiter)
        if (i >= 0) waiters.splice(i, 1)
        reject(new Error(`timed out after ${timeoutMs}ms waiting for stream event`))
      }, timeoutMs)
      const waiter = {
        match,
        resolve: (ev) => { clearTimeout(timer); resolve(ev) },
      }
      waiters.push(waiter)
    })
  }
  const close = () => { try { controller.abort() } catch (e) { /* already closed */ } }
  const handle = { ready, events, waitFor, close }
  streams.push(handle)
  return handle
}

async function send(from, toMemberId, message, clientId = randomUUID()) {
  const res = await fetch(`${BASE}/api/chat/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...from.auth },
    body: JSON.stringify({ receiverId: toMemberId, message, clientId }),
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data, clientId }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let alice, bob, carol, dave

before(async () => {
  await client.connect()
  db = client.db(dbName)
  alice = await seedMember('alice')
  bob = await seedMember('bob')
  carol = await seedMember('carol', { lastSeen: new Date(Date.now() - 10 * 60 * 1000) })
  dave = await seedMember('dave')
})

after(async () => {
  for (const s of streams) s.close()
  await sleep(200)
  if (db) {
    const ids = [...created.memberIds, ...created.userIds]
    await db.collection('chat_messages').deleteMany({ $or: [{ senderId: { $in: ids } }, { receiverId: { $in: ids } }] })
    await db.collection('users').deleteMany({ email: { $in: created.emails } })
    await db.collection('members').deleteMany({ id: { $in: created.memberIds } })
  }
  await client.close()
})

test('two clients: message is delivered over SSE in under a second, versioned, with ids', async () => {
  const aliceStream = openStream(alice)
  const bobStream = openStream(bob)
  assert.equal((await aliceStream.ready).status, 200)
  assert.equal((await bobStream.ready).status, 200)
  const hello = await bobStream.waitFor((e) => e.event === 'hello')
  assert.equal(hello.data.v, 1)
  assert.equal(hello.data.userId, bob.memberId)

  const started = Date.now()
  const sent = await send(alice, bob.memberId, 'hello bob')
  assert.equal(sent.status, 200)
  assert.equal(sent.data.v, 1)
  const delivered = await bobStream.waitFor((e) => e.event === 'message' && e.data.message.id === sent.data.id, 3000)
  const elapsed = Date.now() - started
  const msg = delivered.data.message
  assert.ok(elapsed < 1000, `delivery took ${elapsed}ms, expected < 1000ms`)
  assert.equal(delivered.data.v, 1)
  assert.equal(delivered.id, msg.id)
  assert.equal(msg.senderId, alice.memberId)
  assert.equal(msg.receiverId, bob.memberId)
  assert.equal(msg.clientId, sent.clientId)
  assert.equal(msg.message, 'hello bob')
  assert.ok(msg.createdAt, 'message has createdAt')

  const echoed = await aliceStream.waitFor((e) => e.event === 'message' && e.data.message.id === sent.data.id, 3000)
  assert.equal(echoed.data.message.senderId, alice.memberId)
})

test('conversation list uses member id, unread count updates, history marks read and maps legacy account ids', async () => {
  // legacy row written the old way: account ids instead of member ids
  const legacy = {
    id: randomUUID(),
    senderId: alice.accountId,
    senderName: alice.tag,
    receiverId: bob.accountId,
    message: 'legacy hello',
    read: false,
    createdAt: new Date(),
  }
  await db.collection('chat_messages').insertOne(legacy)

  const convRes = await fetch(`${BASE}/api/chat/conversations`, { headers: bob.auth })
  assert.equal(convRes.status, 200)
  const { v, conversations } = await convRes.json()
  assert.equal(v, 1)
  const conv = conversations.find((c) => c.partnerId === alice.memberId)
  assert.ok(conv, 'conversation keyed by alice member id')
  assert.equal(conv.partnerName, 'Chat Test alice')
  assert.ok(conv.unreadCount >= 2, `expected at least 2 unread, got ${conv.unreadCount}`)

  const histRes = await fetch(`${BASE}/api/chat/messages/${alice.memberId}`, { headers: bob.auth })
  assert.equal(histRes.status, 200)
  const hist = await histRes.json()
  assert.equal(hist.v, 1)
  const legacyOut = hist.messages.find((m) => m.id === legacy.id)
  assert.ok(legacyOut, 'legacy message returned')
  assert.equal(legacyOut.senderId, alice.memberId, 'legacy account id normalized to member id')
  assert.equal(legacyOut.receiverId, bob.memberId)
  const helloOut = hist.messages.find((m) => m.message === 'hello bob')
  assert.equal(helloOut.read, true, 'incoming messages marked read')

  const after = await (await fetch(`${BASE}/api/chat/conversations`, { headers: bob.auth })).json()
  const convAfter = after.conversations.find((c) => c.partnerId === alice.memberId)
  assert.equal(convAfter.unreadCount, 0)

  const row = await db.collection('chat_messages').findOne({ id: legacy.id })
  assert.equal(row.read, true)
})

test('presence: heartbeat marks online, stale member is offline, stream pushes presence', async () => {
  const hb = await fetch(`${BASE}/api/member/heartbeat`, { method: 'POST', headers: alice.auth })
  assert.equal(hb.status, 200)

  const contactsRes = await fetch(`${BASE}/api/chat/contacts`, { headers: bob.auth })
  assert.equal(contactsRes.status, 200)
  const { contacts } = await contactsRes.json()
  const a = contacts.find((c) => c.id === alice.memberId)
  const c = contacts.find((x) => x.id === carol.memberId)
  assert.ok(a && c, 'contacts include both test members')
  assert.equal(a.isOnline, true, 'alice online after heartbeat')
  assert.equal(c.isOnline, false, 'carol offline with stale lastSeen')
  assert.ok(a.lastSeen, 'online member carries lastSeen')

  const bobStream = openStream(bob)
  assert.equal((await bobStream.ready).status, 200)
  const presence = await bobStream.waitFor(
    (e) => e.event === 'presence' && Array.isArray(e.data.online) && e.data.online.some((row) => row.id === alice.memberId),
    8000
  )
  assert.equal(presence.data.v, 1)
  bobStream.close()
})

test('reconnect with since replays missed messages in order without duplicates', async () => {
  const first = openStream(bob)
  assert.equal((await first.ready).status, 200)
  const hello = await first.waitFor((e) => e.event === 'hello')
  let cursor = new Date(hello.data.t).toISOString()
  first.close()
  await sleep(150)

  const m1 = await send(alice, bob.memberId, 'missed one')
  const m2 = await send(alice, bob.memberId, 'missed two')
  assert.equal(m1.status, 200)
  assert.equal(m2.status, 200)

  const second = openStream(bob, { since: cursor })
  assert.equal((await second.ready).status, 200)
  await second.waitFor((e) => e.event === 'message' && e.data.message.id === m1.data.id, 5000)
  await second.waitFor((e) => e.event === 'message' && e.data.message.id === m2.data.id, 5000)
  const replayed = second.events.filter((e) => e.event === 'message').map((e) => e.data.message)
  const ids = replayed.map((m) => m.id)
  assert.equal(new Set(ids).size, ids.length, 'no duplicate message ids in replay')
  const idx1 = replayed.findIndex((m) => m.id === m1.data.id)
  const idx2 = replayed.findIndex((m) => m.id === m2.data.id)
  assert.ok(idx1 >= 0 && idx2 > idx1, 'missed messages replayed in order')
  second.close()
})

test('send is idempotent per clientId: retry returns the same message and stores one row', async () => {
  const clientId = randomUUID()
  const first = await send(alice, bob.memberId, 'idempotent ping', clientId)
  const second = await send(alice, bob.memberId, 'idempotent ping', clientId)
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.equal(second.data.id, first.data.id)
  assert.equal(second.data.duplicate, true)
  const count = await db.collection('chat_messages').countDocuments({ clientId })
  assert.equal(count, 1)
})

test('server survives a vanished client and enforces the per-member connection limit', async () => {
  for (const s of streams) s.close()
  await sleep(400)
  const opened = []
  for (let i = 0; i < 4; i += 1) {
    const s = openStream(bob)
    opened.push(s)
    assert.equal((await s.ready).status, 200)
    await s.waitFor((e) => e.event === 'hello')
  }
  const fifth = await fetch(`${BASE}/api/chat/stream`, { headers: bob.auth })
  assert.equal(fifth.status, 429)
  const fifthBody = await fifth.json()
  assert.equal(fifthBody.code, 'too_many_connections')

  // vanish mid-stream without a clean shutdown
  for (const s of opened) s.close()
  await sleep(400)

  const before = new Date().toISOString()
  const later = openStream(bob)
  assert.equal((await later.ready).status, 200, 'slots are freed after clients vanish')
  await later.waitFor((e) => e.event === 'hello')

  const sent = await send(alice, bob.memberId, 'after vanish')
  assert.equal(sent.status, 200)
  await later.waitFor((e) => e.event === 'message' && e.data.message.id === sent.data.id, 5000)
  later.close()

  const health = await fetch(`${BASE}/api/chat/contacts`, { headers: bob.auth })
  assert.equal(health.status, 200, 'server still serves other requests')
  assert.ok(before && Date.now() > 0)
})

test('validation and auth on chat endpoints', async () => {
  assert.equal((await fetch(`${BASE}/api/chat/stream`)).status, 401)
  assert.equal((await fetch(`${BASE}/api/chat/send`, { method: 'POST', body: '{}' })).status, 401)

  const empty = await send(alice, bob.memberId, '   ')
  assert.equal(empty.status, 400)
  const tooLong = await send(alice, bob.memberId, 'x'.repeat(2001))
  assert.equal(tooLong.status, 400)
  assert.equal(tooLong.data.code, 'message_too_long')
  const self = await send(alice, alice.memberId, 'to myself')
  assert.equal(self.status, 400)
  const unknown = await send(alice, randomUUID(), 'to nobody')
  assert.equal(unknown.status, 404)
})

test('per-member send rate limit returns 429 after the burst allowance', async () => {
  let limited = null
  for (let i = 0; i < 31; i += 1) {
    const res = await send(dave, bob.memberId, `burst ${i}`)
    if (res.status === 429) { limited = res; break }
  }
  assert.ok(limited, 'one of 31 rapid sends is rate limited')
  assert.equal(limited.data.code, 'rate_limited')
})

test('overview returns contacts and conversations in one request', async () => {
  assert.equal((await fetch(`${BASE}/api/chat/overview`)).status, 401)
  await send(alice, bob.memberId, 'overview hello')
  const res = await fetch(`${BASE}/api/chat/overview`, { headers: alice.auth })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.ok(Array.isArray(data.contacts) && data.contacts.some((c) => c.id === bob.memberId))
  assert.ok(Array.isArray(data.conversations) && data.conversations.some((c) => c.partnerId === bob.memberId && c.lastMessage === 'overview hello'))
})
