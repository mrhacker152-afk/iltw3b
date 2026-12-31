import { NextResponse } from 'next/server'
import { ObjectId } from 'mongodb'
import { connectToMongo } from '@/lib/db'
import {
  CHAT_PROTOCOL_VERSION,
  MAX_STREAM_BUFFER_BYTES,
  STREAM_POLL_MS,
  STREAM_PING_MS,
  PRESENCE_POLL_MS,
  getChatAuth,
  resolveChatMember,
  idsOf,
  onlineMembers,
  toTime,
  presentMessage,
  canonicalIdMap,
  registerStream,
  unregisterStream,
  sseFrame,
} from '@/lib/chat'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Server-sent events for chat: one connection per open member portal.
// Resumes from `?since=<server ISO time>` by replaying newer messages (client dedupes by id).
export async function GET(request) {
  let db
  try {
    db = await connectToMongo()
    const user = getChatAuth(request)
    const me = user ? await resolveChatMember(db, user) : null
    if (!me) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const myIds = idsOf(me.memberId, me.accountId)
    const mySet = new Set(myIds)
    const sinceParam = new URL(request.url).searchParams.get('since')
    const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN
    let cursorId = Number.isFinite(sinceMs)
      ? ObjectId.createFromTime(Math.floor(Math.max(0, sinceMs - 1000) / 1000))
      : new ObjectId()
    let idCache = new Map(myIds.map((id) => [id, me.memberId]))

    let closed = false
    let controller = null
    let timer = null
    let polling = false
    let ticks = 0
    let presenceSignature = ''
    const encoder = new TextEncoder()
    const conn = { closedAt: null }

    const cleanup = () => {
      if (closed) return
      closed = true
      conn.closedAt = new Date()
      if (timer) clearInterval(timer)
      timer = null
      unregisterStream(me.memberId, conn)
    }

    const enqueue = (chunk) => {
      if (closed || !controller) return
      if (controller.desiredSize !== null && controller.desiredSize < 0) {
        // Slow reader: drop the connection so it reconnects and resumes from its cursor
        // instead of buffering without bound on the server.
        cleanup()
        try { controller.close() } catch (e) { /* already closed */ }
        return
      }
      try {
        controller.enqueue(chunk)
      } catch (e) {
        cleanup()
      }
    }

    const send = (event, data, id) => enqueue(encoder.encode(sseFrame(event, data, id)))

    const pushPresence = async (force) => {
      const rows = await onlineMembers(db)
      const signature = rows.map((r) => `${r.id}:${toTime(r.lastSeen)}`).sort().join('|')
      if (!force && signature === presenceSignature) return
      presenceSignature = signature
      send('presence', {
        v: CHAT_PROTOCOL_VERSION,
        t: Date.now(),
        online: rows,
      })
    }

    const pushMessages = async () => {
      const docs = await db.collection('chat_messages')
        .find({
          _id: { $gt: cursorId },
          $or: [{ receiverId: { $in: myIds } }, { senderId: { $in: myIds } }],
        })
        .sort({ _id: 1 })
        .limit(100)
        .toArray()
      if (!docs.length) return
      const ids = []
      for (const d of docs) {
        ids.push(d.senderId, d.receiverId)
      }
      idCache = await canonicalIdMap(db, ids, idCache)
      for (const d of docs) {
        cursorId = d._id
        const { _id, ...rest } = d
        send('message', {
          v: CHAT_PROTOCOL_VERSION,
          t: Date.now(),
          message: presentMessage(rest, idCache),
        }, rest.id)
      }
    }

    const tick = async () => {
      if (closed || polling) return
      polling = true
      try {
        await pushMessages()
        ticks += 1
        if (ticks * STREAM_POLL_MS >= PRESENCE_POLL_MS) {
          ticks = 0
          await pushPresence(false)
        }
      } catch (e) {
        // Keep the stream alive through transient database errors; the next tick retries.
      } finally {
        polling = false
      }
    }

    if (!registerStream(me.memberId, conn)) {
      return NextResponse.json({
        error: 'Too many open chat connections for this account',
        code: 'too_many_connections',
      }, { status: 429 })
    }

    const stream = new ReadableStream({
      async start(ctrl) {
        controller = ctrl
        send('hello', {
          v: CHAT_PROTOCOL_VERSION,
          t: Date.now(),
          userId: me.memberId,
          serverTime: new Date().toISOString(),
          pollMs: STREAM_POLL_MS,
        })
        try {
          await pushPresence(true)
          await pushMessages()
        } catch (e) { /* retried by the poll timer */ }
        if (closed) return
        let pingTicks = 0
        const pingEvery = Math.max(1, Math.round(STREAM_PING_MS / STREAM_POLL_MS))
        timer = setInterval(() => {
          tick()
          pingTicks += 1
          if (pingTicks >= pingEvery) {
            pingTicks = 0
            enqueue(encoder.encode(`: ping ${Date.now()}\n\n`))
          }
        }, STREAM_POLL_MS)
      },
      cancel() {
        cleanup()
      },
    }, new ByteLengthQueuingStrategy({ highWaterMark: MAX_STREAM_BUFFER_BYTES }))

    const onAbort = () => cleanup()
    if (request.signal) {
      if (request.signal.aborted) cleanup()
      else request.signal.addEventListener('abort', onAbort)
    }

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, no-transform, must-revalidate',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (error) {
    console.error('Chat stream error:', error)
    return NextResponse.json({ error: 'Chat stream failed' }, { status: 500 })
  }
}
