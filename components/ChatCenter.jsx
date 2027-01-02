'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { readChatCache, writeChatCache, overviewCacheKey, threadCacheKey } from '@/lib/chatClientCache'
import {
  MessageCircle, Send, Search, X, ArrowLeft, Check, CheckCheck, AlertCircle, Users, RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'

const DAY_MS = 24 * 60 * 60 * 1000
const GROUP_WINDOW_MS = 5 * 60 * 1000

function dayKey(iso) {
  return new Date(iso).toDateString()
}

function isSameDay(a, b) {
  const da = new Date(a)
  const db = new Date(b)
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate()
}

function formatListTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (isSameDay(d, now)) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (isSameDay(d, new Date(now.getTime() - DAY_MS))) return 'Yesterday'
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { day: 'numeric', month: 'short' })
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
}

function formatDayLabel(iso) {
  const d = new Date(iso)
  const now = new Date()
  if (isSameDay(d, now)) return 'Today'
  if (isSameDay(d, new Date(now.getTime() - DAY_MS))) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

function formatClock(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function Avatar({ name, picture, online, size = 'h-11 w-11' }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [picture])
  const showPic = picture && !failed
  return (
    <div className="relative shrink-0">
      <div className={`${size} rounded-full bg-gradient-to-br from-red-600 to-red-900 ring-1 ring-white/10 flex items-center justify-center overflow-hidden text-sm font-semibold text-white select-none`}>
        {showPic ? (
          <img
            src={picture}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          (name?.trim()?.charAt(0) || '?').toUpperCase()
        )}
      </div>
      {online !== undefined && (
        <span
          className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-zinc-950 ${online ? 'bg-emerald-500' : 'bg-zinc-600'}`}
          title={online ? 'Online' : 'Offline'}
        />
      )}
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="p-2 space-y-1" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-3 p-2.5 animate-pulse">
          <div className="h-11 w-11 rounded-full bg-zinc-800 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-2/5 rounded bg-zinc-800" />
            <div className="h-2.5 w-3/4 rounded bg-zinc-800/70" />
          </div>
        </div>
      ))}
    </div>
  )
}

function ThreadSkeleton() {
  return (
    <div className="flex-1 p-5 space-y-4" aria-hidden="true">
      {[
        { me: false, w: 'w-1/2' },
        { me: true, w: 'w-2/5' },
        { me: false, w: 'w-3/5' },
        { me: true, w: 'w-1/3' },
      ].map((row, i) => (
        <div key={i} className={`flex ${row.me ? 'justify-end' : 'justify-start'}`}>
          <div className={`h-10 ${row.w} max-w-[70%] rounded-2xl bg-zinc-800/70 animate-pulse`} />
        </div>
      ))}
    </div>
  )
}

function readOverviewCache(key) {
  const data = readChatCache(key)
  if (!data || !Array.isArray(data.contacts) || !Array.isArray(data.conversations)) return null
  return data
}

function writeOverviewCache(key, contacts, conversations) {
  writeChatCache(key, { contacts, conversations })
}

function readThreadCache(key) {
  const data = readChatCache(key)
  return Array.isArray(data) ? data : null
}

function writeThreadCache(key, messages) {
  writeChatCache(key, messages.slice(-60))
}

export default function ChatCenter({ token, profile }) {
  const cacheKey = overviewCacheKey(profile?.id)
  const cached = useMemo(() => readOverviewCache(cacheKey), [cacheKey])
  const [contacts, setContacts] = useState(cached?.contacts || [])
  const [conversations, setConversations] = useState(cached?.conversations || [])
  const [online, setOnline] = useState({})
  const [selectedPartner, setSelectedPartner] = useState(null)
  const [messages, setMessages] = useState([])
  const [newMessage, setNewMessage] = useState('')
  const [loading, setLoading] = useState(!cached)
  const [loadError, setLoadError] = useState(false)
  const [threadLoading, setThreadLoading] = useState(false)
  const [threadError, setThreadError] = useState(false)
  const [threadVersion, setThreadVersion] = useState(0)
  const [sending, setSending] = useState(false)
  const [connected, setConnected] = useState(false)
  const [viewMode, setViewMode] = useState('conversations')
  const [searchQuery, setSearchQuery] = useState('')
  const [showThread, setShowThread] = useState(false)
  const messagesEndRef = useRef(null)
  const partnerRef = useRef(null)
  const contactsRef = useRef([])
  const myId = profile?.id || null

  const partnerKey = selectedPartner?.id || ''
  partnerRef.current = partnerKey
  contactsRef.current = contacts

  const fetchJson = useCallback(async (url, options) => {
    const res = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...(options?.headers || {}) },
      cache: 'no-store',
    })
    if (!res.ok) throw new Error(`Request failed (${res.status})`)
    return res.json()
  }, [token])

  const loadOverview = useCallback(async (cancelled) => {
    try {
      const data = await fetchJson('/api/chat/overview')
      if (cancelled) return
      const nextContacts = data.contacts || []
      const nextConversations = data.conversations || []
      const now = Date.now()
      const presence = {}
      for (const m of nextContacts) {
        if (m.isOnline || (m.lastSeen && now - new Date(m.lastSeen).getTime() < 70000)) presence[m.id] = true
      }
      setContacts(nextContacts)
      setConversations(nextConversations)
      setOnline((prev) => ({ ...prev, ...presence }))
      writeOverviewCache(cacheKey, nextContacts, nextConversations)
      setLoadError(false)
    } catch (e) {
      if (!cancelled) setLoadError(true)
    } finally {
      if (!cancelled) setLoading(false)
    }
  }, [fetchJson, cacheKey])

  useEffect(() => {
    let cancelled = false
    loadOverview(() => cancelled)
    const interval = setInterval(() => loadOverview(cancelled), 20000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [loadOverview])

  // One SSE stream (fetch + reader so the auth header is sent) replaces all message and presence polling.
  useEffect(() => {
    if (!token) return
    let stopped = false
    let controller = null
    let retryTimer = null
    let retry = 0
    let since = new Date(Date.now() - 2000).toISOString()

    const handleFrame = (raw) => {
      let event = 'message'
      const dataLines = []
      for (const line of raw.split('\n')) {
        if (!line || line.startsWith(':')) continue
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
      }
      if (!dataLines.length) return
      let data
      try { data = JSON.parse(dataLines.join('\n')) } catch (err) { return }
      if (!data || data.v !== 1) return
      if (typeof data.t === 'number') since = new Date(data.t).toISOString()
      if (event === 'presence') {
        const map = {}
        for (const row of data.online || []) map[row.id] = true
        setOnline(map)
      } else if (event === 'message') {
        const msg = data.message
        if (!msg) return
        const involvesMe = msg.senderId === myId || msg.receiverId === myId
        if (!involvesMe) return
        const partnerId = msg.senderId === myId ? msg.receiverId : msg.senderId
        const known = contactsRef.current.find((c) => c.id === partnerId)
        setConversations((prev) => {
          const idx = prev.findIndex((c) => c.partnerId === partnerId)
          const updated = idx >= 0 ? [...prev] : [{
            partnerId,
            partnerName: known?.name || msg.senderName || 'Member',
            partnerRoadName: known?.roadName || '',
            partnerPicture: known?.picture || '',
            lastMessage: msg.message,
            lastMessageTime: msg.createdAt,
            unreadCount: 0,
            unread: 0,
          }, ...prev]
          const conv = { ...updated[idx >= 0 ? idx : 0] }
          conv.lastMessage = msg.message
          conv.lastMessageTime = msg.createdAt
          if (msg.receiverId === myId && !msg.read && partnerRef.current !== partnerId) {
            conv.unreadCount = (conv.unreadCount || 0) + 1
            conv.unread = conv.unreadCount
          }
          updated[idx >= 0 ? idx : 0] = conv
          updated.sort((a, b) => new Date(b.lastMessageTime || 0) - new Date(a.lastMessageTime || 0))
          return updated
        })
        if (partnerRef.current === partnerId) {
          setMessages((prev) => {
            const existingIndex = prev.findIndex((m) => m.id === msg.id || (msg.clientId && m.clientId === msg.clientId))
            if (existingIndex >= 0) {
              if (prev[existingIndex].pending) {
                const copy = [...prev]
                copy[existingIndex] = { ...msg, pending: false }
                return copy
              }
              return prev
            }
            const next = [...prev, msg]
            next.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
            return next
          })
        }
      }
    }

    const connect = async () => {
      if (stopped) return
      controller = new AbortController()
      try {
        const res = await fetch(`/api/chat/stream?since=${encodeURIComponent(since)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!res.ok || !res.body) throw new Error(`stream ${res.status}`)
        setConnected(true)
        retry = 0
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let idx
          while ((idx = buffer.indexOf('\n\n')) !== -1) {
            const raw = buffer.slice(0, idx)
            buffer = buffer.slice(idx + 2)
            handleFrame(raw)
          }
          if (buffer.length > 1024 * 1024) buffer = ''
        }
      } catch (err) { /* network drop or abort: reconnect below */ }
      if (stopped) return
      setConnected(false)
      retry = Math.min(retry + 1, 6)
      retryTimer = setTimeout(connect, Math.min(500 * 2 ** retry, 15000))
    }
    connect()
    return () => {
      stopped = true
      if (retryTimer) clearTimeout(retryTimer)
      if (controller) controller.abort()
    }
  }, [token, myId])

  // Load the thread whenever a partner is picked (also marks their messages read).
  useEffect(() => {
    if (!partnerKey) return
    let cancelled = false
    const tKey = threadCacheKey(myId, partnerKey)
    const saved = readThreadCache(tKey)
    setMessages(saved || [])
    setThreadError(false)
    setThreadLoading(!saved)
    fetchJson(`/api/chat/messages/${encodeURIComponent(partnerKey)}`)
      .then((data) => {
        if (cancelled) return
        const fresh = data.messages || []
        setMessages(fresh)
        writeThreadCache(tKey, fresh)
        if (data.partner) {
          setSelectedPartner((prev) => (prev && prev.id === data.partner.id ? { ...prev, ...data.partner } : prev))
        }
        setConversations((prev) => prev.map((c) => (c.partnerId === partnerKey ? { ...c, unreadCount: 0, unread: 0 } : c)))
      })
      .catch(() => { if (!cancelled) setThreadError(true) })
      .finally(() => { if (!cancelled) setThreadLoading(false) })
    return () => { cancelled = true }
  }, [partnerKey, fetchJson, threadVersion])

  useEffect(() => {
    if (threadLoading) return
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, threadLoading])

  useEffect(() => {
    if (!partnerKey || threadLoading || threadError) return
    writeThreadCache(threadCacheKey(myId, partnerKey), messages.filter((m) => !m.pending))
  }, [messages, partnerKey, threadLoading, threadError, myId])

  const handleSendMessage = async (e) => {
    e.preventDefault()
    const text = newMessage.trim()
    if (!text || !selectedPartner) return
    const clientId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
    const optimistic = {
      id: clientId,
      clientId,
      senderId: myId,
      receiverId: selectedPartner.id,
      senderName: profile?.name || 'Me',
      message: text,
      read: false,
      createdAt: new Date().toISOString(),
      pending: true,
    }
    setMessages((prev) => [...prev, optimistic])
    setNewMessage('')
    setSending(true)
    try {
      const data = await fetchJson('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ receiverId: selectedPartner.id, message: text, clientId }),
      })
      if (data?.message) {
        setMessages((prev) => prev.map((m) => (m.clientId === clientId ? { ...data.message, pending: false } : m)))
      }
    } catch (error) {
      setMessages((prev) => prev.filter((m) => m.clientId !== clientId))
      setNewMessage(text)
      toast.error('Failed to send message')
    }
    setSending(false)
  }

  const lastSeenText = (iso) => {
    if (!iso) return 'Offline'
    const diff = Date.now() - new Date(iso).getTime()
    if (diff < 2 * 60 * 1000) return 'Last seen just now'
    if (diff < 60 * 60 * 1000) return `Last seen ${Math.floor(diff / 60000)} min ago`
    if (diff < 24 * 60 * 60 * 1000) return `Last seen ${Math.floor(diff / 3600000)} hr ago`
    return `Last seen ${new Date(iso).toLocaleDateString()}`
  }

  const shortName = (name) => (name || '').trim().split(/\s+/)[0] || 'member'

  const query = searchQuery.trim().toLowerCase()
  const matchesQuery = (m, name, roadName) =>
    !query ||
    (name || '').toLowerCase().includes(query) ||
    (roadName || '').toLowerCase().includes(query)

  const filteredContacts = contacts.filter((m) => matchesQuery(m, m.name, m.roadName))
  const onlineContacts = filteredContacts.filter((m) => online[m.id])
  const offlineContacts = filteredContacts.filter((m) => !online[m.id])
  const filteredConversations = conversations.filter((c) => matchesQuery(c, c.partnerName, c.partnerRoadName))
  const onlineCount = contacts.filter((m) => online[m.id]).length
  const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0)

  const openPartner = (member, isConversation, conv) => {
    setSelectedPartner({
      id: member.id,
      name: isConversation ? conv.partnerName : member.name,
      roadName: isConversation ? conv.partnerRoadName : member.roadName,
      picture: isConversation ? conv.partnerPicture : member.picture,
    })
    setShowThread(true)
  }

  const renderRow = (member, isConversation, conv) => {
    const id = isConversation ? conv.partnerId : member.id
    const name = isConversation ? conv.partnerName : member.name
    const roadName = isConversation ? conv.partnerRoadName : member.roadName
    const picture = isConversation ? conv.partnerPicture : member.picture
    const isOnline = !!online[id]
    const active = selectedPartner?.id === id
    const unread = isConversation ? (conv.unreadCount || 0) : 0
    return (
      <button
        key={`${isConversation ? 'c' : 'm'}-${id}`}
        type="button"
        onClick={() => openPartner({ id, name, roadName, picture }, isConversation, conv)}
        aria-current={active ? 'true' : undefined}
        className={`group flex w-full items-center gap-3 px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-500 ${
          active ? 'bg-zinc-800/70' : 'hover:bg-zinc-900'
        }`}
      >
        <Avatar name={name} picture={picture} online={isOnline} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className={`truncate text-sm ${unread > 0 ? 'font-semibold text-white' : 'font-medium text-zinc-100'}`}>{name}</p>
            {isConversation && conv.lastMessageTime && (
              <span className="shrink-0 text-[11px] tabular-nums text-zinc-400">{formatListTime(conv.lastMessageTime)}</span>
            )}
          </div>
          {roadName && <p className="truncate text-xs text-red-400">&quot;{roadName}&quot;</p>}
          <div className="mt-0.5 flex items-center justify-between gap-2">
            {isConversation ? (
              <p className={`line-clamp-2 min-w-0 text-xs leading-snug ${unread > 0 ? 'text-zinc-200' : 'text-zinc-400'}`}>{conv.lastMessage || 'No messages yet'}</p>
            ) : (
              <p className={`truncate text-xs ${isOnline ? 'text-emerald-400' : 'text-zinc-400'}`}>
                {isOnline ? 'Online now' : (member.rank || 'Offline')}
              </p>
            )}
            {unread > 0 && (
              <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold tabular-nums text-white">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </div>
        </div>
      </button>
    )
  }

  let lastDayKey = ''

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h1 className="flex items-center gap-2.5 text-3xl font-bold tracking-tight" style={{ fontFamily: 'Oswald, sans-serif' }}>
          <MessageCircle className="text-red-500" size={30} aria-hidden="true" />
          Member Chat
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-400">
          <span>Private messages with fellow club members</span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${
              connected
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {connected ? 'Live' : 'Reconnecting…'}
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-[0_20px_50px_-25px_rgba(0,0,0,0.9)]">
        <div className="flex h-[72vh] h-[72dvh] min-h-[460px] max-h-[760px] md:h-[680px] md:max-h-none">
          {/* Sidebar: conversations or member directory */}
          <aside
            className={`min-w-0 flex-1 flex-col border-zinc-800 md:flex md:w-[340px] md:flex-none md:border-r ${
              showThread ? 'hidden' : 'flex'
            }`}
            aria-label="Chats and members"
          >
            <div className="border-b border-zinc-800 p-3">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-900 p-1" role="tablist" aria-label="Chat lists">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'conversations'}
                  onClick={() => setViewMode('conversations')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                    viewMode === 'conversations' ? 'bg-red-600 text-white shadow-sm' : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  Chats
                  {totalUnread > 0 && (
                    <span className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${
                      viewMode === 'conversations' ? 'bg-black/30 text-white' : 'bg-red-600 text-white'
                    }`}>
                      {totalUnread > 99 ? '99+' : totalUnread}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'members'}
                  onClick={() => setViewMode('members')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                    viewMode === 'members' ? 'bg-red-600 text-white shadow-sm' : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  <Users size={15} aria-hidden="true" />
                  Members
                  <span className={`inline-flex h-5 min-w-[20px] items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${
                    viewMode === 'members' ? 'bg-black/30 text-white' : 'bg-emerald-600/20 text-emerald-400'
                  }`}>
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                    {onlineCount}
                  </span>
                </button>
              </div>

              <div className="relative mt-3">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
                <Input
                  placeholder={viewMode === 'members' ? 'Search members…' : 'Search chats…'}
                  aria-label={viewMode === 'members' ? 'Search members' : 'Search chats'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-11 rounded-xl border-zinc-800 bg-zinc-900 pl-9 pr-10 text-sm placeholder:text-zinc-500 focus-visible:ring-red-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {loading ? (
                <ListSkeleton />
              ) : loadError && !contacts.length && !conversations.length ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                  <AlertCircle size={36} className="text-red-500" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Couldn&apos;t load chats</p>
                    <p className="mt-1 text-xs text-zinc-400">Check your connection and try again.</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-zinc-700 bg-zinc-900 hover:bg-zinc-800"
                    onClick={() => { setLoading(true); loadOverview(() => false) }}
                  >
                    <RefreshCw size={14} className="mr-1.5" aria-hidden="true" /> Retry
                  </Button>
                </div>
              ) : viewMode === 'conversations' ? (
                conversations.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-900 text-zinc-500">
                      <MessageCircle size={26} aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-100">No conversations yet</p>
                      <p className="mt-1 text-xs text-zinc-400">Pick a member and say hello.</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="bg-red-600 hover:bg-red-500"
                      onClick={() => setViewMode('members')}
                    >
                      <Users size={14} className="mr-1.5" aria-hidden="true" /> Browse members
                    </Button>
                  </div>
                ) : filteredConversations.length === 0 ? (
                  <div className="px-6 py-10 text-center">
                    <p className="text-sm text-zinc-300">No chats match &ldquo;{searchQuery.trim()}&rdquo;</p>
                    <button type="button" onClick={() => setSearchQuery('')} className="mt-2 text-xs font-medium text-red-400 underline-offset-4 hover:underline">
                      Clear search
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-900">
                    {filteredConversations.map((conv) => renderRow({ id: conv.partnerId, name: conv.partnerName }, true, conv))}
                  </div>
                )
              ) : (
                <>
                  {onlineContacts.length > 0 && (
                    <>
                      <p className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                        Online · {onlineContacts.length}
                      </p>
                      <div className="divide-y divide-zinc-900">{onlineContacts.map((m) => renderRow(m, false))}</div>
                    </>
                  )}
                  {offlineContacts.length > 0 && (
                    <>
                      <p className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Offline · {offlineContacts.length}
                      </p>
                      <div className="divide-y divide-zinc-900">{offlineContacts.map((m) => renderRow(m, false))}</div>
                    </>
                  )}
                  {onlineContacts.length === 0 && offlineContacts.length === 0 && (
                    <div className="px-6 py-10 text-center">
                      <p className="text-sm text-zinc-300">{query ? `No members match “${searchQuery.trim()}”` : 'No members available yet'}</p>
                      {query && (
                        <button type="button" onClick={() => setSearchQuery('')} className="mt-2 text-xs font-medium text-red-400 underline-offset-4 hover:underline">
                          Clear search
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>

          {/* Thread */}
          <section
            className={`min-w-0 flex-1 flex-col bg-zinc-950 ${showThread ? 'flex' : 'hidden md:flex'}`}
            aria-label="Conversation"
          >
            {selectedPartner ? (
              <>
                <div className="flex items-center gap-3 border-b border-zinc-800 bg-zinc-950/95 px-3 py-3 sm:px-5">
                  <button
                    type="button"
                    onClick={() => setShowThread(false)}
                    aria-label="Back to chats"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 md:hidden"
                  >
                    <ArrowLeft size={20} aria-hidden="true" />
                  </button>
                  <Avatar
                    name={selectedPartner.name}
                    picture={selectedPartner.picture}
                    online={!!online[selectedPartner.id]}
                    size="h-10 w-10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-zinc-50">{selectedPartner.name}</p>
                    <div className="flex items-center gap-2 text-xs">
                      {selectedPartner.roadName && (
                        <span className="truncate text-red-400">&quot;{selectedPartner.roadName}&quot;</span>
                      )}
                      <span className={`shrink-0 ${online[selectedPartner.id] ? 'text-emerald-400' : 'text-zinc-400'}`}>
                        {online[selectedPartner.id] ? 'Online' : lastSeenText(selectedPartner.lastSeen)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {threadLoading ? (
                    <ThreadSkeleton />
                  ) : threadError ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                      <AlertCircle size={32} className="text-red-500" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-medium text-zinc-100">Couldn&apos;t load messages</p>
                        <p className="mt-1 text-xs text-zinc-400">Your messages are safe. Try loading them again.</p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-zinc-700 bg-zinc-900 hover:bg-zinc-800"
                        onClick={() => setThreadVersion((v) => v + 1)}
                      >
                        <RefreshCw size={14} className="mr-1.5" aria-hidden="true" /> Retry
                      </Button>
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-900 text-zinc-500">
                        <MessageCircle size={26} aria-hidden="true" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-zinc-100">Say hello to {shortName(selectedPartner.name)}</p>
                        <p className="mt-1 text-xs text-zinc-400">No messages yet. Your conversation stays private between you two.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="px-3 py-4 sm:px-5">
                      {messages.map((msg, i) => {
                        const isMe = msg.senderId === myId
                        const prev = messages[i - 1]
                        const next = messages[i + 1]
                        const currentDay = dayKey(msg.createdAt)
                        const showDay = currentDay !== lastDayKey
                        lastDayKey = currentDay
                        const prevTime = prev ? new Date(prev.createdAt).getTime() : 0
                        const thisTime = new Date(msg.createdAt).getTime()
                        const nextTime = next ? new Date(next.createdAt).getTime() : 0
                        const sameAsPrev = prev && !showDay && prev.senderId === msg.senderId && thisTime - prevTime < GROUP_WINDOW_MS
                        const sameAsNext = next && dayKey(next.createdAt) === currentDay && next.senderId === msg.senderId && nextTime - thisTime < GROUP_WINDOW_MS
                        return (
                          <div key={msg.clientId || msg.id}>
                            {showDay && (
                              <div className="my-4 flex items-center gap-3 first:mt-0">
                                <span className="h-px flex-1 bg-zinc-800" />
                                <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
                                  {formatDayLabel(msg.createdAt)}
                                </span>
                                <span className="h-px flex-1 bg-zinc-800" />
                              </div>
                            )}
                            <div className={`flex ${isMe ? 'justify-end' : 'justify-start'} ${sameAsPrev ? 'mt-1' : 'mt-3'}`}>
                              <div className={`max-w-[85%] px-3.5 py-2 sm:max-w-[70%] ${
                                isMe
                                  ? `bg-red-600 text-white ${sameAsNext ? 'rounded-2xl rounded-br-md' : 'rounded-2xl rounded-br-sm'}`
                                  : `bg-zinc-800 text-zinc-100 ${sameAsNext ? 'rounded-2xl rounded-bl-md' : 'rounded-2xl rounded-bl-sm'}`
                              } ${msg.pending ? 'opacity-70' : ''}`}>
                                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{msg.message}</p>
                                {!sameAsNext && (
                                  <p className={`mt-1 flex items-center justify-end gap-1 text-[11px] tabular-nums ${isMe ? 'text-white/75' : 'text-zinc-400'}`}>
                                    {formatClock(msg.createdAt)}
                                    {isMe && (
                                      msg.pending ? (
                                        <span>· Sending…</span>
                                      ) : msg.read ? (
                                        <>
                                          <span>Read</span>
                                          <CheckCheck size={13} aria-label="Read" />
                                        </>
                                      ) : (
                                        <Check size={13} aria-label="Sent" />
                                      )
                                    )}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                      <div ref={messagesEndRef} />
                    </div>
                  )}
                </div>

                <form onSubmit={handleSendMessage} className="border-t border-zinc-800 bg-zinc-950 p-3 sm:p-4">
                  <div className="flex items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-1.5 pl-3 transition-colors focus-within:border-red-500/60 focus-within:ring-2 focus-within:ring-red-500/20">
                    <Input
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      placeholder={`Message ${shortName(selectedPartner.name)}…`}
                      aria-label="Type a message"
                      className="h-11 flex-1 border-0 bg-transparent px-0 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:ring-0 focus-visible:ring-offset-0"
                      disabled={sending}
                      maxLength={2000}
                    />
                    <Button
                      type="submit"
                      aria-label="Send message"
                      className="h-11 w-11 shrink-0 rounded-xl bg-red-600 p-0 hover:bg-red-500 disabled:opacity-40"
                      disabled={sending || !newMessage.trim()}
                    >
                      <Send size={18} aria-hidden="true" />
                    </Button>
                  </div>
                </form>
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-zinc-900 text-zinc-500">
                  <MessageCircle size={30} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-zinc-100">Select a chat to start messaging</p>
                  <p className="mt-1 text-xs text-zinc-400">Pick a conversation, or find someone new in Members.</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="border-zinc-700 bg-zinc-900 hover:bg-zinc-800"
                  onClick={() => setViewMode('members')}
                >
                  <Users size={14} className="mr-1.5" aria-hidden="true" /> Browse members
                </Button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
