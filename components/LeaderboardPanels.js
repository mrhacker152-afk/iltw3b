'use client'

import { useState, useEffect } from 'react'
import { Trophy, Bike, Award, Crown } from 'lucide-react'

const medal = (r) =>
  r === 1 ? 'bg-yellow-500 text-black' : r === 2 ? 'bg-gray-300 text-black' : r === 3 ? 'bg-orange-600 text-white' : 'bg-zinc-800 text-white'

function PanelShell({ icon: Icon, title, subtitle, right, children }) {
  return (
    <div className="rounded-2xl bg-zinc-900/40 border border-zinc-800 p-4 sm:p-6 min-w-0">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <h3 className="text-xl font-bold flex items-center gap-2" style={{ fontFamily: 'Oswald, sans-serif' }}>
            <Icon className="text-red-500" size={22} /> {title}
          </h3>
          <p className="text-xs text-gray-400">{subtitle}</p>
        </div>
        {right}
      </div>
      {children}
    </div>
  )
}

export function KmBoard({ limit = 10 }) {
  const [period, setPeriod] = useState('all')
  const [riders, setRiders] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    setLoaded(false)
    fetch(`/api/public/leaderboard?period=${period}&limit=${limit}`)
      .then((r) => r.json())
      .then((d) => setRiders(Array.isArray(d?.leaderboard) ? d.leaderboard : []))
      .catch(() => setRiders([]))
      .finally(() => setLoaded(true))
  }, [period, limit])

  const maxKm = riders[0]?.totalKm || 1

  return (
    <PanelShell
      icon={Bike}
      title="Kilometers"
      subtitle="Top riders by kilometers covered"
      right={
        <div className="flex gap-1 flex-wrap">
          {[['month', 'Month'], ['year', 'Year'], ['all', 'All Time']].map(([v, label]) => (
            <button key={v} type="button" onClick={() => setPeriod(v)}
              className={`px-3 py-1 rounded-full text-xs transition-colors ${period === v ? 'bg-red-600 text-white' : 'bg-zinc-800 text-gray-400 hover:bg-zinc-700'}`}>
              {label}
            </button>
          ))}
        </div>
      }
    >
      <div className="space-y-2">
        {riders.map((r) => (
          <a key={r.id} href={`/profile/${r.id}`} className="block rounded-xl bg-zinc-900/60 border border-zinc-800 hover:border-red-500/50 transition-colors p-3">
            <div className="flex items-center gap-3">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${medal(r.rank)}`}>{r.rank}</div>
              <div className="flex-1 min-w-0">
                <p className="font-bold truncate" style={{ fontFamily: 'Oswald, sans-serif' }}>{r.name}</p>
                <p className="text-xs text-gray-400 truncate">{r.roadName ? `"${r.roadName}"` : ''}{r.roadName && r.chapter ? ' · ' : ''}{r.chapter}</p>
              </div>
              <p className="text-lg font-bold text-red-500 whitespace-nowrap">{r.totalKm.toLocaleString()} km</p>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-red-700 to-red-500" style={{ width: `${Math.max(4, (r.totalKm / maxKm) * 100)}%` }} />
            </div>
          </a>
        ))}
        {loaded && riders.length === 0 && <p className="text-center text-gray-400 py-8 text-sm">No kilometers recorded for this period yet. Ride on!</p>}
      </div>
    </PanelShell>
  )
}

export function PointsBoard({ limit = 10 }) {
  const [riders, setRiders] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    fetch(`/api/public/leaderboard?type=points&limit=${limit}`)
      .then((r) => r.json())
      .then((d) => setRiders(Array.isArray(d?.leaderboard) ? d.leaderboard : []))
      .catch(() => setRiders([]))
      .finally(() => setLoaded(true))
  }, [limit])

  const maxPts = riders[0]?.points || 1

  return (
    <PanelShell icon={Award} title="Rank Points" subtitle="Top riders by accumulated rank points">
      <div className="space-y-2">
        {riders.map((r) => (
          <a key={r.id} href={`/profile/${r.id}`} className="block rounded-xl bg-zinc-900/60 border border-zinc-800 hover:border-red-500/50 transition-colors p-3">
            <div className="flex items-center gap-3">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${medal(r.rank)}`}>{r.rank}</div>
              <div className="flex-1 min-w-0">
                <p className="font-bold truncate" style={{ fontFamily: 'Oswald, sans-serif' }}>{r.name}</p>
                <p className="text-xs text-gray-400 truncate flex items-center gap-1">
                  {r.rankBadgeImage ? <img src={r.rankBadgeImage} alt="" className="w-4 h-4 object-contain" /> : <span>{r.rankBadge}</span>}
                  {r.rankName}{r.roadName ? ` · "${r.roadName}"` : ''}
                </p>
              </div>
              <p className="text-lg font-bold text-red-500 whitespace-nowrap">{r.points.toLocaleString(undefined, { maximumFractionDigits: 2 })} pts</p>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-yellow-600 to-yellow-400" style={{ width: `${Math.max(4, (r.points / maxPts) * 100)}%` }} />
            </div>
          </a>
        ))}
        {loaded && riders.length === 0 && <p className="text-center text-gray-400 py-8 text-sm">No rank points recorded yet.</p>}
      </div>
    </PanelShell>
  )
}


