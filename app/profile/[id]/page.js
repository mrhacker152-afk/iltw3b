'use client'

import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import { motion } from 'framer-motion'
import { 
  User, Mail, Phone, Bike, MapPin, Shield, Award, Calendar,
  TrendingUp, FileSpreadsheet, ArrowLeft, CheckCircle, ExternalLink,
  Instagram, Facebook, Youtube, Globe, Download
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { storageGet } from '@/lib/safeStorage'

const LOGO_URL = 'https://customer-assets.emergentagent.com/job_9bab05d4-0d45-4f8d-a396-cf0659408542/artifacts/lv5k959m_Ilt%20logo.png'

// Shows the member's uploaded RP sheet (Excel/CSV) as a table - needs a logged-in viewer
function RpSheetViewer({ memberId, file }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [active, setActive] = useState(0)

  const authHeaders = () => {
    const token = storageGet('iltmc_member_token') || storageGet('iltmc_token')
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/members/${memberId}/rp-sheet`, { headers: authHeaders() })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Could not load sheet')
      setData(d)
    } catch (e) { setError(e.message) }
    setLoading(false)
  }

  const download = async () => {
    const res = await fetch(`/api/members/${memberId}/rp-sheet?download=1`, { headers: authHeaders() })
    if (!res.ok) return setError('Download failed')
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = file.fileName
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const sheet = data?.sheets?.[active]

  return (
    <Card className="bg-zinc-900/50 border-zinc-800 mb-8">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSpreadsheet className="text-green-500" size={20} />
          RP Sheet (Excel)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-gray-300 break-all">{file.fileName}</span>
          <span className="text-xs text-gray-400">· {new Date(file.uploadedAt).toLocaleDateString()}</span>
        </div>
        <div className="flex gap-2 flex-wrap">
          {!data && <Button size="sm" className="bg-red-600 hover:bg-red-700" onClick={load} disabled={loading}>{loading ? 'Loading...' : 'View Sheet'}</Button>}
          <Button size="sm" variant="outline" className="border-zinc-700" onClick={download}><Download size={14} className="mr-1" /> Download</Button>
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {data && (
          <>
            {data.sheets.length > 1 && (
              <div className="flex gap-2 flex-wrap">
                {data.sheets.map((sh, i) => (
                  <button key={sh.name} type="button" onClick={() => setActive(i)} className={`px-3 py-1 rounded text-xs ${i === active ? 'bg-red-600' : 'bg-zinc-800 text-gray-400'}`}>{sh.name}</button>
                ))}
              </div>
            )}
            <div className="overflow-auto max-h-[500px] border border-zinc-700 rounded-lg">
              <table className="text-xs sm:text-sm w-full">
                <tbody>
                  {(sheet?.rows || []).map((row, ri) => (
                    <tr key={ri} className={ri === 0 ? 'bg-zinc-800 font-semibold sticky top-0' : 'border-t border-zinc-800'}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-2 py-1 whitespace-nowrap">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sheet?.truncated && <p className="text-xs text-gray-400">Showing the first 300 rows. Download the file to see everything.</p>}
          </>
        )}
      </CardContent>
    </Card>
  )
}

export default function MemberProfilePage() {
  const params = useParams()
  const memberId = params?.id
  const [member, setMember] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (memberId) {
      fetchMemberProfile()
    }
  }, [memberId])

  const fetchMemberProfile = async () => {
    try {
      // Logged-in members/admins send their token so the Rank Points sheet is unlocked
      const token = storageGet('iltmc_member_token') || storageGet('iltmc_token')
      const res = await fetch(`/api/members/${memberId}/profile`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })
      if (res.ok) {
        setMember(await res.json())
      } else {
        setError('Member not found')
      }
    } catch (err) {
      setError('Failed to load profile')
    }
    setLoading(false)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-center">
          <img src={LOGO_URL} alt="ILTMC" className="w-20 h-20 mx-auto animate-pulse" />
          <p className="mt-4 text-gray-400">Loading profile...</p>
        </div>
      </div>
    )
  }

  if (error || !member) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Card className="bg-zinc-900/50 border-zinc-800 max-w-md">
          <CardContent className="p-8 text-center">
            <User className="mx-auto text-gray-400 mb-4" size={48} />
            <h2 className="text-xl font-bold mb-2">Member Not Found</h2>
            <p className="text-gray-400 mb-4">{error || 'This profile does not exist.'}</p>
            <a href="/">
              <Button variant="outline">
                <ArrowLeft size={16} className="mr-2" /> Back to Homepage
              </Button>
            </a>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Header */}
      <header className="bg-zinc-950 border-b border-zinc-800">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <a href="/" className="flex items-center gap-3">
            <img src={LOGO_URL} alt="ILTMC" className="w-10 h-10" />
            <div>
              <p className="font-bold text-sm" style={{ fontFamily: 'Oswald, sans-serif' }}>ILTMC</p>
              <p className="text-xs text-red-500">Member Profile</p>
            </div>
          </a>
          <a href="/">
            <Button variant="outline" size="sm" className="border-zinc-700">
              <ArrowLeft size={14} className="mr-2" /> Back
            </Button>
          </a>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Cover Image */}
        {member.coverImage && (
          <div className="w-full h-40 sm:h-56 rounded-xl overflow-hidden mb-0 border border-zinc-800">
            <img src={member.coverImage} alt="Cover" className="w-full h-full object-cover" />
          </div>
        )}

        {/* Profile Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`text-center mb-8 ${member.coverImage ? '-mt-16 relative' : ''}`}
        >
          <div className={`w-32 h-32 mx-auto bg-gradient-to-br from-red-600 to-red-800 rounded-full flex items-center justify-center text-5xl mb-4 overflow-hidden ${member.coverImage ? 'border-4 border-black' : ''}`}>
            {member.profilePicture ? (
              <img src={member.profilePicture} alt={member.name} className="w-full h-full object-cover" />
            ) : (
              member.name?.charAt(0) || '?'
            )}
          </div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>
            {member.name}
          </h1>
          {member.roadName && (
            <p className="text-xl text-red-500">&quot;{member.roadName}&quot;</p>
          )}
          <div className="flex items-center justify-center gap-2 mt-3">
            <Badge className={member.memberType === 'member' ? 'bg-green-600' : 'bg-orange-600'}>
              {member.memberType === 'member' ? '✓ Permanent Member' : '⏳ Prospect'}
            </Badge>
          </div>
          {/* Social links */}
          {member.socialLinks && Object.keys(member.socialLinks).length > 0 && (
            <div className="flex items-center justify-center gap-3 mt-4">
              {[
                ['instagram', Instagram, 'Instagram'],
                ['facebook', Facebook, 'Facebook'],
                ['youtube', Youtube, 'YouTube'],
                ['website', Globe, 'Website'],
              ].map(([key, Icon, label]) => member.socialLinks[key] && (
                <a key={key} href={member.socialLinks[key]} target="_blank" rel="noopener noreferrer nofollow" aria-label={label} title={label}
                  className="w-10 h-10 rounded-full bg-zinc-900 border border-zinc-700 flex items-center justify-center text-gray-300 hover:text-white hover:border-red-500 transition-colors">
                  <Icon size={18} />
                </a>
              ))}
              {member.socialLinks.x && (
                <a href={member.socialLinks.x} target="_blank" rel="noopener noreferrer nofollow" aria-label="X" title="X"
                  className="w-10 h-10 rounded-full bg-zinc-900 border border-zinc-700 flex items-center justify-center text-gray-300 hover:text-white hover:border-red-500 transition-colors font-bold">
                  X
                </a>
              )}
            </div>
          )}
        </motion.div>

        {/* Rank badge + points */}
        <Card className="bg-zinc-900/50 border-zinc-800 mb-8">
          <CardContent className="p-5">
            <div className="flex items-center gap-4 flex-wrap">
              <div className="w-16 h-16 rounded-full flex items-center justify-center text-3xl shrink-0" style={{ backgroundColor: (member.rankColor || '#dc2626') + '33', border: `2px solid ${member.rankColor || '#dc2626'}` }}>
                {member.rankBadgeImage ? <img src={member.rankBadgeImage} alt={member.rank} className="w-12 h-12 object-contain" /> : (member.rankBadge || '🔰')}
              </div>
              <div className="flex-1 min-w-[140px]">
                <p className="text-sm text-gray-400">Rank Badge</p>
                <p className="text-2xl font-bold" style={{ fontFamily: 'Oswald, sans-serif', color: member.rankColor || undefined }}>{member.rank || 'Unranked'}</p>
              </div>
              <div className="text-right">
                <p className="text-sm text-gray-400">Rank Points</p>
                <p className="text-3xl font-bold text-red-500">{(member.rankPoints || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
              </div>
            </div>
            {member.nextRank && (
              <div className="mt-4">
                <div className="flex justify-between text-xs text-gray-400 mb-1">
                  <span>{member.rankPoints || 0} pts</span>
                  <span className="flex items-center gap-1">
                    {member.nextRank.badgeImage ? <img src={member.nextRank.badgeImage} alt="" className="w-4 h-4 object-contain" /> : member.nextRank.badge} {member.nextRank.name} above {member.nextRank.minPoints} pts
                  </span>
                </div>
                <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-red-700 to-red-500" style={{ width: `${Math.min(100, Math.round(((member.rankPoints || 0) / member.nextRank.minPoints) * 100))}%` }} />
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 text-center">
              <TrendingUp className="mx-auto text-green-500 mb-2" size={28} />
              <p className="text-2xl font-bold">{member.totalKilometers || 0}</p>
              <p className="text-sm text-gray-400">Total KM</p>
            </CardContent>
          </Card>
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 text-center">
              <MapPin className="mx-auto text-blue-500 mb-2" size={28} />
              <p className="text-2xl font-bold">{member.ridesCount || 0}</p>
              <p className="text-sm text-gray-400">Rides</p>
            </CardContent>
          </Card>
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 text-center">
              <Award className="mx-auto text-yellow-500 mb-2" size={28} />
              <p className="text-xl font-bold">{member.rank || 'N/A'}</p>
              <p className="text-sm text-gray-400">Rank</p>
            </CardContent>
          </Card>
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 text-center">
              <Shield className="mx-auto text-red-500 mb-2" size={28} />
              <p className="text-xl font-bold">{member.position || 'Member'}</p>
              <p className="text-sm text-gray-400">Position</p>
            </CardContent>
          </Card>
        </div>

        {/* Profile Details */}
        <Card className="bg-zinc-900/50 border-zinc-800 mb-8">
          <CardHeader>
            <CardTitle>Profile Information</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 gap-6">
              {member.bike && (
                <div className="flex items-center gap-3">
                  <Bike className="text-red-500" size={24} />
                  <div>
                    <p className="text-sm text-gray-400">Bike</p>
                    <p className="font-medium">{member.bike}</p>
                  </div>
                </div>
              )}
              {member.chapter && (
                <div className="flex items-center gap-3">
                  <MapPin className="text-red-500" size={24} />
                  <div>
                    <p className="text-sm text-gray-400">Chapter</p>
                    <p className="font-medium">{member.chapter}</p>
                  </div>
                </div>
              )}
              {member.createdAt && (
                <div className="flex items-center gap-3">
                  <Calendar className="text-red-500" size={24} />
                  <div>
                    <p className="text-sm text-gray-400">Member Since</p>
                    <p className="font-medium">{new Date(member.createdAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'long' })}</p>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Rank Points Uploads */}
        {member.rankUploads && member.rankUploads.length > 0 && (
          <Card className="bg-zinc-900/50 border-zinc-800 mb-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet className="text-green-500" size={20} />
                Rank Points Submissions
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {member.rankUploads.map((upload) => (
                  <div key={upload.id} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg">
                    <div className="flex items-center gap-3">
                      <FileSpreadsheet className="text-green-500" size={20} />
                      <div>
                        <p className="font-medium">{upload.fileName}</p>
                        <p className="text-sm text-gray-400">
                          {new Date(upload.uploadedAt).toLocaleDateString()}
                          {upload.description && ` • ${upload.description}`}
                        </p>
                      </div>
                    </div>
                    <Badge className="bg-green-600">
                      <CheckCircle size={12} className="mr-1" /> Approved
                    </Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Rank Points are private: shown only to logged-in members and admins */}
        {member.rankPointsLocked && (
          <Card className="bg-zinc-900/50 border-zinc-800 mb-8">
            <CardContent className="p-8 text-center">
              <Shield className="mx-auto text-red-500 mb-3" size={36} />
              <h3 className="text-lg font-bold mb-1">Rank Points are for members only</h3>
              <p className="text-sm text-gray-400 mb-4">Log in to the Member Portal to view this rider&apos;s rank points sheet.</p>
              <a href="/member">
                <Button className="bg-red-600 hover:bg-red-700">Member Login</Button>
              </a>
            </CardContent>
          </Card>
        )}

        {/* Uploaded Excel RP sheet (members & admins only) */}
        {member.rpSheetFile && <RpSheetViewer memberId={member.id} file={member.rpSheetFile} />}

        {/* Rank Points Live Sheet */}
        {member.rankPointsLink && (
          <Card className="bg-zinc-900/50 border-zinc-800 mb-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet className="text-blue-500" size={20} />
                Live Rank Points Sheet
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <a 
                  href={member.rankPointsLink} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-blue-400 hover:text-blue-300 transition-colors"
                >
                  <ExternalLink size={16} />
                  Open Full Sheet in New Tab
                </a>
                
                {/* Mobile-Friendly Iframe */}
                <div className="w-full h-[600px] border border-zinc-700 rounded-lg overflow-hidden bg-white">
                  <iframe
                    src={member.rankPointsLink}
                    className="w-full h-full"
                    title="Rank Points Sheet"
                    style={{ border: 'none' }}
                    allowFullScreen
                  />
                </div>
                <p className="text-xs text-gray-400">
                  💡 Tip: For best viewing on mobile, tap the link above to open the sheet in a new tab
                </p>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Footer */}
      <footer className="bg-zinc-950 border-t border-zinc-800 py-6 text-center">
        <a href="/" className="text-gray-400 hover:text-white">
          ← Back to ILTMC Website
        </a>
      </footer>
    </div>
  )
}