export function Spotlight() {
  const [data, setData] = useState(null)

  useEffect(() => {
    fetch('/api/public/leaderboard?type=spotlight')
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData(null))
  }, [])

  const r = data?.rider
  if (!r) return null
  const fmt = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })

  return (
    <a href={`/profile/${r.id}`} className="block mb-8 group">
      <div className="relative overflow-hidden rounded-2xl border border-yellow-600/60 bg-gradient-to-br from-yellow-950/50 via-zinc-900 to-black shadow-[0_0_40px_rgba(234,179,8,0.18)] group-hover:border-yellow-400 transition-colors">
        <div className="absolute -top-10 -right-10 w-48 h-48 rounded-full bg-yellow-500/10 blur-3xl" aria-hidden="true" />
        <div className="relative p-5 sm:p-8 flex flex-col sm:flex-row items-center gap-5 sm:gap-8 text-center sm:text-left">
          <div className="relative shrink-0">
            <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full ring-4 ring-yellow-500 bg-gradient-to-br from-yellow-600 to-red-800 overflow-hidden flex items-center justify-center text-5xl">
              {r.profilePictureUrl || r.profilePicture ? <img src={r.profilePictureUrl || r.profilePicture} alt={r.name} className="w-full h-full object-cover" /> : (r.name || '?').charAt(0)}
            </div>
            <Crown className="absolute -top-4 left-1/2 -translate-x-1/2 text-yellow-400 drop-shadow" size={32} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs tracking-[0.3em] text-yellow-400 font-bold mb-1">TOP RIDER</p>
            <h3 className="text-3xl sm:text-4xl font-bold truncate" style={{ fontFamily: 'Oswald, sans-serif' }}>{r.name}</h3>
            <p className="text-gray-400 text-sm truncate">
              {r.roadName ? `"${r.roadName}"` : ''}{r.roadName && r.chapter ? ' · ' : ''}{r.chapter}{r.position && r.position !== 'Member' ? ` · ${r.position}` : ''}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-3">
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/40 border border-yellow-600/40 text-sm font-semibold">
                {r.rankBadgeImage ? <img src={r.rankBadgeImage} alt="" className="w-6 h-6 object-contain" /> : <span className="text-lg">{r.rankBadge || '🔰'}</span>}
                {r.rankName || 'Rider'}
              </span>
              <span className="px-3 py-1.5 rounded-full bg-black/40 border border-zinc-700 text-sm"><strong className="text-yellow-400">{fmt(r.points)}</strong> rank points</span>
              <span className="px-3 py-1.5 rounded-full bg-black/40 border border-zinc-700 text-sm"><strong className="text-red-400">{fmt(r.totalKm)}</strong> km</span>
            </div>
            {data.kmLeader && (
              <p className="text-xs text-gray-400 mt-3">Kilometer leader: <strong className="text-white">{data.kmLeader.name}</strong> · {fmt(data.kmLeader.totalKm)} km</p>
            )}
          </div>
        </div>
      </div>
    </a>
  )
}

export { Trophy }
