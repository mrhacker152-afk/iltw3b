'use client'

import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { 
  Users, MapPin, Calendar, Trophy, LayoutDashboard, Settings, 
  LogOut, Bike, Shield, Plus, Edit, Trash2, Eye, CheckCircle,
  XCircle, Clock, Mail, FileText, BarChart3, Search, Menu, X,
  ChevronDown, User, Bell, Activity, TrendingUp, Globe, Image,
  Type, Link, Phone, Home, Info, Award, Building, RefreshCw, Download, Upload, Wallet, ShieldCheck, UserCog, ClipboardCheck, Vote
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { toast } from 'sonner'
import dynamic from 'next/dynamic'
import { storageGet, storageSet, storageRemove, safeJsonParse } from '@/lib/safeStorage'
import { useUrlTab } from '@/hooks/useUrlTab'
import { clubToday, clubYear } from '@/lib/clubDate'

const loadingCard = () => <p className="text-gray-400 p-4">Loading...</p>

const SubscriptionManager = dynamic(() => import('@/components/SubscriptionManager'), { ssr: false, loading: loadingCard })
const ScorecardTool = dynamic(() => import('@/components/ScorecardTool'), { ssr: false, loading: loadingCard })
const RpExportTool = dynamic(() => import('@/components/RpExportTool'), { ssr: false, loading: loadingCard })
const ExemptionCenter = dynamic(() => import('@/components/ExemptionCenter'), { ssr: false, loading: loadingCard })
const ElectionCenter = dynamic(() => import('@/components/ElectionCenter'), { ssr: false, loading: loadingCard })
const MemberManager = dynamic(() => import('@/components/MemberManager'), { ssr: false, loading: loadingCard })
const ScorecardReviews = dynamic(() => import('@/components/ScorecardReviews'), { ssr: false, loading: loadingCard })
const MemberRoadPoints = dynamic(() => import('@/components/MemberRoadPoints'), { ssr: false, loading: loadingCard })

const LOGO_URL = '/iltmc-logo.png'

// Login Component
function LoginForm({ onLogin }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        storageSet('iltmc_token', data.token)
        storageSet('iltmc_user', JSON.stringify(data.user))
        onLogin(data.user, data.token)
        toast.success('Welcome back!')
      } else {
        toast.error(data.error || 'Login failed')
      }
    } catch (error) {
      toast.error('Could not reach the server. Check your connection and try again.')
    }
    setLoading(false)
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md"
      >
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader className="text-center">
            <img src={LOGO_URL} alt="ILTMC" className="w-24 h-24 mx-auto mb-4" />
            <CardTitle className="text-2xl" style={{ fontFamily: 'Oswald, sans-serif' }}>
              ADMIN <span className="text-red-500">PANEL</span>
            </CardTitle>
            <CardDescription>Sign in to access the dashboard</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label>Email</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Enter your email"
                  required
                />
              </div>
              <div>
                <Label>Password</Label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Enter your password"
                  required
                />
              </div>
              <Button type="submit" className="w-full bg-red-600 hover:bg-red-700" disabled={loading}>
                {loading ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  )
}

// Sidebar Component (desktop: fixed + collapsible, mobile: slide-in drawer)
const ADMIN_MENU_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'content', label: 'Website Content', icon: Globe },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'membermanager', label: 'Member Manager', icon: UserCog },
  { id: 'elections', label: 'Elections', icon: Vote },
  { id: 'scorecardrequests', label: 'Scorecard Requests', icon: ClipboardCheck },
  { id: 'ranks', label: 'Ranks & Positions', icon: Award },
  { id: 'chapters', label: 'Chapters', icon: Building },
  { id: 'rides', label: 'Rides', icon: Bike },
  { id: 'weekend', label: 'Rides/Charity', icon: Activity },
  { id: 'km', label: 'Kilometers', icon: TrendingUp },
  { id: 'attendance', label: 'Attendance', icon: CheckCircle },
  { id: 'roadpoints', label: 'Road Points', icon: Award },
  { id: 'memberroadpoints', label: 'Member Road Points', icon: ClipboardCheck },
  { id: 'exemptions', label: 'Exemptions', icon: ShieldCheck },
  { id: 'subscriptions', label: 'Subscriptions', icon: Wallet },
  { id: 'events', label: 'Events', icon: Calendar },
  { id: 'gallery', label: 'Gallery', icon: Image },
  { id: 'applications', label: 'Applications', icon: FileText },
  { id: 'documents', label: 'Documents Vault', icon: Shield },
  { id: 'contacts', label: 'Messages', icon: Mail },
  { id: 'seo', label: 'SEO Settings', icon: Settings },
  { id: 'profile', label: 'Profile Settings', icon: User },
]
const ADMIN_TAB_IDS = ADMIN_MENU_ITEMS.map((item) => item.id)

function Sidebar({ activeTab, setActiveTab, user, onLogout, collapsed, setCollapsed, mobileOpen, setMobileOpen, onClearCache, clearing }) {
  const menuItems = ADMIN_MENU_ITEMS
  // On desktop a collapsed sidebar hides labels; on mobile labels are always visible
  const hideLabel = collapsed ? 'md:hidden' : ''

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/70 z-40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed left-0 top-0 h-[100dvh] bg-zinc-950 border-r border-zinc-800 z-50 flex flex-col transition-all duration-300 w-64 max-w-[85vw] ${
          collapsed ? 'md:w-20' : 'md:w-64'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}
      >
        <div className={`p-4 border-b border-zinc-800 flex items-center justify-between gap-2 ${collapsed ? 'md:flex-col' : ''}`}>
          <div className="flex items-center gap-3">
            <img src={LOGO_URL} alt="ILTMC" className="w-10 h-10" />
            <div className={hideLabel}>
              <p className="font-bold text-sm" style={{ fontFamily: 'Oswald, sans-serif' }}>ILTMC</p>
              <p className="text-xs text-red-500">Admin Panel</p>
            </div>
          </div>
          {/* Desktop collapse / expand */}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="hidden md:block text-gray-400 hover:text-white p-1"
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            <ChevronDown className={`transform transition-transform ${collapsed ? '-rotate-90' : 'rotate-90'}`} size={20} />
          </button>
          {/* Mobile close */}
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="md:hidden text-gray-400 hover:text-white p-1"
            aria-label="Close menu"
          >
            <X size={22} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2 space-y-1">
          {menuItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => { setActiveTab(item.id); setMobileOpen(false) }}
              title={item.label}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                activeTab === item.id
                  ? 'bg-red-600 text-white'
                  : 'text-gray-400 hover:bg-zinc-800 hover:text-white'
              } ${collapsed ? 'md:justify-center' : ''}`}
            >
              <item.icon size={20} className="shrink-0" />
              <span className={`text-sm font-medium ${hideLabel}`}>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-zinc-800 space-y-2">
          <div className={`flex items-center gap-3 mb-1 ${hideLabel}`}>
            <div className="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center shrink-0">
              <User size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{user?.name}</p>
              <p className="text-xs text-gray-400 truncate">{user?.role}</p>
            </div>
          </div>
          <Button
            variant="outline"
            onClick={onClearCache}
            disabled={clearing}
            title="Clear cache and refresh data"
            className="w-full border-zinc-700 hover:bg-zinc-800"
          >
            <RefreshCw size={16} className={clearing ? 'animate-spin' : ''} />
            <span className={`ml-2 ${hideLabel}`}>{clearing ? 'Clearing...' : 'Clear Cache'}</span>
          </Button>
          <Button
            variant="outline"
            onClick={onLogout}
            title="Logout"
            className="w-full border-zinc-700 hover:bg-zinc-800"
          >
            <LogOut size={16} />
            <span className={`ml-2 ${hideLabel}`}>Logout</span>
          </Button>
        </div>
      </aside>
    </>
  )
}

// Dashboard Tab
function DashboardTab({ token }) {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchStats()
  }, [])

  const fetchStats = async () => {
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json()
      setStats(data)
    } catch (error) {
      console.error(error)
    }
    setLoading(false)
  }

  if (loading) {
    return <div className="flex items-center justify-center h-64">Loading...</div>
  }

  const statCards = [
    { label: 'Total Members', value: stats?.totalMembers || 0, icon: Users, color: 'bg-blue-600' },
    { label: 'Active Members', value: stats?.activeMembers || 0, icon: CheckCircle, color: 'bg-green-600' },
    { label: 'Prospects', value: stats?.prospects || 0, icon: Clock, color: 'bg-yellow-600' },
    { label: 'Pending Applications', value: stats?.pendingApplications || 0, icon: FileText, color: 'bg-orange-600' },
    { label: 'Total Rides', value: stats?.totalRides || 0, icon: Bike, color: 'bg-purple-600' },
    { label: 'Upcoming Rides', value: stats?.upcomingRides || 0, icon: Calendar, color: 'bg-pink-600' },
    { label: 'Total Events', value: stats?.totalEvents || 0, icon: Trophy, color: 'bg-indigo-600' },
    { label: 'Unread Messages', value: stats?.unreadContacts || 0, icon: Mail, color: 'bg-red-600' },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Dashboard</h1>
        <p className="text-gray-400">Welcome to ILTMC Admin Panel</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((stat, index) => (
          <motion.div
            key={index}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.1 }}
          >
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-400">{stat.label}</p>
                    <p className="text-3xl font-bold mt-1" style={{ fontFamily: 'Oswald, sans-serif' }}>
                      {stat.value}
                    </p>
                  </div>
                  <div className={`w-12 h-12 ${stat.color} rounded-lg flex items-center justify-center`}>
                    <stat.icon size={24} />
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity size={20} className="text-red-500" />
              Attendance Rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-center h-40">
              <div className="relative w-32 h-32">
                <svg className="w-full h-full" viewBox="0 0 36 36">
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke="#27272a"
                    strokeWidth="3"
                  />
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth="3"
                    strokeDasharray={`${stats?.attendanceRate || 0}, 100`}
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-2xl font-bold">{stats?.attendanceRate || 0}%</span>
                </div>
              </div>
            </div>
            <p className="text-center text-gray-400 text-sm">Last 30 days</p>
          </CardContent>
        </Card>

        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp size={20} className="text-green-500" />
              Quick Actions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button className="w-full justify-start bg-zinc-800 hover:bg-zinc-700">
              <Plus size={16} className="mr-2" /> Add New Member
            </Button>
            <Button className="w-full justify-start bg-zinc-800 hover:bg-zinc-700">
              <Bike size={16} className="mr-2" /> Create New Ride
            </Button>
            <Button className="w-full justify-start bg-zinc-800 hover:bg-zinc-700">
              <Calendar size={16} className="mr-2" /> Schedule Event
            </Button>
            <Button className="w-full justify-start bg-zinc-800 hover:bg-zinc-700">
              <FileText size={16} className="mr-2" /> Review Applications
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

// Members Tab
function MembersTab({ token }) {
  const [members, setMembers] = useState([])
  const [ranks, setRanks] = useState([])
  const [positions, setPositions] = useState([])
  const [chapters, setChapters] = useState([])
  const [loading, setLoading] = useState(true)
  const [showDialog, setShowDialog] = useState(false)
  const [editingMember, setEditingMember] = useState(null)
  const [formData, setFormData] = useState({
    name: '', roadName: '', rank: '', position: '', chapter: '', bike: '', 
    status: 'active', phone: '', email: '', memberType: 'prospect', password: '', newPassword: ''
  })

  useEffect(() => {
    fetchData()
  }, [])

  const fetchData = async () => {
    try {
      const [membersRes, ranksRes, positionsRes, chaptersRes] = await Promise.all([
        fetch('/api/admin/members', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/ranks'),
        fetch('/api/positions'),
        fetch('/api/chapters')
      ])
      const asList = (x) => (Array.isArray(x) ? x : [])
      setMembers(asList(await membersRes.json()))
      setRanks(asList(await ranksRes.json()))
      setPositions(asList(await positionsRes.json()))
      setChapters(asList(await chaptersRes.json()))
    } catch (error) {
      console.error(error)
    }
    setLoading(false)
  }

  const handleSave = async () => {
    try {
      const url = editingMember 
        ? `/api/admin/members/${editingMember.id}`
        : '/api/admin/members'
      const method = editingMember ? 'PUT' : 'POST'
      
      const payload = { ...formData }
      delete payload.rankPoints
      // Don't send empty passwords
      if (!payload.password) delete payload.password
      if (!payload.newPassword) delete payload.newPassword
      
      const res = await fetch(url, {
        method,
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      })

      if (res.ok) {
        toast.success(editingMember ? 'Member updated' : 'Member added')
        setShowDialog(false)
        setEditingMember(null)
        setFormData({ name: '', roadName: '', rank: '', position: '', chapter: '', bike: '', status: 'active', phone: '', email: '', memberType: 'prospect', password: '', newPassword: '' })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data.error || 'Failed to save member')
      }
    } catch (error) {
      toast.error('Failed to save member')
    }
  }

  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to delete this member?')) return
    try {
      await fetch(`/api/admin/members/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      toast.success('Member deleted')
      fetchData()
    } catch (error) {
      toast.error('Failed to delete')
    }
  }

  const openEdit = (member) => {
    setEditingMember(member)
    setFormData({
      name: member.name || '',
      roadName: member.roadName || '',
      rank: member.rank || '',
      position: member.position || '',
      chapter: member.chapter || '',
      bike: member.bike || '',
      status: member.status || 'active',
      phone: member.phone || '',
      email: member.email || '',
      memberType: member.memberType || 'prospect',
      password: '',
      newPassword: ''
    })
    setShowDialog(true)
  }

  const openAdd = () => {
    setEditingMember(null)
    setFormData({ name: '', roadName: '', rank: '', position: '', chapter: '', bike: '', status: 'active', phone: '', email: '', memberType: 'prospect', password: '', newPassword: '' })
    setShowDialog(true)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Members</h1>
          <p className="text-gray-400">Manage club members</p>
        </div>
        <Button onClick={openAdd} className="bg-red-600 hover:bg-red-700">
          <Plus size={16} className="mr-2" /> Add Member
        </Button>
      </div>

      {/* Phone layout: one card per member so Edit / Delete are always reachable */}
      <div className="md:hidden space-y-3">
        {members.map((member) => (
          <div key={member.id} className="p-4 rounded-lg bg-zinc-900/50 border border-zinc-800 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-full bg-red-600 flex items-center justify-center text-lg">
                  {positions.find(p => p.name === member.position)?.badge || ranks.find(r => r.name === member.rank)?.badge || '⚔️'}
                </div>
                <div className="min-w-0">
                  <p className="font-medium truncate">{member.name}</p>
                  <p className="text-sm text-red-500 truncate">&quot;{member.roadName}&quot;</p>
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <Button size="sm" variant="outline" onClick={() => openEdit(member)} aria-label="Edit"><Edit size={14} /></Button>
                <Button size="sm" variant="destructive" onClick={() => handleDelete(member.id)} aria-label="Delete"><Trash2 size={14} /></Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge className={member.memberType === 'member' ? 'bg-green-600' : 'bg-orange-600'}>{member.memberType === 'member' ? '✓ Member' : '⏳ Prospect'}</Badge>
              <Badge variant="outline" className="border-yellow-500/50 text-yellow-500">{ranks.find(r => r.name === member.rank)?.badge} {member.rank || 'N/A'}</Badge>
              <Badge variant="outline" className="border-red-500/50 text-red-400">{positions.find(p => p.name === member.position)?.badge} {member.position || 'N/A'}</Badge>
              <Badge className={member.status === 'active' ? 'bg-green-600' : member.status === 'prospect' ? 'bg-yellow-600' : member.status === 'veteran' ? 'bg-blue-600' : 'bg-gray-600'}>{member.status || 'N/A'}</Badge>
            </div>
            <p className="text-xs text-gray-400">Chapter: {member.chapter || 'N/A'}</p>
          </div>
        ))}
        {members.length === 0 && <p className="text-center text-gray-400 py-8">No members found. Add your first member!</p>}
      </div>

      <Card className="bg-zinc-900/50 border-zinc-800 hidden md:block">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-zinc-800/50">
                <tr>
                  <th className="text-left p-4 text-sm font-medium text-gray-400">Member</th>
                  <th className="text-left p-4 text-sm font-medium text-gray-400">Type</th>
                  <th className="text-left p-4 text-sm font-medium text-gray-400">Rank</th>
                  <th className="text-left p-4 text-sm font-medium text-gray-400">Position</th>
                  <th className="text-left p-4 text-sm font-medium text-gray-400">Chapter</th>
                  <th className="text-left p-4 text-sm font-medium text-gray-400">Status</th>
                  <th className="text-right p-4 text-sm font-medium text-gray-400">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {members.map((member) => (
                  <tr key={member.id} className="hover:bg-zinc-800/30">
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center text-lg">
                          {positions.find(p => p.name === member.position)?.badge || ranks.find(r => r.name === member.rank)?.badge || '⚔️'}
                        </div>
                        <div>
                          <p className="font-medium">{member.name}</p>
                          <p className="text-sm text-red-500">&quot;{member.roadName}&quot;</p>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <Badge className={member.memberType === 'member' ? 'bg-green-600' : 'bg-orange-600'}>
                        {member.memberType === 'member' ? '✓ Member' : '⏳ Prospect'}
                      </Badge>
                    </td>
                    <td className="p-4">
                      <Badge variant="outline" className="border-yellow-500/50 text-yellow-500">
                        {ranks.find(r => r.name === member.rank)?.badge} {member.rank || 'N/A'}
                      </Badge>
                    </td>
                    <td className="p-4">
                      <Badge variant="outline" className="border-red-500/50 text-red-400">
                        {positions.find(p => p.name === member.position)?.badge} {member.position || 'N/A'}
                      </Badge>
                    </td>
                    <td className="p-4 text-gray-300">{member.chapter || 'N/A'}</td>
                    <td className="p-4">
                      <Badge className={
                        member.status === 'active' ? 'bg-green-600' :
                        member.status === 'prospect' ? 'bg-yellow-600' :
                        member.status === 'veteran' ? 'bg-blue-600' : 'bg-gray-600'
                      }>
                        {member.status}
                      </Badge>
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => openEdit(member)} aria-label="Edit"><Edit size={14} /></Button>
                        <Button size="sm" variant="destructive" onClick={() => handleDelete(member.id)} aria-label="Delete"><Trash2 size={14} /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {members.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-gray-400">
                      No members found. Add your first member!
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Member Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingMember ? 'Edit Member' : 'Add Member'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Full Name *</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({...formData, name: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
              <div>
                <Label>Road Name</Label>
                <Input
                  value={formData.roadName}
                  onChange={(e) => setFormData({...formData, roadName: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Email *</Label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({...formData, email: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
              <div>
                <Label>Phone</Label>
                <Input
                  value={formData.phone}
                  onChange={(e) => setFormData({...formData, phone: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Member Type *</Label>
                <Select value={formData.memberType} onValueChange={(v) => setFormData({...formData, memberType: v})}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    <SelectItem value="prospect">⏳ Prospect</SelectItem>
                    <SelectItem value="member">✓ Permanent Member</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{editingMember ? 'New Password (leave blank to keep)' : 'Login Password *'}</Label>
                <Input
                  type="password"
                  value={editingMember ? formData.newPassword : formData.password}
                  onChange={(e) => setFormData({...formData, [editingMember ? 'newPassword' : 'password']: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder={editingMember ? 'Leave blank to keep current' : 'Min 6 characters'}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Rank (Achievement Level)</Label>
                <Select value={formData.rank} onValueChange={(v) => setFormData({...formData, rank: v})}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700">
                    <SelectValue placeholder="Select rank" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    {ranks.map(r => (
                      <SelectItem key={r.id} value={r.name}>{r.badge} {r.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Position (Club Role)</Label>
                <Select value={formData.position} onValueChange={(v) => setFormData({...formData, position: v})}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700">
                    <SelectValue placeholder="Select position" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    {positions.map(p => (
                      <SelectItem key={p.id} value={p.name}>{p.badge} {p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Chapter</Label>
                <Select value={formData.chapter} onValueChange={(v) => setFormData({...formData, chapter: v})}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700">
                    <SelectValue placeholder="Select chapter" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    {chapters.map(c => (
                      <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Status</Label>
                <Select value={formData.status} onValueChange={(v) => setFormData({...formData, status: v})}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                    <SelectItem value="veteran">Veteran</SelectItem>
                    <SelectItem value="suspended">Suspended</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Bike</Label>
              <Input
                value={formData.bike}
                onChange={(e) => setFormData({...formData, bike: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="e.g., Royal Enfield Classic 350"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">
              {editingMember ? 'Update' : 'Add'} Member
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Rides Tab with Image Preview and Full Edit
function RidesTab({ token }) {
  const [rides, setRides] = useState([])
  const [loading, setLoading] = useState(true)
  const [showDialog, setShowDialog] = useState(false)
  const [editingRide, setEditingRide] = useState(null)
  const [formData, setFormData] = useState({
    title: '', description: '', date: '', startPoint: '', endPoint: '', 
    distance: '', difficulty: 'Medium', captain: '', imageUrl: '', externalLink: '', isPublic: true
  })

  useEffect(() => {
    fetchRides()
  }, [])

  const fetchRides = async () => {
    try {
      const res = await fetch('/api/admin/rides', { headers: { Authorization: `Bearer ${token}` } })
      setRides(await res.json())
    } catch (error) {
      console.error(error)
    }
    setLoading(false)
  }

  const handleSave = async () => {
    try {
      const url = editingRide ? `/api/admin/rides/${editingRide.id}` : '/api/admin/rides'
      const method = editingRide ? 'PUT' : 'POST'
      
      const res = await fetch(url, {
        method,
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...formData,
          distance: parseInt(formData.distance) || 0
        })
      })
      if (res.ok) {
        toast.success(editingRide ? 'Ride updated' : 'Ride created')
        setShowDialog(false)
        setEditingRide(null)
        setFormData({ title: '', description: '', date: '', startPoint: '', endPoint: '', distance: '', difficulty: 'Medium', captain: '', imageUrl: '', externalLink: '', isPublic: true })
        fetchRides()
      }
    } catch (error) {
      toast.error('Failed to save ride')
    }
  }

  const handleDelete = async (id) => {
    if (!confirm('Delete this ride?')) return
    try {
      await fetch(`/api/admin/rides/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      toast.success('Ride deleted')
      fetchRides()
    } catch (error) {
      toast.error('Failed to delete')
    }
  }

  const openEdit = (ride) => {
    setEditingRide(ride)
    setFormData({
      title: ride.title || '',
      description: ride.description || '',
      date: ride.date ? new Date(ride.date).toISOString().slice(0, 16) : '',
      startPoint: ride.startPoint || '',
      endPoint: ride.endPoint || '',
      distance: ride.distance?.toString() || '',
      difficulty: ride.difficulty || 'Medium',
      captain: ride.captain || '',
      imageUrl: ride.imageUrl || '',
      externalLink: ride.externalLink || '',
      isPublic: ride.isPublic ?? true
    })
    setShowDialog(true)
  }

  const openAdd = () => {
    setEditingRide(null)
    setFormData({ title: '', description: '', date: '', startPoint: '', endPoint: '', distance: '', difficulty: 'Medium', captain: '', imageUrl: '', externalLink: '', isPublic: true })
    setShowDialog(true)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Rides</h1>
          <p className="text-gray-400">Manage club rides</p>
        </div>
        <Button onClick={openAdd} className="bg-red-600 hover:bg-red-700">
          <Plus size={16} className="mr-2" /> Create Ride
        </Button>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {rides.map((ride) => (
          <Card key={ride.id} className="bg-zinc-900/50 border-zinc-800 overflow-hidden">
            {ride.imageUrl && (
              <div className="h-40 bg-zinc-800 relative">
                <img src={ride.imageUrl} alt={ride.title} className="w-full h-full object-cover" />
              </div>
            )}
            <CardHeader>
              <div className="flex justify-between">
                <Badge className={
                  ride.difficulty === 'Hard' ? 'bg-red-600' :
                  ride.difficulty === 'Medium' ? 'bg-yellow-600' : 'bg-green-600'
                }>
                  {ride.difficulty}
                </Badge>
                <span className="text-red-500 font-bold">{ride.distance} KM</span>
              </div>
              <CardTitle className="text-lg">{ride.title}</CardTitle>
              <CardDescription className="line-clamp-2">{ride.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 text-sm text-gray-400">
                <p><Calendar size={14} className="inline mr-2" />{new Date(ride.date).toLocaleDateString()}</p>
                <p><MapPin size={14} className="inline mr-2" />{ride.startPoint} → {ride.endPoint}</p>
                <p><User size={14} className="inline mr-2" />Captain: {ride.captain || 'TBD'}</p>
              </div>
              <div className="flex gap-2 mt-4">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => openEdit(ride)}>
                  <Edit size={14} className="mr-1" /> Edit
                </Button>
                <Button size="sm" variant="destructive" onClick={() => handleDelete(ride.id)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {rides.length === 0 && (
          <div className="col-span-full text-center py-12 text-gray-400">
            No rides created yet. Create your first ride!
          </div>
        )}
      </div>

      {/* Create/Edit Ride Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRide ? 'Edit Ride' : 'Create New Ride'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label>Title *</Label>
              <Input
                value={formData.title}
                onChange={(e) => setFormData({...formData, title: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData({...formData, description: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Date *</Label>
                <Input
                  type="datetime-local"
                  value={formData.date}
                  onChange={(e) => setFormData({...formData, date: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
              <div>
                <Label>Distance (KM)</Label>
                <Input
                  type="number"
                  value={formData.distance}
                  onChange={(e) => setFormData({...formData, distance: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Start Point</Label>
                <Input
                  value={formData.startPoint}
                  onChange={(e) => setFormData({...formData, startPoint: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
              <div>
                <Label>End Point</Label>
                <Input
                  value={formData.endPoint}
                  onChange={(e) => setFormData({...formData, endPoint: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Difficulty</Label>
                <Select value={formData.difficulty} onValueChange={(v) => setFormData({...formData, difficulty: v})}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    <SelectItem value="Easy">Easy</SelectItem>
                    <SelectItem value="Medium">Medium</SelectItem>
                    <SelectItem value="Hard">Hard</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Road Captain</Label>
                <Input
                  value={formData.captain}
                  onChange={(e) => setFormData({...formData, captain: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
            </div>
            <div>
              <Label>Image URL</Label>
              <Input
                value={formData.imageUrl}
                onChange={(e) => setFormData({...formData, imageUrl: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="https://..."
              />
              {formData.imageUrl && (
                <div className="mt-2 h-32 bg-zinc-800 rounded overflow-hidden">
                  <img src={formData.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                </div>
              )}
            </div>
            <div>
              <Label>External Link</Label>
              <Input
                value={formData.externalLink}
                onChange={(e) => setFormData({...formData, externalLink: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="https://..."
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={formData.isPublic}
                onCheckedChange={(v) => setFormData({...formData, isPublic: v})}
              />
              <Label>Public Ride</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">
              {editingRide ? 'Update' : 'Create'} Ride
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Attendance Tab
function RideAttendanceTab({ token }) {
  const [rides, setRides] = useState([])
  const [members, setMembers] = useState([])
  const [selectedRide, setSelectedRide] = useState(null)
  const [attendance, setAttendance] = useState({})

  useEffect(() => {
    fetchData()
  }, [])

  const fetchData = async () => {
    const [ridesRes, membersRes] = await Promise.all([
      fetch('/api/admin/rides', { headers: { Authorization: `Bearer ${token}` } }),
      fetch('/api/admin/members', { headers: { Authorization: `Bearer ${token}` } })
    ])
    setRides(await ridesRes.json())
    setMembers(await membersRes.json())
  }

  const fetchAttendance = async (rideId) => {
    const res = await fetch(`/api/admin/attendance/${rideId}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    const data = await res.json()
    const map = {}
    data.forEach(a => { map[a.memberId] = a.present })
    setAttendance(map)
    setSelectedRide(rideId)
  }

  const markAttendance = async (memberId, present) => {
    await fetch('/api/admin/attendance', {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ rideId: selectedRide, memberId, present })
    })
    setAttendance({ ...attendance, [memberId]: present })
    toast.success(present ? 'Marked present' : 'Marked absent')
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Attendance</h1>
        <p className="text-gray-400">Track member attendance for rides</p>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle>Select Ride</CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[400px]">
              <div className="space-y-2">
                {rides.map((ride) => (
                  <button
                    key={ride.id}
                    onClick={() => fetchAttendance(ride.id)}
                    className={`w-full text-left p-3 rounded-lg transition-colors ${
                      selectedRide === ride.id ? 'bg-red-600' : 'bg-zinc-800 hover:bg-zinc-700'
                    }`}
                  >
                    <p className="font-medium">{ride.title}</p>
                    <p className="text-sm text-gray-400">{new Date(ride.date).toLocaleDateString()}</p>
                  </button>
                ))}
                {rides.length === 0 && (
                  <p className="text-gray-400 text-center py-4">No rides available</p>
                )}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle>Mark Attendance</CardTitle>
            <CardDescription>
              {selectedRide ? `${members.length} members` : 'Select a ride to mark attendance'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {selectedRide ? (
              <ScrollArea className="h-[400px]">
                <div className="space-y-2">
                  {members.map((member) => (
                    <div key={member.id} className="flex items-center justify-between p-3 bg-zinc-800 rounded-lg">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center">
                          <User size={16} />
                        </div>
                        <div>
                          <p className="font-medium">{member.name}</p>
                          <p className="text-sm text-gray-400">&quot;{member.roadName}&quot;</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => markAttendance(member.id, true)}
                          className={attendance[member.id] === true ? 'bg-green-600' : 'bg-zinc-700'}
                        >
                          <CheckCircle size={16} />
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => markAttendance(member.id, false)}
                          className={attendance[member.id] === false ? 'bg-red-600' : 'bg-zinc-700'}
                        >
                          <XCircle size={16} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            ) : (
              <div className="h-[400px] flex items-center justify-center text-gray-400">
                <p>Select a ride from the left panel</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

// Events Tab
function EventsTab({ token }) {
  const [events, setEvents] = useState([])
  const [showDialog, setShowDialog] = useState(false)
  const [editingEvent, setEditingEvent] = useState(null)
  const [formData, setFormData] = useState({
    title: '', description: '', date: '', venue: '', type: 'Rally', 
    imageUrl: '', externalLink: '', isPublic: true
  })

  // ---- Road Points for an event ----
  const [awardEvent, setAwardEvent] = useState(null)
  const [rpCats, setRpCats] = useState([])
  const [rpMembers, setRpMembers] = useState([])
  const [catKey, setCatKey] = useState('')
  const [km, setKm] = useState('5000')
  const [kmBy, setKmBy] = useState({})
  const [picked, setPicked] = useState([])
  const [given, setGiven] = useState([])
  const [awarding, setAwarding] = useState(false)
  const AH = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

  const guessCategory = (ev, cats) => {
    const t = `${ev.title} ${ev.type}`.toLowerCase()
    const rules = [['international ride', 'intl_ride'], ['inter state', 'interstate_ride'], ['interstate', 'interstate_ride'], ['intra state', 'intrastate_ride'], ['intrastate', 'intrastate_ride'], ['bobmc', 'bobmc'], ['nerm', 'nerm'], ['rider mania', 're_rider_mania'], ['moto verse', 're_rider_mania'], ['international', 'intl_moto'], ['national', 'national_moto'], ['charity', 'ilt_charity'], ['ilt', 'ilt_club']]
    for (const [w, k] of rules) if (t.includes(w) && cats.some((c) => c.key === k)) return k
    return cats.find((c) => c.key === 'ne_club') ? 'ne_club' : (cats[0]?.key || '')
  }
  const loadGiven = async (id) => {
    const r = await fetch(`/api/admin/events/${id}/awards`, { headers: AH })
    if (r.ok) setGiven(await r.json())
  }
  const openAward = async (ev) => {
    setAwardEvent(ev); setPicked([]); setKm('5000'); setKmBy({}); setGiven([])
    const [c, m] = await Promise.all([fetch('/api/admin/rp/categories', { headers: AH }), fetch('/api/admin/members', { headers: AH })])
    const cats = c.ok ? await c.json() : []
    const mem = m.ok ? await m.json() : []
    setRpCats(cats); setRpMembers(Array.isArray(mem) ? mem.filter((x) => !x.status || ['active', 'veteran'].includes(x.status)) : [])
    setCatKey(guessCategory(ev, cats))
    loadGiven(ev.id)
  }
  const doAward = async () => {
    if (!catKey || !picked.length) return toast.error('Choose the event type and at least one member')
    setAwarding(true)
    try {
      const res = await fetch(`/api/admin/events/${awardEvent.id}/award`, { method: 'POST', headers: AH, body: JSON.stringify({ categoryKey: catKey, memberIds: picked, km: km === '' ? 0 : parseFloat(km) || 0, kmByMember: kmBy }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Could not award')
      const frozen = (d.results || []).filter((r) => r.frozen).length
      const skipped = (d.results || []).filter((r) => r.skipped && !r.frozen).length
      const capped = (d.results || []).filter((r) => r.capped).length
      toast.success(`${d.message}${capped ? ` (${capped} at yearly limit)` : ''}${skipped ? ` (${skipped} already had it)` : ''}${frozen ? ` (${frozen} frozen for unpaid dues)` : ''}`)
      setPicked([]); loadGiven(awardEvent.id)
    } catch (e) { toast.error(e.message) }
    setAwarding(false)
  }
  const undoAward = async (a) => {
    if (!window.confirm(`Remove ${a.memberName}'s award and reverse ${a.pointsApplied} pts?`)) return
    const res = await fetch(`/api/admin/rp/awards/${a.id}`, { method: 'DELETE', headers: AH })
    if (res.ok) { toast.success('Removed'); loadGiven(awardEvent.id) } else toast.error('Could not remove')
  }
  const selCat = rpCats.find((c) => c.key === catKey)

  useEffect(() => {
    fetchEvents()
  }, [])

  const fetchEvents = async () => {
    const res = await fetch('/api/admin/events', { headers: { Authorization: `Bearer ${token}` } })
    setEvents(await res.json())
  }

  const handleSave = async () => {
    const url = editingEvent ? `/api/admin/events/${editingEvent.id}` : '/api/admin/events'
    const method = editingEvent ? 'PUT' : 'POST'
    
    const res = await fetch(url, {
      method,
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(formData)
    })
    if (res.ok) {
      toast.success(editingEvent ? 'Event updated' : 'Event created')
      setShowDialog(false)
      setEditingEvent(null)
      setFormData({ title: '', description: '', date: '', venue: '', type: 'Rally', imageUrl: '', externalLink: '', isPublic: true })
      fetchEvents()
    }
  }

  const handleDelete = async (id) => {
    if (!confirm('Delete this event?')) return
    const res = await fetch(`/api/admin/events/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    })
    if (res.ok) {
      toast.success('Event deleted')
      fetchEvents()
    }
  }

  const openEdit = (event) => {
    setEditingEvent(event)
    setFormData({
      title: event.title || '',
      description: event.description || '',
      date: event.date ? new Date(event.date).toISOString().slice(0, 16) : '',
      venue: event.venue || '',
      type: event.type || 'Rally',
      imageUrl: event.imageUrl || '',
      externalLink: event.externalLink || '',
      isPublic: event.isPublic ?? true
    })
    setShowDialog(true)
  }

  const openAdd = () => {
    setEditingEvent(null)
    setFormData({ title: '', description: '', date: '', venue: '', type: 'Rally', imageUrl: '', externalLink: '', isPublic: true })
    setShowDialog(true)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Events</h1>
          <p className="text-gray-400">Manage club events</p>
        </div>
        <Button onClick={openAdd} className="bg-red-600 hover:bg-red-700">
          <Plus size={16} className="mr-2" /> Create Event
        </Button>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {events.map((event) => (
          <Card key={event.id} className="bg-zinc-900/50 border-zinc-800 overflow-hidden">
            {event.imageUrl && (
              <div className="h-40 bg-zinc-800 relative">
                <img src={event.imageUrl} alt={event.title} className="w-full h-full object-cover" />
              </div>
            )}
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-2">
                <Badge className="bg-red-600">{event.type}</Badge>
                {event.externalLink && (
                  <a href={event.externalLink} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300">
                    <Link size={16} />
                  </a>
                )}
              </div>
              <h3 className="text-xl font-bold mb-2">{event.title}</h3>
              <p className="text-gray-400 text-sm mb-4 line-clamp-2">{event.description}</p>
              <div className="space-y-2 text-sm">
                <p><Calendar size={14} className="inline mr-2" />{new Date(event.date).toLocaleDateString()}</p>
                <p><MapPin size={14} className="inline mr-2" />{event.venue}</p>
              </div>
              <Button size="sm" className="mt-4 w-full bg-blue-600 hover:bg-blue-700" onClick={() => openAward(event)}>
                <Award size={14} className="mr-1" /> Award Road Points
              </Button>
              <div className="flex gap-2 mt-2">
                <Button size="sm" variant="outline" onClick={() => openEdit(event)} className="flex-1">
                  <Edit size={14} className="mr-1" /> Edit
                </Button>
                <Button size="sm" variant="destructive" onClick={() => handleDelete(event.id)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {events.length === 0 && (
          <div className="col-span-full text-center py-12 text-gray-400">
            No events created yet
          </div>
        )}
      </div>

      <Dialog open={!!awardEvent} onOpenChange={(o) => !o && setAwardEvent(null)}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Road Points - {awardEvent?.title}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Event type</Label>
              <Select value={catKey} onValueChange={setCatKey}>
                <SelectTrigger className="bg-zinc-800 border-zinc-700 mt-1"><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent className="bg-zinc-800 border-zinc-700 max-h-64">
                  {rpCats.map((c) => <SelectItem key={c.key} value={c.key}>{c.name} ({c.points} pts)</SelectItem>)}
                </SelectContent>
              </Select>
              {selCat && <p className="text-xs text-gray-400 mt-1">Each member gets {selCat.perUnit ? `${selCat.points} pts per 5000 km ridden` : `${selCat.points} pts`}{selCat.maxPerYear > 0 ? `, max ${selCat.maxPerYear} per year` : ''}. Rank and badge update automatically.</p>}
            </div>
            {selCat?.perUnit && (
              <div>
                <Label>Distance ridden (km) - same for everyone</Label>
                <Input type="number" step="1" min="0" value={km} onChange={(e) => setKm(e.target.value)} className="bg-zinc-800 border-zinc-700 mt-1" />
                <p className="text-xs text-gray-400 mt-1">{selCat.points} pts per 5000 km. {Number(km) || 0} km = {Math.round(selCat.points * ((Number(km) || 0) / 5000) * 100) / 100} pts. You can set a different distance for any member below.</p>
              </div>
            )}
            <div><Label>Members who attended</Label><MemberPicker members={rpMembers} selected={picked} setSelected={setPicked} /></div>
            {selCat?.perUnit && picked.length > 0 && (
              <div className="space-y-1">
                <p className="text-sm font-semibold">Distance per member (optional)</p>
                {picked.map((id) => {
                  const mem = rpMembers.find((x) => x.id === id)
                  const val = kmBy[id] !== undefined ? kmBy[id] : ''
                  const eff = val === '' ? (Number(km) || 0) : (Number(val) || 0)
                  return (
                    <div key={id} className="flex items-center gap-2 text-sm p-2 rounded bg-zinc-800/60">
                      <span className="flex-1 truncate">{mem?.name || id}</span>
                      <Input type="number" min="0" placeholder={String(km || 0)} value={val} onChange={(e) => setKmBy({ ...kmBy, [id]: e.target.value })} className="bg-zinc-900 border-zinc-700 w-24 h-8" />
                      <span className="text-xs text-gray-400 w-16 text-right">km = {Math.round(selCat.points * (eff / 5000) * 100) / 100}</span>
                    </div>
                  )
                })}
              </div>
            )}
            <Button onClick={doAward} disabled={awarding} className="w-full bg-green-600 hover:bg-green-700">{awarding ? 'Awarding...' : `Award Points to ${picked.length} member(s)`}</Button>
            {given.length > 0 && (
              <div className="space-y-1">
                <p className="text-sm font-semibold">Already awarded for this event</p>
                {given.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm p-2 rounded bg-zinc-800/60">
                    <span>{a.memberName} <span className="text-gray-400 text-xs">{a.categoryName}{a.capped ? ' (limit reached)' : ''}</span></span>
                    <span className="flex items-center gap-2"><strong className="text-green-500">+{a.pointsApplied}</strong>
                      <button type="button" onClick={() => undoAward(a)} className="text-gray-400 hover:text-red-500" aria-label="Undo"><Trash2 size={14} /></button></span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingEvent ? 'Edit Event' : 'Create Event'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label>Title *</Label>
              <Input
                value={formData.title}
                onChange={(e) => setFormData({...formData, title: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData({...formData, description: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Date *</Label>
                <Input
                  type="datetime-local"
                  value={formData.date}
                  onChange={(e) => setFormData({...formData, date: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
              <div>
                <Label>Type</Label>
                <Select value={formData.type} onValueChange={(v) => setFormData({...formData, type: v})}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    <SelectItem value="Rally">Rally</SelectItem>
                    <SelectItem value="Show">Bike Show</SelectItem>
                    <SelectItem value="Charity">Charity</SelectItem>
                    <SelectItem value="Meet">Meet & Greet</SelectItem>
                    <SelectItem value="Party">Party</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Venue</Label>
              <Input
                value={formData.venue}
                onChange={(e) => setFormData({...formData, venue: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
              />
            </div>
            <div>
              <Label>Image URL</Label>
              <Input
                value={formData.imageUrl}
                onChange={(e) => setFormData({...formData, imageUrl: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="https://..."
              />
              {formData.imageUrl && (
                <div className="mt-2 h-32 bg-zinc-800 rounded overflow-hidden">
                  <img src={formData.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                </div>
              )}
            </div>
            <div>
              <Label>External Link</Label>
              <Input
                value={formData.externalLink}
                onChange={(e) => setFormData({...formData, externalLink: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="https://facebook.com/event/..."
              />
              <p className="text-xs text-gray-400 mt-1">Link to Facebook event, registration page, etc.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">
              {editingEvent ? 'Update' : 'Create'} Event
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Applications Tab with Document Viewing and Approval
function ApplicationsTab({ token }) {
  const [applications, setApplications] = useState([])
  const [selectedApp, setSelectedApp] = useState(null)
  const [showDocDialog, setShowDocDialog] = useState(false)
  const [approvalType, setApprovalType] = useState('prospect')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    fetchApplications()
  }, [])

  const deleteApplication = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/admin/applications/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not delete application')
      toast.success('Application permanently deleted')
      setDeleteTarget(null)
      fetchApplications()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setDeleting(false)
    }
  }

  const fetchApplications = async () => {
    const res = await fetch('/api/admin/applications', { headers: { Authorization: `Bearer ${token}` } })
    setApplications(await res.json())
  }

  const updateStatus = async (id, status, memberType = 'prospect') => {
    await fetch(`/api/admin/applications/${id}`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ status, memberType })
    })
    toast.success(`Application ${status}`)
    fetchApplications()
  }

  const viewDocuments = (app) => {
    setSelectedApp(app)
    setShowDocDialog(true)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Applications</h1>
        <p className="text-gray-400">Review membership applications</p>
      </div>

      <div className="space-y-4">
        {applications.map((app) => (
          <Card key={app.id} className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-6">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 mb-2 flex-wrap">
                    <h3 className="text-xl font-bold break-words">{app.name}</h3>
                    <Badge className={
                      app.status === 'pending' ? 'bg-yellow-600' :
                      app.status === 'approved' ? 'bg-green-600' : 'bg-red-600'
                    }>
                      {app.status}
                    </Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      className="ml-auto border-red-700 text-red-500 hover:bg-red-950"
                      onClick={() => setDeleteTarget(app)}
                    >
                      <Trash2 size={14} className="mr-1" /> Delete
                    </Button>
                    {app.memberType && app.status === 'approved' && (
                      <Badge className={app.memberType === 'member' ? 'bg-blue-600' : 'bg-orange-600'}>
                        {app.memberType === 'member' ? '✓ Member' : '⏳ Prospect'}
                      </Badge>
                    )}
                  </div>
                  <div className="grid md:grid-cols-2 gap-2 text-sm text-gray-400">
                    <p className="break-all"><Mail size={14} className="inline mr-2" />{app.email}</p>
                    <p><User size={14} className="inline mr-2" />{app.phone}</p>
                    <p><Bike size={14} className="inline mr-2" />{app.bike}</p>
                    <p><Clock size={14} className="inline mr-2" />{app.experience}</p>
                  </div>
                  <p className="mt-2 text-gray-300 break-words">{app.reason}</p>
                  
                  {/* Document Status */}
                  <div className="mt-3 flex gap-2 flex-wrap">
                    {app.aadhaarCard && (
                      <Badge variant="outline" className="border-green-500 text-green-500">
                        <FileText size={12} className="mr-1" /> Aadhaar Uploaded
                      </Badge>
                    )}
                    {app.drivingLicense && (
                      <Badge variant="outline" className="border-green-500 text-green-500">
                        <FileText size={12} className="mr-1" /> DL Uploaded
                      </Badge>
                    )}
                    {(app.aadhaarCard || app.drivingLicense) && (
                      <Button size="sm" variant="outline" onClick={() => viewDocuments(app)}>
                        <Eye size={14} className="mr-1" /> View Documents
                      </Button>
                    )}
                  </div>
                  
                  <p className="text-xs text-gray-400 mt-2">
                    Applied: {new Date(app.createdAt).toLocaleDateString()}
                  </p>
                </div>
                {app.status === 'pending' && (
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2 items-center flex-wrap">
                      <Label className="text-sm whitespace-nowrap">Approve as:</Label>
                      <Select value={approvalType} onValueChange={setApprovalType}>
                        <SelectTrigger className="bg-zinc-800 border-zinc-700 w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-zinc-800 border-zinc-700">
                          <SelectItem value="prospect">⏳ Prospect</SelectItem>
                          <SelectItem value="member">✓ Member</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <Button onClick={() => updateStatus(app.id, 'approved', approvalType)} className="bg-green-600 hover:bg-green-700">
                        <CheckCircle size={16} className="mr-1" /> Approve
                      </Button>
                      <Button onClick={() => updateStatus(app.id, 'rejected')} variant="destructive">
                        <XCircle size={16} className="mr-1" /> Reject
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
        {applications.length === 0 && (
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-12 text-center text-gray-400">
              No applications yet
            </CardContent>
          </Card>
        )}
      </div>

      {/* Permanent delete confirmation */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-md">
          <DialogHeader>
            <DialogTitle>Delete application permanently?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-400">
            <strong className="text-white">{deleteTarget?.name}</strong>&apos;s application will be removed for good and cannot be restored.
            Their Driving License and ID card stay safe in the <strong>Documents Vault</strong>.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={deleteApplication} disabled={deleting}>
              {deleting ? 'Deleting...' : 'Delete permanently'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Document Viewing Dialog */}
      <Dialog open={showDocDialog} onOpenChange={setShowDocDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Documents - {selectedApp?.name}</DialogTitle>
          </DialogHeader>
          <div className="grid md:grid-cols-2 gap-6 py-4">
            {selectedApp?.aadhaarCard && (
              <div>
                <h4 className="font-medium mb-2">Aadhaar Card (Self-Attested)</h4>
                <p className="text-xs text-gray-400 mb-2">{selectedApp.aadhaarFileName}</p>
                <div className="border border-zinc-700 rounded-lg overflow-hidden bg-zinc-800">
                  <img 
                    src={`data:image/jpeg;base64,${selectedApp.aadhaarCard}`} 
                    alt="Aadhaar Card" 
                    className="w-full h-auto"
                  />
                </div>
              </div>
            )}
            {selectedApp?.drivingLicense && (
              <div>
                <h4 className="font-medium mb-2">Driving License (Self-Attested)</h4>
                <p className="text-xs text-gray-400 mb-2">{selectedApp.drivingLicenseFileName}</p>
                <div className="border border-zinc-700 rounded-lg overflow-hidden bg-zinc-800">
                  <img 
                    src={`data:image/jpeg;base64,${selectedApp.drivingLicense}`} 
                    alt="Driving License" 
                    className="w-full h-auto"
                  />
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDocDialog(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Backup downloads (super admin only - the API also enforces this)
function DownloadsCard({ token }) {
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState('')
  const [origin, setOrigin] = useState('')

  useEffect(() => { setOrigin(window.location.origin) }, [])

  const shareLinks = [
    { kind: 'deploy', label: 'VPS Deploy Package (ready to run)', path: '/api/download/deploy' },
    { kind: 'package', label: 'Website + Database (ZIP)', path: '/api/download/package' },
    { kind: 'database', label: 'Database export (JSON)', path: '/api/download/database' },
  ]

  const copyLink = async (kind, url) => {
    let ok = false
    try {
      await navigator.clipboard.writeText(url)
      ok = true
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = url
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand('copy')
        document.body.removeChild(ta)
      } catch { ok = false }
    }
    if (ok) {
      setCopied(kind)
      setTimeout(() => setCopied(c => (c === kind ? '' : c)), 2000)
    } else {
      toast.error('Could not copy link — select the link text and copy it')
    }
  }

  const download = async (kind, fallbackName) => {
    setBusy(kind)
    try {
      const res = await fetch(`/api/download/${kind}`, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'Download failed')
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const header = res.headers.get('Content-Disposition') || ''
      a.download = header.match(/filename="([^"]+)"/)?.[1] || fallbackName
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      const count = res.headers.get('X-Document-Count')
      toast.success(count ? `Download started - ${count} database records` : 'Download started')
    } catch (e) { toast.error(e.message) } finally { setBusy('') }
  }

  return (
    <Card className="bg-zinc-900/50 border-zinc-800 mt-6">
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2"><Download size={18} className="text-red-500" /> Backups &amp; Downloads</CardTitle>
        <CardDescription>Only visible to the super admin. Every ZIP contains a fresh database snapshot in database_export/, the uploaded documents in uploads/, an .env.example template and VPS deploy scripts (deploy/restore-database.mjs, deploy/start.sh, deploy/iltmc.service, VPS_DEPLOY_README.txt). The VPS Deploy Package is ready to upload and run on your server (built server, or full source if the site is not built); the Website ZIP contains the full source code without node_modules or .env secrets. The database export is a complete restorable backup (all collections, _id, passwords and dates). These files contain private data - keep them safe.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          <Button variant="outline" className="border-zinc-700" disabled={!!busy} onClick={() => download('deploy', 'iltmc-vps-deploy.zip')}>
            <Download size={16} className="mr-2" /> {busy === 'deploy' ? 'Preparing ZIP...' : 'Download VPS Deploy Package (ready to run)'}
          </Button>
          <Button variant="outline" className="border-zinc-700" disabled={!!busy} onClick={() => download('package', 'iltmc-website.zip')}>
            <Download size={16} className="mr-2" /> {busy === 'package' ? 'Preparing ZIP...' : 'Download Website + Database (ZIP)'}
          </Button>
          <Button variant="outline" className="border-zinc-700" disabled={!!busy} onClick={() => download('database', 'iltmc-database-export.json')}>
            <Download size={16} className="mr-2" /> {busy === 'database' ? 'Exporting...' : 'Download Database (JSON)'}
          </Button>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-4 space-y-3">
          <div>
            <p className="text-sm font-medium text-zinc-200 flex items-center gap-2"><Link size={14} className="text-red-500" /> Shareable download links</p>
            <p className="text-xs text-zinc-400 mt-1">Open or paste a link in any browser to download straight away - it carries your admin sign-in and builds a fresh bundle from the current website code and live database. Anyone with the link can download until it expires (7 days), so share it only with people who should have access.</p>
          </div>
          <ul className="space-y-2">
            {shareLinks.map((l) => {
              const url = `${origin}${l.path}?token=${encodeURIComponent(token)}`
              return (
                <li key={l.kind} className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-zinc-300">{l.label}</p>
                    <code className="block text-xs text-zinc-300 break-all" title={url}>{origin ? url : l.path}</code>
                  </div>
                  <Button size="sm" variant="outline" className="border-zinc-700 shrink-0" disabled={!origin} onClick={() => copyLink(l.kind, url)}>
                    {copied === l.kind ? <ClipboardCheck size={14} className="mr-1.5 text-green-500" /> : <Link size={14} className="mr-1.5" />}
                    {copied === l.kind ? 'Copied' : 'Copy link'}
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      </CardContent>
    </Card>
  )
}

// Weekend Rides Tab (admin: create, manage, keep records)
function WeekendRidesTab({ token }) {
  const [rides, setRides] = useState([])
  const [filter, setFilter] = useState('open')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const emptyForm = { title: '', date: '', time: '', meetingPoint: '', destination: '', distanceKm: '', maxRiders: '', description: '' }
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState(null)
  const [attRide, setAttRide] = useState(null)
  const [attIds, setAttIds] = useState([])
  const [attSaving, setAttSaving] = useState(false)
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const today = clubToday()

  const openAttendance = (r) => {
    setAttRide(r)
    setAttIds((r.participants || []).filter((p) => p.attended).map((p) => p.memberId))
  }
  const saveAttendance = async () => {
    setAttSaving(true)
    try {
      const res = await fetch(`/api/weekend-rides/${attRide.id}/attendance`, { method: 'POST', headers, body: JSON.stringify({ memberIds: attIds }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save attendance')
      toast.success(data.credited ? `${data.message} - ${data.kmEach} km added to each` : data.message)
      setAttRide(null)
      fetchRides()
    } catch (e) { toast.error(e.message) }
    setAttSaving(false)
  }

  const fetchRides = async () => {
    const res = await fetch('/api/weekend-rides', { headers })
    if (res.ok) setRides((await res.json()).rides || [])
  }
  useEffect(() => { fetchRides() }, [])

  const openCreate = () => { setEditing(null); setForm(emptyForm); setShowForm(true) }
  const openEdit = (r) => {
    setEditing(r)
    setForm({ title: r.title, date: r.date, time: r.time || '', meetingPoint: r.meetingPoint, destination: r.destination || '', distanceKm: r.distanceKm || '', maxRiders: r.maxRiders || '', description: r.description || '' })
    setShowForm(true)
  }
  const save = async () => {
    if (!form.title.trim() || !form.date || !form.meetingPoint.trim()) return toast.error('Title, date and meeting point are required')
    setSaving(true)
    try {
      const res = await fetch(editing ? `/api/weekend-rides/${editing.id}` : '/api/weekend-rides', { method: editing ? 'PUT' : 'POST', headers, body: JSON.stringify(form) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save')
      toast.success(editing ? 'Ride updated' : 'Weekend ride created')
      setShowForm(false)
      fetchRides()
    } catch (e) { toast.error(e.message) } finally { setSaving(false) }
  }
  const setStatus = async (id, status) => {
    const res = await fetch(`/api/weekend-rides/${id}`, { method: 'PUT', headers, body: JSON.stringify({ status }) })
    if (!res.ok) return toast.error('Could not update ride')
    toast.success(`Ride ${status}`)
    fetchRides()
  }
  const remove = async (id) => {
    if (!window.confirm('Delete this ride record permanently? Prefer "Cancel" or "Complete" to keep a record.')) return
    const res = await fetch(`/api/weekend-rides/${id}`, { method: 'DELETE', headers })
    if (!res.ok) return toast.error('Could not delete')
    toast.success('Ride record deleted')
    fetchRides()
  }

  const shown = rides.filter((r) => filter === 'all' || r.status === filter)
  const color = { open: 'bg-green-600', cancelled: 'bg-red-600', completed: 'bg-gray-600' }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Weekend Rides</h1>
          <p className="text-gray-400">Members can join these rides from their portal. Every ride and its rider list stays on record here.</p>
        </div>
        <Button onClick={openCreate} className="bg-red-600 hover:bg-red-700 w-full sm:w-auto"><Plus size={16} className="mr-2" /> Create Ride</Button>
      </div>

      <div className="flex gap-2 flex-wrap">
        {['open', 'completed', 'cancelled', 'all'].map((f) => (
          <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} className={filter === f ? 'bg-zinc-700' : 'border-zinc-700'} onClick={() => setFilter(f)}>
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </Button>
        ))}
      </div>

      <div className="space-y-3">
        {shown.map((r) => (
          <Card key={r.id} className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-lg">{r.title}</h3>
                    <Badge className={color[r.status]}>{r.status}</Badge>
                  </div>
                  <p className="text-sm text-gray-400">{r.date}{r.time ? ` · ${r.time}` : ''} · Meet: {r.meetingPoint}{r.destination ? ` → ${r.destination}` : ''}</p>
                  <p className="text-xs text-gray-400">By {r.createdByName} ({r.createdByRole}){r.distanceKm > 0 ? ` · ${r.distanceKm} km` : ''}{r.maxRiders > 0 ? ` · max ${r.maxRiders}` : ''}</p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  {r.status === 'open' && <Button size="sm" className="bg-green-600 hover:bg-green-700" onClick={() => setStatus(r.id, 'completed')}><CheckCircle size={14} className="mr-1" /> Complete</Button>}
                  {r.status === 'open' && <Button size="sm" variant="destructive" onClick={() => setStatus(r.id, 'cancelled')}><XCircle size={14} className="mr-1" /> Cancel</Button>}
                  {r.status !== 'cancelled' && r.date <= today && (
                    <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => openAttendance(r)}>
                      <Users size={14} className="mr-1" /> {r.attendanceMarked ? 'Edit Attendance' : 'Mark Attendance'}
                    </Button>
                  )}
                  {r.status !== 'open' && <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => setStatus(r.id, 'open')}>Reopen</Button>}
                  <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => openEdit(r)}><Edit size={14} className="mr-1" /> Edit</Button>
                  <Button size="sm" variant="outline" className="border-red-700 text-red-500" onClick={() => remove(r.id)}><Trash2 size={14} /></Button>
                </div>
              </div>
              <button type="button" onClick={() => setExpanded(expanded === r.id ? null : r.id)} className="text-sm text-blue-400 hover:text-blue-300 flex items-center gap-1">
                <Users size={14} /> {r.participantCount} rider{r.participantCount === 1 ? '' : 's'} joined{r.attendanceMarked ? ` · ${r.attendedCount} attended` : ''} {expanded === r.id ? '▲' : '▼'}
              </button>
              {expanded === r.id && (
                <div className="grid sm:grid-cols-2 gap-2">
                  {(r.participants || []).map((p) => (
                    <div key={p.memberId} className="p-2 rounded bg-zinc-800/60 text-sm">
                      <p className="font-medium">{p.name}{p.roadName ? ` "${p.roadName}"` : ''} {p.attended && <span className="text-green-500 text-xs">✓ attended</span>}</p>
                      <p className="text-xs text-gray-400">{p.phone || '-'} · joined {new Date(p.joinedAt).toLocaleDateString()}</p>
                    </div>
                  ))}
                  {(r.participants || []).length === 0 && <p className="text-sm text-gray-400">No riders yet</p>}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
        {shown.length === 0 && <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-10 text-center text-gray-400">No {filter === 'all' ? '' : filter} rides</CardContent></Card>}
      </div>

      <Dialog open={!!attRide} onOpenChange={(o) => !o && setAttRide(null)}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Attendance - {attRide?.title}</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-400">
            Tick the riders who actually showed up.{attRide?.distanceKm > 0 ? ` Each gets ${attRide.distanceKm} km added to their kilometers and the leaderboard.` : ' (This ride has no distance set, so no km will be added.)'} Each attended ride counts in ILT Charity / Club Rides: 0.5 RP once 5 attended rides are reached (10 stays 0.5); fewer than 5 earns −0.5 RP.
          </p>
          <div className="space-y-2">
            {(attRide?.participants || []).map((p) => (
              <label key={p.memberId} className="flex items-center gap-3 p-2 rounded bg-zinc-800/60 cursor-pointer">
                <input type="checkbox" checked={attIds.includes(p.memberId)} onChange={(e) => setAttIds(e.target.checked ? [...attIds, p.memberId] : attIds.filter((x) => x !== p.memberId))} />
                <span>{p.name}{p.roadName ? ` "${p.roadName}"` : ''}</span>
              </label>
            ))}
            {(attRide?.participants || []).length === 0 && <p className="text-sm text-gray-400">No riders joined this ride.</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setAttRide(null)}>Close</Button>
            <Button onClick={saveAttendance} disabled={attSaving} className="bg-red-600 hover:bg-red-700">{attSaving ? 'Saving...' : 'Save Attendance'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editing ? 'Edit Weekend Ride' : 'Create Weekend Ride'}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Title *</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Date *</Label><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
              <div><Label>Time</Label><Input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            </div>
            <div><Label>Meeting point *</Label><Input value={form.meetingPoint} onChange={(e) => setForm({ ...form, meetingPoint: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            <div><Label>Destination</Label><Input value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Distance (km)</Label><Input type="number" min="0" value={form.distanceKm} onChange={(e) => setForm({ ...form, distanceKm: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
              <div><Label>Max riders (0 = no limit)</Label><Input type="number" min="0" value={form.maxRiders} onChange={(e) => setForm({ ...form, maxRiders: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            </div>
            <div><Label>Details</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowForm(false)}>Close</Button>
            <Button onClick={save} disabled={saving} className="bg-red-600 hover:bg-red-700">{saving ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Yearly reminder email: ask members to re-share their RP sheet link
function ReminderCard({ token }) {
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const [audience, setAudience] = useState('no_link')
  const [subject, setSubject] = useState('Please re-share your RP sheet link')
  const [message, setMessage] = useState('The new ride year rank points update is coming up.\n\nPlease open the Member Portal, go to the RP Sheet tab and make sure your Google Sheet link is saved and shared as "Anyone with the link can view", so we can update your Rank Points.\n\nRide safe,\nILTMC')
  const [count, setCount] = useState(null)
  const [sending, setSending] = useState(false)

  const check = async (a = audience) => {
    const r = await fetch('/api/admin/rank-points/reminder', { method: 'POST', headers: H, body: JSON.stringify({ audience: a, dryRun: true }) })
    if (r.ok) setCount(await r.json())
  }
  useEffect(() => { check() }, [])

  const send = async () => {
    if (!window.confirm(`Send this email to ${count?.count ?? 0} member(s)?`)) return
    setSending(true)
    try {
      const r = await fetch('/api/admin/rank-points/reminder', { method: 'POST', headers: H, body: JSON.stringify({ audience, subject, message }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not send')
      d.failed ? toast.error(d.message) : toast.success(d.message)
    } catch (e) { toast.error(e.message) }
    setSending(false)
  }

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader><CardTitle className="text-lg flex items-center gap-2"><Mail size={18} className="text-red-500" /> Yearly Reminder Email</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-gray-400">Email members before the yearly points update so they re-share their sheet link. (Sent through your Gmail SMTP settings.)</p>
        <div className="flex gap-2 flex-wrap">
          {[['no_link', 'Members without a sheet link'], ['all', 'All active members']].map(([v, l]) => (
            <Button key={v} size="sm" variant={audience === v ? 'default' : 'outline'} className={audience === v ? 'bg-zinc-700' : 'border-zinc-700'} onClick={() => { setAudience(v); check(v) }}>{l}</Button>
          ))}
        </div>
        <div><Label>Subject</Label><Input value={subject} onChange={(e) => setSubject(e.target.value)} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
        <div><Label>Message</Label><Textarea rows={6} value={message} onChange={(e) => setMessage(e.target.value)} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
        <div className="flex items-center gap-3 flex-wrap">
          <Button onClick={send} disabled={sending || !count?.count} className="bg-red-600 hover:bg-red-700">{sending ? 'Sending...' : `Send to ${count?.count ?? 0} member(s)`}</Button>
          {count?.sample?.length > 0 && <span className="text-xs text-gray-400">e.g. {count.sample.join(', ')}</span>}
        </div>
      </CardContent>
    </Card>
  )
}

// Manual increase / reduction of a single member's RP points
function ManualPointsCard({ token }) {
  const [members, setMembers] = useState([])
  const [memberId, setMemberId] = useState('')
  const [direction, setDirection] = useState('increase')
  const [points, setPoints] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState(null)

  useEffect(() => {
    fetch('/api/admin/members', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => setMembers(Array.isArray(d) ? d : []))
      .catch(() => {})
  }, [token])

  const selected = members.find((m) => m.id === memberId)

  const submit = async () => {
    if (!memberId) return toast.error('Select a member')
    const value = Math.abs(Number(points))
    if (!Number.isFinite(value) || value <= 0) return toast.error('Enter a number of points greater than 0')
    setSaving(true)
    try {
      const res = await fetch('/api/admin/rank-points/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ memberId, delta: direction === 'reduce' ? -value : value, reason })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not update RP points')
      toast.success(data.message)
      setResult(data)
      setPoints(''); setReason('')
      setMembers((ms) => ms.map((m) => (m.id === memberId ? { ...m, rankPoints: data.after, rank: data.rank || m.rank } : m)))
    } catch (e) { toast.error(e.message) }
    setSaving(false)
  }

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardContent className="p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Manual RP adjustment</h2>
          <p className="text-sm text-gray-400">Increase or reduce a member&apos;s Rank Points manually. Their rank badge updates automatically.</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <Label>Member</Label>
            <Select value={memberId} onValueChange={(v) => { setMemberId(v); setResult(null) }}>
              <SelectTrigger className="bg-zinc-800 border-zinc-700 mt-1"><SelectValue placeholder="Select member" /></SelectTrigger>
              <SelectContent className="bg-zinc-800 border-zinc-700 max-h-64">
                {members.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}{m.roadName ? ` "${m.roadName}"` : ''}</SelectItem>)}
              </SelectContent>
            </Select>
            {selected && <p className="text-xs text-gray-400 mt-1">Current RP: {Number(selected.rankPoints) || 0}{selected.rank ? ` · ${selected.rank}` : ''}</p>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Action</Label>
              <Select value={direction} onValueChange={setDirection}>
                <SelectTrigger className="bg-zinc-800 border-zinc-700 mt-1"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-zinc-800 border-zinc-700">
                  <SelectItem value="increase">Increase (+)</SelectItem>
                  <SelectItem value="reduce">Reduce (−)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>RP points</Label>
              <Input type="number" min="0" step="0.01" inputMode="decimal" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="e.g. 5" className="bg-zinc-800 border-zinc-700 mt-1" />
            </div>
          </div>
        </div>
        <div>
          <Label>Reason (optional)</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Correction, ride points" className="bg-zinc-800 border-zinc-700 mt-1" />
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Button onClick={submit} disabled={saving} className={direction === 'reduce' ? 'bg-orange-600 hover:bg-orange-700' : 'bg-green-600 hover:bg-green-700'}>
            {saving ? 'Saving...' : direction === 'reduce' ? 'Reduce RP' : 'Add RP'}
          </Button>
          {result && <p className="text-sm text-gray-300">{result.before} → <strong>{result.after}</strong> RP{result.rank ? ` · ${result.rank}` : ''}</p>}
        </div>
      </CardContent>
    </Card>
  )
}

// Bulk Rank Points import (master list or individual member RP sheets)
function RpImportTab({ token }) {
  const [mode, setMode] = useState('master')
  const [year, setYear] = useState(String(clubYear()))
  const [files, setFiles] = useState([])
  const [rows, setRows] = useState([])
  const [members, setMembers] = useState([])
  const [problems, setProblems] = useState([])
  const [years, setYears] = useState([])
  const [loading, setLoading] = useState(false)
  const [applying, setApplying] = useState(false)
  const [done, setDone] = useState(null)
  const auth = { Authorization: `Bearer ${token}` }

  const readFiles = async (list) => {
    const out = []
    for (const f of Array.from(list)) {
      if (f.size > 6 * 1024 * 1024) { toast.error(`${f.name} is too large (max 6 MB)`); continue }
      const data = await new Promise((resolve) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result).split(',')[1])
        r.readAsDataURL(f)
      })
      out.push({ fileName: f.name, fileData: data })
    }
    setFiles(out)
    setRows([]); setProblems([]); setDone(null)
  }

  const downloadTemplate = async () => {
    const res = await fetch('/api/admin/rank-points/template', { headers: auth })
    if (!res.ok) return toast.error('Could not download template')
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a'); a.href = url; a.download = 'iltmc-rank-points-template.xlsx'
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  const [syncInfo, setSyncInfo] = useState(null)

  const preview = async () => {
    if (mode !== 'sync' && !files.length) return toast.error('Choose a file first')
    setLoading(true); setDone(null); setSyncInfo(null)
    try {
      const res = await fetch(mode === 'sync' ? '/api/admin/rank-points/sync-preview' : '/api/admin/rank-points/preview', {
        method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'sync' ? { year: year.trim() } : { mode, year: year.trim(), files })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not read the file')
      setRows((data.rows || []).map((r) => ({ ...r, include: !!r.memberId })))
      setMembers(data.members || [])
      setProblems(data.problems || [])
      setYears(data.years || [])
      if (mode === 'sync') setSyncInfo({ withLink: data.withLink, withoutLink: data.withoutLink })
      if (!(data.rows || []).length) toast.error('No rank points found - check the year and the sheets')
    } catch (e) { toast.error(e.message) }
    setLoading(false)
  }

  const updateRow = (i, patch) => setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))

  const apply = async () => {
    const chosen = rows.filter((r) => r.include && r.memberId)
    if (!chosen.length) return toast.error('Nothing selected to apply')
    if (!window.confirm(`Update rank points and badges for ${chosen.length} member(s)?`)) return
    setApplying(true)
    try {
      const res = await fetch('/api/admin/rank-points/apply', {
        method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ rideYear: year.trim(), rows: chosen.map((r) => ({ memberId: r.memberId, points: r.points, source: r.source })) })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not apply')
      toast.success(data.message)
      setDone(data)
      setRows([]); setFiles([])
    } catch (e) { toast.error(e.message) }
    setApplying(false)
  }

  const matchBadge = { exact: 'bg-green-600', approx: 'bg-yellow-600', multiple: 'bg-orange-600', none: 'bg-red-600' }
  const matchLabel = { exact: 'Matched', approx: 'Similar name', multiple: 'Pick member', none: 'Not found' }

  if (mode === 'export') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Rank Points Import</h1>
          <p className="text-gray-400">Export rank point sheets to Excel: everyone at once, or one member.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button className="bg-red-600 hover:bg-red-700"><Download size={14} className="mr-1" /> Export to Excel</Button>
          <Button variant="outline" className="border-zinc-700" onClick={() => { setMode('master'); setRows([]) }}><Upload size={14} className="mr-1" /> Import options</Button>
        </div>
        <RpExportTool token={token} />
      </div>
    )
  }

  if (mode === 'scorecard') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Rank Points Import</h1>
          <p className="text-gray-400">Yearly scorecard: enter counts and kilometres for every member and get their points and rank.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button className="bg-red-600 hover:bg-red-700">Yearly scorecard (counts &amp; km)</Button>
          <Button variant="outline" className="border-zinc-700" onClick={() => { setMode('master'); setRows([]) }}><Upload size={14} className="mr-1" /> Excel / Sheet options</Button>
          <Button variant="outline" className="border-zinc-700" onClick={() => setMode('export')}><Download size={14} className="mr-1" /> Export to Excel</Button>
        </div>
        <ScorecardTool token={token} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Rank Points Import</h1>
        <p className="text-gray-400">Update many members&apos; rank points at once (e.g. every year). Their rank and badge update automatically.</p>
      </div>

      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-5 space-y-4">
          <div className="flex gap-2 flex-wrap">
            <Button variant={mode === 'master' ? 'default' : 'outline'} className={mode === 'master' ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => { setMode('master'); setRows([]) }}>Master list (one Excel)</Button>
            <Button variant={mode === 'individual' ? 'default' : 'outline'} className={mode === 'individual' ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => { setMode('individual'); setRows([]) }}>Individual member sheets</Button>
            <Button variant={mode === 'sync' ? 'default' : 'outline'} className={mode === 'sync' ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => { setMode('sync'); setRows([]); setProblems([]) }}>
              <RefreshCw size={14} className="mr-1" /> Sync from member links
            </Button>
            <Button variant="outline" className="border-zinc-700" onClick={() => { setMode('scorecard'); setRows([]); setProblems([]) }}>
              <Award size={14} className="mr-1" /> Yearly scorecard (counts &amp; km)
            </Button>
            <Button variant="outline" className="border-zinc-700" onClick={() => { setMode('export'); setRows([]); setProblems([]) }}>
              <Download size={14} className="mr-1" /> Export to Excel
            </Button>
          </div>
          <p className="text-sm text-gray-400">
            {mode === 'master'
              ? 'One Excel/CSV with a row per member: a "Name" column and a "Total Accumulated RP" column (optional "Year" column).'
              : mode === 'sync'
              ? 'Reads the Google Sheet link every member saved in their RP Sheet tab and picks the "Total Accumulated RP" under the chosen RIDE YEAR. The sheet must be shared as "Anyone with the link can view". Nothing changes until you click Apply.'
              : 'Upload each member\'s own RP sheet (several files at once). The "Total Accumulated RP" under the chosen RIDE YEAR is read. The member is matched by the sheet tab name or the file name.'}
          </p>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label>Ride year (starting year)</Label>
              <Input value={year} onChange={(e) => setYear(e.target.value)} placeholder="2026" className="bg-zinc-800 border-zinc-700 mt-1" />
              <p className="text-xs text-gray-400 mt-1">e.g. 2026 reads the block "RIDE YEAR: 1Jan 2026 - 31Dec 2026". Leave empty to use the current year block.</p>
            </div>
            {mode !== 'sync' && (
              <div>
                <Label>{mode === 'master' ? 'Excel / CSV file' : 'Member sheets (.xlsx, .xls, .csv)'}</Label>
                <Input type="file" multiple={mode === 'individual'} accept=".xlsx,.xls,.csv" onChange={(e) => readFiles(e.target.files)} className="bg-zinc-800 border-zinc-700 mt-1" />
                {files.length > 0 && <p className="text-xs text-green-500 mt-1">{files.length} file(s) ready</p>}
              </div>
            )}
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button onClick={preview} disabled={loading || (mode !== 'sync' && !files.length)} className="bg-red-600 hover:bg-red-700">
              {loading ? (mode === 'sync' ? 'Fetching sheets... (can take a minute)' : 'Reading...') : (mode === 'sync' ? 'Fetch from Google Sheets' : 'Preview Changes')}
            </Button>
            {mode === 'master' && <Button variant="outline" className="border-zinc-700" onClick={downloadTemplate}><Download size={14} className="mr-1" /> Download Template</Button>}
          </div>
        </CardContent>
      </Card>

      <ManualPointsCard token={token} />

      {problems.length > 0 && (
        <Card className="bg-red-950/30 border-red-900"><CardContent className="p-4 text-sm space-y-1">
          {problems.map((p, i) => <p key={i}><strong>{p.file}</strong>: {p.error}</p>)}
        </CardContent></Card>
      )}
      {syncInfo && <p className="text-sm text-gray-400">{syncInfo.withLink} member(s) have a sheet link; {syncInfo.withoutLink} have none and were skipped.</p>}
      {years.length > 0 && <p className="text-xs text-gray-400">Ride years found in the files: {years.join(', ')}</p>}

      {rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-lg font-semibold">Preview ({rows.filter((r) => r.include && r.memberId).length} of {rows.length} will be updated)</h2>
            <Button onClick={apply} disabled={applying} className="bg-green-600 hover:bg-green-700">{applying ? 'Applying...' : 'Apply Changes'}</Button>
          </div>
          {rows.map((r, i) => (
            <Card key={i} className="bg-zinc-900/50 border-zinc-800">
              <CardContent className="p-3 flex flex-col md:flex-row md:items-center gap-3">
                <input type="checkbox" checked={r.include && !!r.memberId} disabled={!r.memberId} onChange={(e) => updateRow(i, { include: e.target.checked })} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">{r.name} <Badge className={`ml-1 ${matchBadge[r.matchType]}`}>{matchLabel[r.matchType]}</Badge></p>
                  <p className="text-xs text-gray-400 break-all">{r.source}{r.label ? ` · ${r.label}` : ''}</p>
                </div>
                <div className={`md:w-64 ${mode === 'sync' ? 'hidden' : ''}`}>
                  <Select value={r.memberId || ''} onValueChange={(v) => {
                    const m = members.find((x) => x.id === v)
                    updateRow(i, { memberId: v, memberName: m?.name || '', include: true, matchType: 'exact' })
                  }}>
                    <SelectTrigger className="bg-zinc-800 border-zinc-700"><SelectValue placeholder="Select member" /></SelectTrigger>
                    <SelectContent className="bg-zinc-800 border-zinc-700 max-h-64">
                      {members.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="text-sm md:text-right whitespace-nowrap">
                  <p><span className="text-gray-400">{r.memberId ? r.currentPoints : '-'}</span> → <strong className="text-red-400">{r.points}</strong> pts</p>
                  <p className="text-xs text-gray-400">{r.currentRank ? `${r.currentRank} → ` : ''}{r.newRank || '-'}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ReminderCard token={token} />

      {done && (
        <Card className="bg-green-950/30 border-green-900">
          <CardContent className="p-4 space-y-1">
            <p className="font-semibold">{done.message}</p>
            {(done.changes || []).map((c, i) => <p key={i} className="text-sm text-gray-300">{c.name}: {c.points} pts → {c.rank}</p>)}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// Reusable member checklist (search + select all)
function MemberPicker({ members, selected, setSelected }) {
  const [q, setQ] = useState('')
  const list = members.filter((m) => `${m.name} ${m.roadName || ''}`.toLowerCase().includes(q.toLowerCase()))
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  return (
    <div className="space-y-2">
      <div className="flex gap-2 items-center">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members" className="bg-zinc-800 border-zinc-700" />
        <Button type="button" size="sm" variant="outline" className="border-zinc-700 whitespace-nowrap" onClick={() => setSelected([...new Set([...selected, ...list.map((m) => m.id)])])}>Select all</Button>
        <Button type="button" size="sm" variant="outline" className="border-zinc-700" onClick={() => setSelected([])}>Clear</Button>
      </div>
      <div className="max-h-60 overflow-y-auto space-y-1 border border-zinc-800 rounded-lg p-2">
        {list.map((m) => (
          <label key={m.id} className="flex items-center gap-3 p-2 rounded hover:bg-zinc-800 cursor-pointer">
            <input type="checkbox" checked={selected.includes(m.id)} onChange={() => toggle(m.id)} />
            <span className="text-sm">{m.name}{m.roadName ? ` "${m.roadName}"` : ''}</span>
          </label>
        ))}
        {list.length === 0 && <p className="text-sm text-gray-400 p-2">No members found</p>}
      </div>
      <p className="text-xs text-gray-400">{selected.length} selected</p>
    </div>
  )
}

// Attendance for Sunday rides and club meetings (awards Road Points automatically)
function SessionsAttendance({ token }) {
  const [sessions, setSessions] = useState([])
  const [members, setMembers] = useState([])
  const [type, setType] = useState('sunday_ride')
  const [show, setShow] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ title: '', date: clubToday(), notes: '' })
  const [selected, setSelected] = useState([])
  const [saving, setSaving] = useState(false)
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  const typeLabel = { sunday_ride: 'Sunday Ride', club_meeting: 'Club Meeting' }

  const load = async () => {
    const r = await fetch(`/api/admin/attendance-sessions?type=${type}`, { headers: H })
    if (r.ok) setSessions(await r.json())
  }
  useEffect(() => { load() }, [type])
  useEffect(() => {
    fetch('/api/admin/members', { headers: H }).then((r) => r.json()).then((d) => setMembers(Array.isArray(d) ? d.filter((m) => !m.status || ['active', 'veteran'].includes(m.status)) : [])).catch(() => {})
  }, [])

  const openNew = () => { setEditing(null); setForm({ title: typeLabel[type], date: clubToday(), notes: '' }); setSelected([]); setShow(true) }
  const openEdit = (x) => { setEditing(x); setForm({ title: x.title, date: x.date, notes: x.notes || '' }); setSelected(x.attendeeIds || []); setShow(true) }

  const save = async () => {
    if (!form.date) return toast.error('Choose a date')
    setSaving(true)
    try {
      const res = await fetch(editing ? `/api/admin/attendance-sessions/${editing.id}` : '/api/admin/attendance-sessions', {
        method: editing ? 'PUT' : 'POST', headers: H, body: JSON.stringify({ ...form, type, memberIds: selected })
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Could not save')
      toast.success(d.message || 'Saved')
      setShow(false); load()
    } catch (e) { toast.error(e.message) }
    setSaving(false)
  }
  const remove = async (x) => {
    if (!window.confirm('Delete this record? Road Points given for it will be taken back.')) return
    const res = await fetch(`/api/admin/attendance-sessions/${x.id}`, { method: 'DELETE', headers: H })
    if (!res.ok) return toast.error('Could not delete')
    toast.success('Deleted'); load()
  }
  const nameOf = (id) => members.find((m) => m.id === id)?.name || 'Member'

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex gap-2">
          {Object.entries(typeLabel).map(([k, label]) => (
            <Button key={k} size="sm" variant={type === k ? 'default' : 'outline'} className={type === k ? 'bg-zinc-700' : 'border-zinc-700'} onClick={() => setType(k)}>{label}s</Button>
          ))}
        </div>
        <Button onClick={openNew} className="bg-red-600 hover:bg-red-700"><Plus size={16} className="mr-2" /> New {typeLabel[type]} Attendance</Button>
      </div>
      <p className="text-sm text-gray-400">Select who attended. {type === 'sunday_ride' ? 'ILT Charity / Club Rides: 0.5 RP once 5 attended rides are reached' : 'Club Meeting Attendance: 1 RP once 5 meetings are attended'} (minimum 5, up to 10 per ride year); fewer than 5 earns the penalty. Rules can be changed in the Road Points tab.</p>
      <div className="space-y-3">
        {sessions.map((x) => (
          <Card key={x.id} className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="font-bold">{x.title}</h3>
                  <p className="text-sm text-gray-400">{x.date} · {x.attendeeIds.length} attended</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => openEdit(x)}><Edit size={14} className="mr-1" /> Edit</Button>
                  <Button size="sm" variant="outline" className="border-red-700 text-red-500" onClick={() => remove(x)}><Trash2 size={14} /></Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {x.attendeeIds.slice(0, 30).map((id) => <Badge key={id} variant="outline" className="border-zinc-600">{nameOf(id)}</Badge>)}
              </div>
            </CardContent>
          </Card>
        ))}
        {sessions.length === 0 && <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-10 text-center text-gray-400">No {typeLabel[type].toLowerCase()} attendance recorded yet</CardContent></Card>}
      </div>

      <Dialog open={show} onOpenChange={setShow}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editing ? 'Edit' : 'New'} {typeLabel[type]} Attendance</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Title</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
              <div><Label>Date</Label><Input type="date" max={clubToday()} disabled={!!editing} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            </div>
            <div><Label>Notes (optional)</Label><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            <div><Label>Who attended?</Label><MemberPicker members={members} selected={selected} setSelected={setSelected} /></div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShow(false)}>Close</Button>
            <Button onClick={save} disabled={saving} className="bg-red-600 hover:bg-red-700">{saving ? 'Saving...' : 'Save Attendance'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Wrapper: ride attendance (existing) + Sunday rides / club meetings
function AttendanceTab({ token }) {
  const [view, setView] = useState('rides')
  return (
    <div className="space-y-6">
      <div className="flex gap-2 flex-wrap">
        <Button variant={view === 'rides' ? 'default' : 'outline'} className={view === 'rides' ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setView('rides')}>Rides</Button>
        <Button variant={view === 'sessions' ? 'default' : 'outline'} className={view === 'sessions' ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setView('sessions')}>Sunday Rides &amp; Club Meetings</Button>
      </div>
      {view === 'rides' ? <RideAttendanceTab token={token} /> : <SessionsAttendance token={token} />}
    </div>
  )
}

// Road Points: rules, awards log and year-end penalties
function RoadPointsTab({ token }) {
  const [view, setView] = useState('rules')
  const [cats, setCats] = useState([])
  const [awards, setAwards] = useState([])
  const [year, setYear] = useState(String(clubYear()))
  const [report, setReport] = useState(null)
  const [picked, setPicked] = useState({})
  const [busy, setBusy] = useState(false)
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

  const loadCats = async () => { const r = await fetch('/api/admin/rp/categories', { headers: H }); if (r.ok) setCats(await r.json()) }
  const loadAwards = async () => { const r = await fetch(`/api/admin/rp/awards?year=${year}`, { headers: H }); if (r.ok) setAwards(await r.json()) }
  useEffect(() => { loadCats() }, [])
  useEffect(() => { if (view === 'awards') loadAwards() }, [view, year])

  const saveCat = async (c) => {
    const r = await fetch(`/api/admin/rp/categories/${c.id}`, { method: 'PUT', headers: H, body: JSON.stringify(c) })
    if (r.ok) toast.success(`${c.name} saved`); else toast.error('Could not save')
    loadCats()
  }
  const setField = (id, k, v) => setCats((cs) => cs.map((c) => (c.id === id ? { ...c, [k]: v } : c)))

  const undo = async (a) => {
    if (!window.confirm(`Remove ${a.memberName}'s ${a.categoryName} entry and reverse ${a.pointsApplied} pts?`)) return
    const r = await fetch(`/api/admin/rp/awards/${a.id}`, { method: 'DELETE', headers: H })
    if (r.ok) { toast.success('Removed and reversed'); loadAwards() } else toast.error('Could not remove')
  }

  const runReport = async () => {
    setBusy(true)
    const r = await fetch(`/api/admin/rp/penalty-report?year=${year}`, { headers: H })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return toast.error(d.error || 'Could not build report')
    setReport(d)
    const sel = {}
    d.rows.forEach((row) => row.items.forEach((i) => { sel[`${row.memberId}|${i.categoryKey}`] = true }))
    setPicked(sel)
  }
  const applyPenalties = async () => {
    const items = Object.entries(picked).filter(([, v]) => v).map(([k]) => { const [memberId, categoryKey] = k.split('|'); return { memberId, categoryKey } })
    if (!items.length) return toast.error('Nothing selected')
    if (!window.confirm(`Apply ${items.length} penalty entr${items.length === 1 ? 'y' : 'ies'} for ${year}? Rank points will be reduced.`)) return
    setBusy(true)
    const r = await fetch('/api/admin/rp/penalty-apply', { method: 'POST', headers: H, body: JSON.stringify({ year, items }) })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return toast.error(d.error || 'Failed')
    toast.success(d.message); setReport(null)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Road Points</h1>
        <p className="text-gray-400">Rules from the club's Road Points table, every award given, and the year-end penalty report.</p>
      </div>
      <div className="flex gap-2 flex-wrap">
        {[['rules', 'Rules'], ['awards', 'Awards Log'], ['penalties', 'Year-end Penalties']].map(([v, l]) => (
          <Button key={v} variant={view === v ? 'default' : 'outline'} className={view === v ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setView(v)}>{l}</Button>
        ))}
      </div>

      {view === 'rules' && (
        <div className="space-y-3">
          <p className="text-sm text-gray-400">Give points from <strong>Events</strong> (Award Points button) or <strong>Attendance</strong> (Sunday Rides &amp; Club Meetings). &quot;Max per year&quot; = how many count each year (0 = no limit). &quot;Required&quot; = minimum attended per year before points are awarded and to avoid the penalty.</p>
          {cats.map((c) => (
            <Card key={c.id} className="bg-zinc-900/50 border-zinc-800">
              <CardContent className="p-4 grid sm:grid-cols-6 gap-3 items-end">
                <div className="sm:col-span-2"><Label className="text-xs">Event type</Label><Input value={c.name} onChange={(e) => setField(c.id, 'name', e.target.value)} className="bg-zinc-800 border-zinc-700" /></div>
                <div><Label className="text-xs">{c.perUnit ? 'Points per 5000 km' : 'Points'}</Label><Input type="number" step="0.01" value={c.points} onChange={(e) => setField(c.id, 'points', e.target.value)} className="bg-zinc-800 border-zinc-700" /></div>
                <div><Label className="text-xs">Penalty</Label><Input type="number" step="0.01" value={c.penalty} onChange={(e) => setField(c.id, 'penalty', e.target.value)} className="bg-zinc-800 border-zinc-700" /></div>
                <div><Label className="text-xs">Max / year</Label><Input type="number" value={c.maxPerYear} onChange={(e) => setField(c.id, 'maxPerYear', e.target.value)} className="bg-zinc-800 border-zinc-700" /></div>
                <div className="flex gap-2 items-end">
                  <div className="flex-1"><Label className="text-xs">Required</Label><Input type="number" value={c.minRequired} onChange={(e) => setField(c.id, 'minRequired', e.target.value)} className="bg-zinc-800 border-zinc-700" /></div>
                  <Button size="sm" className="bg-red-600 hover:bg-red-700" onClick={() => saveCat(c)}>Save</Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {view === 'awards' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2"><Label>Year</Label><Input value={year} onChange={(e) => setYear(e.target.value)} className="bg-zinc-800 border-zinc-700 w-28" /></div>
          {awards.map((a) => (
            <Card key={a.id} className="bg-zinc-900/50 border-zinc-800">
              <CardContent className="p-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-medium">{a.memberName} <Badge className={a.kind === 'penalty' ? 'bg-red-600' : 'bg-green-600'}>{a.kind === 'penalty' ? 'penalty' : a.source}</Badge></p>
                  <p className="text-xs text-gray-400">{a.categoryName}{a.eventTitle ? ` · ${a.eventTitle}` : ''} · {a.date}{a.capped ? ' · yearly limit reached' : ''}{a.pendingMinimum ? ' · pending minimum attendance' : ''}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`font-bold ${a.pointsApplied < 0 ? 'text-red-500' : 'text-green-500'}`}>{a.pointsApplied > 0 ? '+' : ''}{a.pointsApplied} pts</span>
                  <Button size="sm" variant="outline" className="border-red-700 text-red-500" onClick={() => undo(a)}><Trash2 size={14} /></Button>
                </div>
              </CardContent>
            </Card>
          ))}
          {awards.length === 0 && <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-10 text-center text-gray-400">No awards for {year}</CardContent></Card>}
        </div>
      )}

      {view === 'penalties' && (
        <div className="space-y-4">
          <p className="text-sm text-gray-400">Lists permanent members who attended fewer than the required events of a type in the year (only event types that took place that year). Untick anyone with an exception (marriage, exams, hospitalization...) before applying.</p>
          <div className="flex items-end gap-2 flex-wrap">
            <div><Label>Year</Label><Input value={year} onChange={(e) => setYear(e.target.value)} className="bg-zinc-800 border-zinc-700 w-28" /></div>
            <Button onClick={runReport} disabled={busy} className="bg-red-600 hover:bg-red-700">{busy ? 'Working...' : 'Build Report'}</Button>
          </div>
          {report && (
            <>
              {report.skippedCategories.length > 0 && <p className="text-xs text-gray-400">Skipped (no attendance recorded in {report.year}): {report.skippedCategories.join(', ')}</p>}
              {report.rows.map((row) => (
                <Card key={row.memberId} className="bg-zinc-900/50 border-zinc-800">
                  <CardContent className="p-3 space-y-2">
                    <div className="flex justify-between"><p className="font-medium">{row.name}{row.roadName ? ` "${row.roadName}"` : ''}</p><span className="text-red-500 font-bold">{row.total} pts</span></div>
                    {row.items.map((i) => (
                      <label key={i.categoryKey} className="flex items-center gap-3 text-sm cursor-pointer">
                        <input type="checkbox" checked={!!picked[`${row.memberId}|${i.categoryKey}`]} onChange={(e) => setPicked({ ...picked, [`${row.memberId}|${i.categoryKey}`]: e.target.checked })} />
                        <span className="flex-1">{i.name} - attended {i.attended} of {i.required} required</span>
                        <span className="text-red-400">{i.penalty}</span>
                      </label>
                    ))}
                  </CardContent>
                </Card>
              ))}
              {report.rows.length === 0 ? <p className="text-center text-gray-400 py-6">Nobody needs a penalty for {report.year}.</p> : (
                <Button onClick={applyPenalties} disabled={busy} className="bg-green-600 hover:bg-green-700">Apply Selected Penalties</Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

// Kilometers Tab (manual km entries + leaderboard)
function KmTab({ token }) {
  const [view, setView] = useState('entries')
  const [status, setStatus] = useState('pending')
  const [entries, setEntries] = useState([])
  const [pendingCount, setPendingCount] = useState(0)
  const [members, setMembers] = useState([])
  const [period, setPeriod] = useState('all')
  const [board, setBoard] = useState([])
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const emptyForm = { memberId: '', km: '', date: clubToday(), note: '' }
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

  const fetchEntries = async () => {
    const res = await fetch(`/api/admin/km?status=${status === 'all' ? '' : status}`, { headers })
    if (res.ok) {
      const data = await res.json()
      setEntries(data.entries || [])
      setPendingCount(data.pendingCount || 0)
    }
  }
  const fetchBoard = async () => {
    const res = await fetch(`/api/leaderboard/km?period=${period}`, { headers })
    if (res.ok) setBoard((await res.json()).leaderboard || [])
  }
  const fetchMembers = async () => {
    const res = await fetch('/api/admin/km/members', { headers })
    if (res.ok) setMembers(await res.json())
  }

  useEffect(() => { fetchMembers() }, [])
  useEffect(() => { fetchEntries() }, [status])
  useEffect(() => { fetchBoard() }, [period])

  const openAdd = () => { setEditing(null); setForm(emptyForm); setShowForm(true) }
  const openEdit = (e) => {
    setEditing(e)
    setForm({ memberId: e.memberId, km: String(e.km), date: e.date, note: e.note || '' })
    setShowForm(true)
  }

  const save = async () => {
    if (!form.memberId || !form.km || !form.date) return toast.error('Member, kilometers and date are required')
    setSaving(true)
    try {
      const res = await fetch(editing ? `/api/admin/km/${editing.id}` : '/api/admin/km', {
        method: editing ? 'PUT' : 'POST', headers, body: JSON.stringify(form)
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save')
      toast.success(editing ? 'Entry updated' : 'Kilometers added')
      setShowForm(false)
      fetchEntries(); fetchBoard()
    } catch (e) { toast.error(e.message) } finally { setSaving(false) }
  }

  const setEntryStatus = async (id, newStatus) => {
    const res = await fetch(`/api/admin/km/${id}`, { method: 'PUT', headers, body: JSON.stringify({ status: newStatus }) })
    if (!res.ok) return toast.error('Could not update entry')
    toast.success(`Entry ${newStatus}`)
    fetchEntries(); fetchBoard()
  }

  const remove = async (id) => {
    if (!window.confirm('Delete this kilometer entry?')) return
    const res = await fetch(`/api/admin/km/${id}`, { method: 'DELETE', headers })
    if (!res.ok) return toast.error('Could not delete entry')
    toast.success('Entry deleted')
    fetchEntries(); fetchBoard()
  }

  const statusColor = { pending: 'bg-yellow-600', approved: 'bg-green-600', rejected: 'bg-red-600' }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Kilometers</h1>
          <p className="text-gray-400">Approve member submissions, add or edit kilometers, see the leaderboard</p>
        </div>
        <Button onClick={openAdd} className="bg-red-600 hover:bg-red-700 w-full sm:w-auto">
          <Plus size={16} className="mr-2" /> Add Kilometers
        </Button>
      </div>

      <div className="flex gap-2">
        <Button variant={view === 'entries' ? 'default' : 'outline'} className={view === 'entries' ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setView('entries')}>
          Entries {pendingCount > 0 && <Badge className="ml-2 bg-yellow-600">{pendingCount}</Badge>}
        </Button>
        <Button variant={view === 'leaderboard' ? 'default' : 'outline'} className={view === 'leaderboard' ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => { setView('leaderboard'); fetchBoard() }}>
          <Trophy size={16} className="mr-2" /> Leaderboard
        </Button>
      </div>

      {view === 'entries' && (
        <>
          <div className="flex gap-2 flex-wrap">
            {['pending', 'approved', 'rejected', 'all'].map((st) => (
              <Button key={st} size="sm" variant={status === st ? 'default' : 'outline'} className={status === st ? 'bg-zinc-700' : 'border-zinc-700'} onClick={() => setStatus(st)}>
                {st.charAt(0).toUpperCase() + st.slice(1)}
              </Button>
            ))}
          </div>
          <div className="space-y-3">
            {entries.map((e) => (
              <Card key={e.id} className="bg-zinc-900/50 border-zinc-800">
                <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold">{e.memberName}</h3>
                      {e.roadName && <span className="text-xs text-red-400">&quot;{e.roadName}&quot;</span>}
                      <Badge className={statusColor[e.status]}>{e.status}</Badge>
                      <Badge variant="outline" className="border-zinc-600 text-gray-400">{e.source === 'admin' ? 'Added by admin' : e.source === 'weekend_ride' ? 'Weekend ride attendance' : 'Member submitted'}</Badge>
                    </div>
                    <p className="text-sm text-gray-400 mt-1">
                      <span className="text-white font-semibold text-lg">{e.km} km</span> · {e.date}
                    </p>
                    {e.note && <p className="text-sm text-gray-400 mt-1 break-words">{e.note}</p>}
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {e.status !== 'approved' && (
                      <Button size="sm" className="bg-green-600 hover:bg-green-700" onClick={() => setEntryStatus(e.id, 'approved')}>
                        <CheckCircle size={14} className="mr-1" /> Approve
                      </Button>
                    )}
                    {e.status !== 'rejected' && (
                      <Button size="sm" variant="destructive" onClick={() => setEntryStatus(e.id, 'rejected')}>
                        <XCircle size={14} className="mr-1" /> Reject
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => openEdit(e)}>
                      <Edit size={14} className="mr-1" /> Edit
                    </Button>
                    <Button size="sm" variant="outline" className="border-red-700 text-red-500" onClick={() => remove(e.id)}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
            {entries.length === 0 && (
              <Card className="bg-zinc-900/50 border-zinc-800">
                <CardContent className="p-10 text-center text-gray-400">No {status === 'all' ? '' : status} entries</CardContent>
              </Card>
            )}
          </div>
        </>
      )}

      {view === 'leaderboard' && (
        <>
          <div className="flex gap-2 flex-wrap">
            {[['month', 'This Month'], ['year', 'This Year'], ['all', 'All Time']].map(([v, label]) => (
              <Button key={v} size="sm" variant={period === v ? 'default' : 'outline'} className={period === v ? 'bg-zinc-700' : 'border-zinc-700'} onClick={() => setPeriod(v)}>
                {label}
              </Button>
            ))}
          </div>
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-0 divide-y divide-zinc-800">
              {board.map((r) => (
                <div key={r.memberId} className="flex items-center gap-3 p-4">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center font-bold shrink-0 ${r.rank === 1 ? 'bg-yellow-500 text-black' : r.rank === 2 ? 'bg-gray-300 text-black' : r.rank === 3 ? 'bg-orange-600' : 'bg-zinc-800'}`}>
                    {r.rank}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{r.name}</p>
                    <p className="text-xs text-gray-400 truncate">{r.roadName ? `"${r.roadName}" · ` : ''}{r.chapter} · {r.entries} entries</p>
                  </div>
                  <p className="text-xl font-bold text-green-500 whitespace-nowrap">{r.totalKm} km</p>
                </div>
              ))}
              {board.length === 0 && <div className="p-10 text-center text-gray-400">No approved kilometers for this period yet</div>}
            </CardContent>
          </Card>
          <p className="text-xs text-gray-400">Only approved manual entries are counted.</p>
        </>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Kilometers' : 'Add Kilometers'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Member</Label>
              <Select value={form.memberId} onValueChange={(v) => setForm({ ...form, memberId: v })}>
                <SelectTrigger className="bg-zinc-800 border-zinc-700 mt-1"><SelectValue placeholder="Select member" /></SelectTrigger>
                <SelectContent className="bg-zinc-800 border-zinc-700 max-h-64">
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>{m.name}{m.roadName ? ` (${m.roadName})` : ''}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Kilometers</Label>
                <Input type="number" min="0" step="0.1" inputMode="decimal" value={form.km} onChange={(e) => setForm({ ...form, km: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" />
              </div>
              <div>
                <Label>Date</Label>
                <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" />
              </div>
            </div>
            <div>
              <Label>Note (optional)</Label>
              <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. Agartala to Unakoti ride" className="bg-zinc-800 border-zinc-700 mt-1" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving} className="bg-red-600 hover:bg-red-700">{saving ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Documents Vault Tab (permanent storage of every applicant's Driving License + ID card)
function DocumentsTab({ token, user }) {
  const [docs, setDocs] = useState([])
  const [type, setType] = useState('driving_license')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState({ applicantName: '', docType: 'driving_license', email: '', phone: '', fileBase64: '', fileName: '' })
  const [saving, setSaving] = useState(false)
  const auth = { Authorization: `Bearer ${token}` }
  const typeLabel = { driving_license: 'Driving License', id_card: 'ID Card' }

  const fetchDocs = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (type !== 'all') params.set('type', type)
      if (q.trim()) params.set('q', q.trim())
      const res = await fetch(`/api/admin/documents?${params}`, { headers: auth })
      if (res.ok) setDocs(await res.json())
    } finally { setLoading(false) }
  }

  useEffect(() => {
    const t = setTimeout(fetchDocs, 250)
    return () => clearTimeout(t)
  }, [type, q])

  const fetchBlobUrl = async (id, download) => {
    const res = await fetch(`/api/admin/documents/${id}/file${download ? '?download=1' : ''}`, { headers: auth })
    if (!res.ok) throw new Error('File not available on server')
    return URL.createObjectURL(await res.blob())
  }

  const viewDoc = async (d) => {
    const w = window.open('', '_blank')
    try {
      const url = await fetchBlobUrl(d.id, false)
      if (w) w.location.href = url
      else window.location.href = url
    } catch (e) { if (w) w.close(); toast.error(e.message) }
  }

  const downloadDoc = async (d) => {
    try {
      const url = await fetchBlobUrl(d.id, true)
      const a = document.createElement('a')
      a.href = url
      a.download = `${d.applicantName}-${typeLabel[d.docType]}-${d.fileName}`.replace(/[^\w.\- ]/g, '_')
      document.body.appendChild(a); a.click(); a.remove()
    } catch (e) { toast.error(e.message) }
  }

  const deleteDoc = async (d) => {
    if (!window.confirm(`Permanently delete ${d.applicantName}'s ${typeLabel[d.docType]}? This cannot be undone.`)) return
    const res = await fetch(`/api/admin/documents/${d.id}`, { method: 'DELETE', headers: auth })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(data.error || 'Could not delete')
    toast.success('Document deleted')
    fetchDocs()
  }

  const pickFile = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 8 * 1024 * 1024) return toast.error('File must be under 8 MB')
    const reader = new FileReader()
    reader.onload = () => setAddForm((f) => ({ ...f, fileBase64: String(reader.result).split(',')[1], fileName: file.name }))
    reader.readAsDataURL(file)
  }

  const addDoc = async () => {
    if (!addForm.applicantName.trim() || !addForm.fileBase64) return toast.error('Name and file are required')
    setSaving(true)
    try {
      const res = await fetch('/api/admin/documents', {
        method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(addForm)
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Upload failed')
      toast.success('Document stored')
      setShowAdd(false)
      setAddForm({ applicantName: '', docType: 'driving_license', email: '', phone: '', fileBase64: '', fileName: '' })
      fetchDocs()
    } catch (e) { toast.error(e.message) } finally { setSaving(false) }
  }

  const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Documents Vault</h1>
          <p className="text-gray-400">Every Driving License and ID card submitted by applicants is kept here permanently, even if the application is deleted.</p>
        </div>
        <Button onClick={() => setShowAdd(true)} className="bg-red-600 hover:bg-red-700 w-full sm:w-auto">
          <Upload size={16} className="mr-2" /> Add Document
        </Button>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex gap-2 flex-wrap">
          {[['driving_license', 'Driving Licenses'], ['id_card', 'ID Cards'], ['all', 'All']].map(([v, label]) => (
            <Button key={v} size="sm" variant={type === v ? 'default' : 'outline'} className={type === v ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setType(v)}>
              {label}
            </Button>
          ))}
        </div>
        <div className="relative flex-1 md:max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or phone" className="pl-9 bg-zinc-900 border-zinc-700" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {docs.map((d) => (
          <Card key={d.id} className="bg-zinc-900/50 border-zinc-800 min-w-0">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-bold truncate">{d.applicantName}</h3>
                  <p className="text-xs text-gray-400 truncate">{d.email || '-'}{d.phone ? ` · ${d.phone}` : ''}</p>
                </div>
                <Badge className={`shrink-0 ${d.docType === 'driving_license' ? 'bg-blue-600' : 'bg-purple-600'}`}>{typeLabel[d.docType]}</Badge>
              </div>
              <p className="text-xs text-gray-400 break-all">
                {d.fileName} · {fmtSize(d.size)} · {new Date(d.createdAt).toLocaleDateString()}
              </p>
              <div className="flex gap-2 flex-wrap">
                <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => viewDoc(d)}><Eye size={14} className="mr-1" /> View</Button>
                <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => downloadDoc(d)}><Download size={14} className="mr-1" /> Download</Button>
                {user?.role === 'super_admin' && (
                  <Button size="sm" variant="outline" className="border-red-700 text-red-500" onClick={() => deleteDoc(d)}><Trash2 size={14} /></Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      {!loading && docs.length === 0 && (
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-10 text-center text-gray-400">No documents found</CardContent>
        </Card>
      )}

      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-md">
          <DialogHeader><DialogTitle>Add Document to Vault</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Person&apos;s name</Label>
              <Input value={addForm.applicantName} onChange={(e) => setAddForm({ ...addForm, applicantName: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" />
            </div>
            <div>
              <Label>Document type</Label>
              <Select value={addForm.docType} onValueChange={(v) => setAddForm({ ...addForm, docType: v })}>
                <SelectTrigger className="bg-zinc-800 border-zinc-700 mt-1"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-zinc-800 border-zinc-700">
                  <SelectItem value="driving_license">Driving License</SelectItem>
                  <SelectItem value="id_card">ID Card</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Email (optional)</Label>
                <Input value={addForm.email} onChange={(e) => setAddForm({ ...addForm, email: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" />
              </div>
              <div>
                <Label>Phone (optional)</Label>
                <Input value={addForm.phone} onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" />
              </div>
            </div>
            <div>
              <Label>File (image or PDF, max 8 MB)</Label>
              <Input type="file" accept="image/*,application/pdf" onChange={pickFile} className="bg-zinc-800 border-zinc-700 mt-1" />
              {addForm.fileName && <p className="text-xs text-green-500 mt-1">{addForm.fileName} ready</p>}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={addDoc} disabled={saving} className="bg-red-600 hover:bg-red-700">{saving ? 'Saving...' : 'Store Document'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Contacts Tab
function ContactsTab({ token }) {
  const [contacts, setContacts] = useState([])

  useEffect(() => {
    fetchContacts()
  }, [])

  const fetchContacts = async () => {
    const res = await fetch('/api/admin/contacts', { headers: { Authorization: `Bearer ${token}` } })
    setContacts(await res.json())
  }

  const markRead = async (id) => {
    await fetch(`/api/admin/contacts/${id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` }
    })
    fetchContacts()
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Messages</h1>
        <p className="text-gray-400">Contact form submissions</p>
      </div>

      <div className="space-y-4">
        {contacts.map((contact) => (
          <Card key={contact.id} className={`bg-zinc-900/50 border-zinc-800 ${!contact.read ? 'border-l-4 border-l-red-500' : ''}`}>
            <CardContent className="p-6">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="font-bold text-lg">{contact.subject}</h3>
                  <p className="text-sm text-gray-400">{contact.name} • {contact.email}</p>
                </div>
                {!contact.read && (
                  <Button size="sm" variant="outline" onClick={() => markRead(contact.id)}>
                    Mark Read
                  </Button>
                )}
              </div>
              <p className="mt-4 text-gray-300">{contact.message}</p>
              <p className="text-xs text-gray-400 mt-2">
                {new Date(contact.createdAt).toLocaleString()}
              </p>
            </CardContent>
          </Card>
        ))}
        {contacts.length === 0 && (
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-12 text-center text-gray-400">
              No messages yet
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}

// Gallery Tab
function GalleryTab({ token }) {
  const [gallery, setGallery] = useState([])
  const [loading, setLoading] = useState(true)
  const [showDialog, setShowDialog] = useState(false)
  const [editingItem, setEditingItem] = useState(null)
  const [formData, setFormData] = useState({
    title: '', description: '', imageUrl: '', category: 'general', isPublic: true
  })

  const categories = ['general', 'rides', 'events', 'members', 'bikes', 'achievements']

  useEffect(() => {
    fetchGallery()
  }, [])

  const fetchGallery = async () => {
    try {
      const res = await fetch('/api/admin/gallery', { headers: { Authorization: `Bearer ${token}` } })
      if (res.ok) {
        setGallery(await res.json())
      }
    } catch (error) {
      console.error(error)
    }
    setLoading(false)
  }

  const handleSave = async () => {
    if (!formData.imageUrl) {
      toast.error('Image URL is required')
      return
    }

    try {
      const url = editingItem ? `/api/admin/gallery/${editingItem.id}` : '/api/admin/gallery'
      const method = editingItem ? 'PUT' : 'POST'
      
      const res = await fetch(url, {
        method,
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(formData)
      })
      if (res.ok) {
        toast.success(editingItem ? 'Image updated' : 'Image added to gallery')
        setShowDialog(false)
        setEditingItem(null)
        setFormData({ title: '', description: '', imageUrl: '', category: 'general', isPublic: true })
        fetchGallery()
      }
    } catch (error) {
      toast.error('Failed to save')
    }
  }

  const handleDelete = async (id) => {
    if (!confirm('Delete this image?')) return
    try {
      await fetch(`/api/admin/gallery/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      })
      toast.success('Image deleted')
      fetchGallery()
    } catch (error) {
      toast.error('Failed to delete')
    }
  }

  const openEdit = (item) => {
    setEditingItem(item)
    setFormData({
      title: item.title || '',
      description: item.description || '',
      imageUrl: item.imageUrl || '',
      category: item.category || 'general',
      isPublic: item.isPublic ?? true
    })
    setShowDialog(true)
  }

  const openAdd = () => {
    setEditingItem(null)
    setFormData({ title: '', description: '', imageUrl: '', category: 'general', isPublic: true })
    setShowDialog(true)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Gallery</h1>
          <p className="text-gray-400">Manage gallery images</p>
        </div>
        <Button onClick={openAdd} className="bg-red-600 hover:bg-red-700">
          <Plus size={16} className="mr-2" /> Add Image
        </Button>
      </div>

      {loading ? (
        <div className="text-center py-12">Loading...</div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {gallery.map((item) => (
            <Card key={item.id} className="bg-zinc-900/50 border-zinc-800 overflow-hidden group">
              <div className="aspect-square bg-zinc-800 relative">
                <img src={item.imageUrl} alt={item.title} className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => openEdit(item)}>
                    <Edit size={14} />
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => handleDelete(item.id)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
              <CardContent className="p-3">
                <p className="font-medium truncate">{item.title || 'Untitled'}</p>
                <div className="flex items-center justify-between mt-1">
                  <Badge variant="outline" className="text-xs">{item.category}</Badge>
                  {!item.isPublic && <Badge className="bg-yellow-600 text-xs">Hidden</Badge>}
                </div>
              </CardContent>
            </Card>
          ))}
          {gallery.length === 0 && (
            <div className="col-span-full text-center py-12 text-gray-400">
              No images in gallery. Add your first image!
            </div>
          )}
        </div>
      )}

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-800">
          <DialogHeader>
            <DialogTitle>{editingItem ? 'Edit Image' : 'Add Image to Gallery'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label>Image URL *</Label>
              <Input
                value={formData.imageUrl}
                onChange={(e) => setFormData({...formData, imageUrl: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="https://..."
              />
              {formData.imageUrl && (
                <div className="mt-2 h-40 bg-zinc-800 rounded overflow-hidden">
                  <img src={formData.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                </div>
              )}
            </div>
            <div>
              <Label>Title</Label>
              <Input
                value={formData.title}
                onChange={(e) => setFormData({...formData, title: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="Image title"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData({...formData, description: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="Image description"
              />
            </div>
            <div>
              <Label>Category</Label>
              <Select value={formData.category} onValueChange={(v) => setFormData({...formData, category: v})}>
                <SelectTrigger className="bg-zinc-800 border-zinc-700">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-zinc-800 border-zinc-700">
                  {categories.map(c => (
                    <SelectItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={formData.isPublic}
                onCheckedChange={(v) => setFormData({...formData, isPublic: v})}
              />
              <Label>Public (show on website)</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">
              {editingItem ? 'Update' : 'Add'} Image
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// SEO Tab
function SEOTab({ token }) {
  const [seo, setSeo] = useState({
    title: '', description: '', keywords: '', ogImage: '', 
    robotsTxt: '', analyticsId: '', facebookPixel: '',
    googleVerification: '', bingVerification: '', yandexVerification: '', pinterestVerification: '',
    headScripts: '', bodyScripts: ''
  })
  const [loading, setLoading] = useState(true)
  const [activeSection, setActiveSection] = useState('meta')

  useEffect(() => {
    fetchSEO()
  }, [])

  const fetchSEO = async () => {
    const res = await fetch('/api/admin/seo', { headers: { Authorization: `Bearer ${token}` } })
    const data = await res.json()
    setSeo(data)
    setLoading(false)
  }

  const handleSave = async () => {
    const res = await fetch('/api/admin/seo', {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(seo)
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(data.error || 'Could not save SEO settings')
    toast.success('SEO settings saved - live on the website now')
  }

  if (loading) return <div>Loading...</div>

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : ''

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>SEO Settings</h1>
          <p className="text-gray-400">Manage website SEO, webmaster tools, and analytics</p>
        </div>
        <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">
          Save All Settings
        </Button>
      </div>

      {/* Quick Links */}
      <div className="flex flex-wrap gap-2">
        <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer">
          <Badge variant="outline" className="cursor-pointer hover:bg-zinc-800">View Sitemap.xml</Badge>
        </a>
        <a href="/robots.txt" target="_blank" rel="noopener noreferrer">
          <Badge variant="outline" className="cursor-pointer hover:bg-zinc-800">View Robots.txt</Badge>
        </a>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-800 pb-2">
        {[
          { id: 'meta', label: 'Meta Tags' },
          { id: 'webmaster', label: 'Webmaster Verification' },
          { id: 'analytics', label: 'Analytics & Tracking' },
          { id: 'robots', label: 'Robots & Sitemap' },
          { id: 'scripts', label: 'Custom Scripts' }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveSection(tab.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeSection === tab.id ? 'bg-red-600 text-white' : 'text-gray-400 hover:bg-zinc-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Meta Tags Section */}
      {activeSection === 'meta' && (
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle>Meta Tags</CardTitle>
            <CardDescription>Configure page title, description, and Open Graph tags</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>Site Title</Label>
              <Input
                value={seo.title || ''}
                onChange={(e) => setSeo({...seo, title: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="ILTMC - Intrepidus Leones Tripura Motorcycle Club"
              />
            </div>
            <div>
              <Label>Meta Description</Label>
              <Textarea
                value={seo.description || ''}
                onChange={(e) => setSeo({...seo, description: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="Elite motorcycle club based in Tripura, India. Est. 2013."
                rows={3}
              />
              <p className="text-xs text-gray-400 mt-1">{(seo.description || '').length}/160 characters recommended</p>
            </div>
            <div>
              <Label>Keywords</Label>
              <Input
                value={seo.keywords || ''}
                onChange={(e) => setSeo({...seo, keywords: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="motorcycle club, Tripura, ILTMC, bikers, riding club"
              />
            </div>
            <div>
              <Label>OG Image URL</Label>
              <Input
                value={seo.ogImage || ''}
                onChange={(e) => setSeo({...seo, ogImage: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="https://..."
              />
              <p className="text-xs text-gray-400 mt-1">Recommended: 1200x630 pixels</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Webmaster Verification Section */}
      {activeSection === 'webmaster' && (
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle>Webmaster Verification</CardTitle>
            <CardDescription>Add verification codes for search engines and social platforms</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-4 bg-zinc-800/50 rounded-lg">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-blue-600 rounded flex items-center justify-center text-white font-bold">G</div>
                <div>
                  <p className="font-medium">Google Search Console</p>
                  <p className="text-xs text-gray-400">Verify at: search.google.com/search-console</p>
                </div>
              </div>
              <Label>Google Verification Code</Label>
              <Input
                value={seo.googleVerification || ''}
                onChange={(e) => setSeo({...seo, googleVerification: e.target.value})}
                className="bg-zinc-700 border-zinc-600"
                placeholder="Enter the content value from meta tag (e.g., abc123xyz)"
              />
            </div>

            <div className="p-4 bg-zinc-800/50 rounded-lg">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-cyan-600 rounded flex items-center justify-center text-white font-bold">B</div>
                <div>
                  <p className="font-medium">Bing Webmaster Tools</p>
                  <p className="text-xs text-gray-400">Verify at: bing.com/webmasters</p>
                </div>
              </div>
              <Label>Bing Verification Code</Label>
              <Input
                value={seo.bingVerification || ''}
                onChange={(e) => setSeo({...seo, bingVerification: e.target.value})}
                className="bg-zinc-700 border-zinc-600"
                placeholder="Enter the content value from meta tag"
              />
            </div>

            <div className="p-4 bg-zinc-800/50 rounded-lg">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-red-600 rounded flex items-center justify-center text-white font-bold">Y</div>
                <div>
                  <p className="font-medium">Yandex Webmaster</p>
                  <p className="text-xs text-gray-400">Verify at: webmaster.yandex.com</p>
                </div>
              </div>
              <Label>Yandex Verification Code</Label>
              <Input
                value={seo.yandexVerification || ''}
                onChange={(e) => setSeo({...seo, yandexVerification: e.target.value})}
                className="bg-zinc-700 border-zinc-600"
                placeholder="Enter the content value from meta tag"
              />
            </div>

            <div className="p-4 bg-zinc-800/50 rounded-lg">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-red-500 rounded flex items-center justify-center text-white font-bold">P</div>
                <div>
                  <p className="font-medium">Pinterest</p>
                  <p className="text-xs text-gray-400">Verify at: pinterest.com/settings</p>
                </div>
              </div>
              <Label>Pinterest Verification Code</Label>
              <Input
                value={seo.pinterestVerification || ''}
                onChange={(e) => setSeo({...seo, pinterestVerification: e.target.value})}
                className="bg-zinc-700 border-zinc-600"
                placeholder="Enter the content value from meta tag"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Analytics Section */}
      {activeSection === 'analytics' && (
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle>Analytics & Tracking</CardTitle>
            <CardDescription>Configure analytics and tracking pixels</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-4 bg-zinc-800/50 rounded-lg">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-orange-500 rounded flex items-center justify-center text-white">
                  <BarChart3 size={18} />
                </div>
                <div>
                  <p className="font-medium">Google Analytics 4</p>
                  <p className="text-xs text-gray-400">Track website traffic and user behavior</p>
                </div>
              </div>
              <Label>Measurement ID</Label>
              <Input
                value={seo.analyticsId || ''}
                onChange={(e) => setSeo({...seo, analyticsId: e.target.value})}
                className="bg-zinc-700 border-zinc-600"
                placeholder="G-XXXXXXXXXX"
              />
            </div>

            <div className="p-4 bg-zinc-800/50 rounded-lg">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-blue-600 rounded flex items-center justify-center text-white font-bold">f</div>
                <div>
                  <p className="font-medium">Facebook Pixel / Meta Pixel</p>
                  <p className="text-xs text-gray-400">Track conversions from Facebook ads</p>
                </div>
              </div>
              <Label>Pixel ID</Label>
              <Input
                value={seo.facebookPixel || ''}
                onChange={(e) => setSeo({...seo, facebookPixel: e.target.value})}
                className="bg-zinc-700 border-zinc-600"
                placeholder="Enter your Facebook Pixel ID"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Robots & Sitemap Section */}
      {activeSection === 'robots' && (
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle>Robots.txt & Sitemap</CardTitle>
            <CardDescription>Configure search engine crawling rules</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid md:grid-cols-2 gap-4 mb-4">
              <div className="p-4 bg-green-900/20 border border-green-700/50 rounded-lg">
                <p className="text-green-400 font-medium">Sitemap URL</p>
                <p className="text-sm text-gray-400 break-all">{baseUrl}/sitemap.xml</p>
              </div>
              <div className="p-4 bg-blue-900/20 border border-blue-700/50 rounded-lg">
                <p className="text-blue-400 font-medium">Robots.txt URL</p>
                <p className="text-sm text-gray-400 break-all">{baseUrl}/robots.txt</p>
              </div>
            </div>
            <div>
              <Label>Robots.txt Content</Label>
              <Textarea
                value={seo.robotsTxt || ''}
                onChange={(e) => setSeo({...seo, robotsTxt: e.target.value})}
                className="bg-zinc-800 border-zinc-700 font-mono text-sm"
                rows={10}
                placeholder={`User-agent: *\nAllow: /\nDisallow: /admin\n\nSitemap: ${baseUrl}/sitemap.xml`}
              />
              <p className="text-xs text-gray-400 mt-1">The sitemap URL will be auto-appended if not included</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Custom Scripts Section */}
      {activeSection === 'scripts' && (
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle>Custom Scripts</CardTitle>
            <CardDescription>Add custom tracking scripts or code snippets</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>Head Scripts (before &lt;/head&gt;)</Label>
              <Textarea
                value={seo.headScripts || ''}
                onChange={(e) => setSeo({...seo, headScripts: e.target.value})}
                className="bg-zinc-800 border-zinc-700 font-mono text-sm"
                rows={6}
                placeholder="<!-- Paste your head scripts here -->"
              />
              <p className="text-xs text-gray-400 mt-1">Scripts placed in the &lt;head&gt; section (e.g., analytics, fonts)</p>
            </div>
            <div>
              <Label>Body Scripts (before &lt;/body&gt;)</Label>
              <Textarea
                value={seo.bodyScripts || ''}
                onChange={(e) => setSeo({...seo, bodyScripts: e.target.value})}
                className="bg-zinc-800 border-zinc-700 font-mono text-sm"
                rows={6}
                placeholder="<!-- Paste your body scripts here -->"
              />
              <p className="text-xs text-gray-400 mt-1">Scripts placed at the end of &lt;body&gt; (e.g., chat widgets, conversion scripts)</p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// Website Content Tab
function ContentTab({ token }) {
  const [content, setContent] = useState({
    branding: { logo: '', clubName: '', clubFullName: '', tagline: '', favicon: '' },
    stats: { 
      members: { value: '50', label: 'Members', icon: 'users' },
      rides: { value: '200', label: 'Rides Completed', icon: 'mapPin' },
      distance: { value: '50,000+', label: 'KM Covered', icon: 'compass' },
      years: { value: '13', label: 'Years Strong', icon: 'calendar' }
    },
    hero: { title: '', subtitle: '', tagline: '', ctaText: '', ctaLink: '', secondaryCtaText: '', secondaryCtaLink: '', backgroundImage: '' },
    about: { badge: '', title: '', subtitle: '', sectionTitle: '', description1: '', description2: '', values: ['', '', ''], image: '' },
    timeline: [],
    contact: { badge: '', title: '', address: '', email: '', phone: '', whatsapp: '' },
    social: { facebook: '', instagram: '', youtube: '' },
    footer: { description: '', copyright: '' }
  })
  const [loading, setLoading] = useState(true)
  const [activeSection, setActiveSection] = useState('branding')

  useEffect(() => {
    fetchContent()
  }, [])

  const fetchContent = async () => {
    try {
      const res = await fetch('/api/admin/content', { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json()
      setContent(data)
    } catch (error) {
      console.error(error)
    }
    setLoading(false)
  }

  const handleSave = async () => {
    try {
      await fetch('/api/admin/content', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(content)
      })
      toast.success('Content saved successfully!')
    } catch (error) {
      toast.error('Failed to save content')
    }
  }

  const updateBranding = (field, value) => setContent({ ...content, branding: { ...content.branding, [field]: value } })
  const updateStats = (statKey, field, value) => setContent({ 
    ...content, 
    stats: { 
      ...content.stats, 
      [statKey]: { ...content.stats?.[statKey], [field]: value } 
    } 
  })
  const updateHero = (field, value) => setContent({ ...content, hero: { ...content.hero, [field]: value } })
  const updateAbout = (field, value) => setContent({ ...content, about: { ...content.about, [field]: value } })
  const updateContact = (field, value) => setContent({ ...content, contact: { ...content.contact, [field]: value } })
  const updateSocial = (field, value) => setContent({ ...content, social: { ...content.social, [field]: value } })
  const updateFooter = (field, value) => setContent({ ...content, footer: { ...content.footer, [field]: value } })

  const addTimelineItem = () => {
    setContent({
      ...content,
      timeline: [...(content.timeline || []), { year: '', title: '', description: '' }]
    })
  }

  const updateTimeline = (index, field, value) => {
    const newTimeline = [...content.timeline]
    newTimeline[index] = { ...newTimeline[index], [field]: value }
    setContent({ ...content, timeline: newTimeline })
  }

  const removeTimeline = (index) => {
    setContent({ ...content, timeline: content.timeline.filter((_, i) => i !== index) })
  }

  if (loading) return <div className="text-center py-8">Loading...</div>

  const sections = [
    { id: 'branding', label: 'Branding & Logo', icon: Image },
    { id: 'stats', label: 'Stats Counter', icon: BarChart3 },
    { id: 'hero', label: 'Hero Section', icon: Home },
    { id: 'about', label: 'About Section', icon: Info },
    { id: 'timeline', label: 'Timeline', icon: Clock },
    { id: 'contact', label: 'Contact Info', icon: Phone },
    { id: 'social', label: 'Social Media', icon: Globe },
    { id: 'footer', label: 'Footer', icon: FileText }
  ]

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Website Content</h1>
          <p className="text-gray-400">Manage all website sections</p>
        </div>
        <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">
          Save All Changes
        </Button>
      </div>

      <div className="grid lg:grid-cols-4 gap-6">
        {/* Section Navigator */}
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-lg">Sections</CardTitle>
          </CardHeader>
          <CardContent className="p-2">
            {sections.map((section) => (
              <button
                key={section.id}
                onClick={() => setActiveSection(section.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                  activeSection === section.id ? 'bg-red-600 text-white' : 'text-gray-400 hover:bg-zinc-800'
                }`}
              >
                <section.icon size={18} />
                <span className="text-sm">{section.label}</span>
              </button>
            ))}
          </CardContent>
        </Card>

        {/* Section Editor */}
        <div className="lg:col-span-3 space-y-4">
          {/* Branding Section */}
          {activeSection === 'branding' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Image size={20} /> Branding & Logo</CardTitle>
                <CardDescription>Manage club logo and branding elements</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>Club Logo URL</Label>
                  <Input value={content.branding?.logo || ''} onChange={(e) => updateBranding('logo', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="https://..." />
                  {content.branding?.logo && (
                    <div className="mt-3 p-4 bg-zinc-800 rounded-lg flex items-center gap-4">
                      <img src={content.branding.logo} alt="Logo Preview" className="h-24 w-24 object-contain" />
                      <div>
                        <p className="text-sm text-gray-400">Current Logo</p>
                        <p className="text-xs text-gray-400 mt-1">Recommended: PNG with transparent background, min 200x200px</p>
                      </div>
                    </div>
                  )}
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Club Short Name</Label>
                    <Input value={content.branding?.clubName || ''} onChange={(e) => updateBranding('clubName', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="ILTMC" />
                  </div>
                  <div>
                    <Label>Tagline</Label>
                    <Input value={content.branding?.tagline || ''} onChange={(e) => updateBranding('tagline', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="Est. 2013" />
                  </div>
                </div>
                <div>
                  <Label>Club Full Name</Label>
                  <Input value={content.branding?.clubFullName || ''} onChange={(e) => updateBranding('clubFullName', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="Intrepidus Leones Tripura Motorcycle Club" />
                </div>
                <div>
                  <Label>Favicon URL (optional)</Label>
                  <Input value={content.branding?.favicon || ''} onChange={(e) => updateBranding('favicon', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="https://... (16x16 or 32x32 icon)" />
                </div>
              </CardContent>
            </Card>
          )}

          {/* Stats Counter Section */}
          {activeSection === 'stats' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><BarChart3 size={20} /> Stats Counter</CardTitle>
                <CardDescription>Edit the statistics displayed on homepage</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Members Stat */}
                <div className="p-4 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center gap-2 mb-3">
                    <Users size={18} className="text-red-500" />
                    <span className="font-medium">Members Counter</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label>Value</Label>
                      <Input value={content.stats?.members?.value || ''} onChange={(e) => updateStats('members', 'value', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="50" />
                    </div>
                    <div>
                      <Label>Label</Label>
                      <Input value={content.stats?.members?.label || ''} onChange={(e) => updateStats('members', 'label', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="Members" />
                    </div>
                  </div>
                </div>

                {/* Rides Stat */}
                <div className="p-4 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center gap-2 mb-3">
                    <MapPin size={18} className="text-red-500" />
                    <span className="font-medium">Rides Counter</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label>Value</Label>
                      <Input value={content.stats?.rides?.value || ''} onChange={(e) => updateStats('rides', 'value', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="200" />
                    </div>
                    <div>
                      <Label>Label</Label>
                      <Input value={content.stats?.rides?.label || ''} onChange={(e) => updateStats('rides', 'label', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="Rides Completed" />
                    </div>
                  </div>
                </div>

                {/* Distance Stat */}
                <div className="p-4 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center gap-2 mb-3">
                    <Bike size={18} className="text-red-500" />
                    <span className="font-medium">Distance Counter</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label>Value</Label>
                      <Input value={content.stats?.distance?.value || ''} onChange={(e) => updateStats('distance', 'value', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="50,000+" />
                    </div>
                    <div>
                      <Label>Label</Label>
                      <Input value={content.stats?.distance?.label || ''} onChange={(e) => updateStats('distance', 'label', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="KM Covered" />
                    </div>
                  </div>
                </div>

                {/* Years Stat */}
                <div className="p-4 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center gap-2 mb-3">
                    <Calendar size={18} className="text-red-500" />
                    <span className="font-medium">Years Counter</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label>Value</Label>
                      <Input value={content.stats?.years?.value || ''} onChange={(e) => updateStats('years', 'value', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="13" />
                    </div>
                    <div>
                      <Label>Label</Label>
                      <Input value={content.stats?.years?.label || ''} onChange={(e) => updateStats('years', 'label', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="Years Strong" />
                    </div>
                  </div>
                </div>

                <p className="text-xs text-gray-400">
                  Note: These values will be displayed on the homepage. You can use numbers with suffixes like &quot;50,000+&quot; or &quot;12&quot;
                </p>
              </CardContent>
            </Card>
          )}

          {/* Hero Section */}
          {activeSection === 'hero' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Home size={20} /> Hero Section</CardTitle>
                <CardDescription>Edit the main hero banner on homepage</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Main Title</Label>
                    <Input value={content.hero?.title || ''} onChange={(e) => updateHero('title', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="INTREPIDUS LEONES" />
                  </div>
                  <div>
                    <Label>Subtitle</Label>
                    <Input value={content.hero?.subtitle || ''} onChange={(e) => updateHero('subtitle', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="TRIPURA MOTORCYCLE CLUB" />
                  </div>
                </div>
                <div>
                  <Label>Tagline</Label>
                  <Input value={content.hero?.tagline || ''} onChange={(e) => updateHero('tagline', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="Brotherhood • Freedom • Respect | Est. 2013" />
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Primary Button Text</Label>
                    <Input value={content.hero?.ctaText || ''} onChange={(e) => updateHero('ctaText', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="JOIN THE PRIDE" />
                  </div>
                  <div>
                    <Label>Primary Button Link</Label>
                    <Input value={content.hero?.ctaLink || ''} onChange={(e) => updateHero('ctaLink', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="#join" />
                  </div>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Secondary Button Text</Label>
                    <Input value={content.hero?.secondaryCtaText || ''} onChange={(e) => updateHero('secondaryCtaText', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="LEARN MORE" />
                  </div>
                  <div>
                    <Label>Secondary Button Link</Label>
                    <Input value={content.hero?.secondaryCtaLink || ''} onChange={(e) => updateHero('secondaryCtaLink', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="#about" />
                  </div>
                </div>
                <div>
                  <Label>Background Image URL</Label>
                  <Input value={content.hero?.backgroundImage || ''} onChange={(e) => updateHero('backgroundImage', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="https://..." />
                  {content.hero?.backgroundImage && (
                    <img src={content.hero.backgroundImage} alt="Preview" className="mt-2 h-32 w-full object-cover rounded-lg" />
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* About Section */}
          {activeSection === 'about' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Info size={20} /> About Section</CardTitle>
                <CardDescription>Edit the about us section content</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Badge Text</Label>
                    <Input value={content.about?.badge || ''} onChange={(e) => updateAbout('badge', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="OUR STORY" />
                  </div>
                  <div>
                    <Label>Section Title</Label>
                    <Input value={content.about?.title || ''} onChange={(e) => updateAbout('title', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="ABOUT ILTMC" />
                  </div>
                </div>
                <div>
                  <Label>Section Subtitle</Label>
                  <Textarea value={content.about?.subtitle || ''} onChange={(e) => updateAbout('subtitle', e.target.value)} className="bg-zinc-800 border-zinc-700" rows={2} />
                </div>
                <div>
                  <Label>Content Title</Label>
                  <Input value={content.about?.sectionTitle || ''} onChange={(e) => updateAbout('sectionTitle', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="INTREPIDUS LEONES - The Fearless Lions" />
                </div>
                <div>
                  <Label>First Paragraph</Label>
                  <Textarea value={content.about?.description1 || ''} onChange={(e) => updateAbout('description1', e.target.value)} className="bg-zinc-800 border-zinc-700" rows={3} />
                </div>
                <div>
                  <Label>Second Paragraph</Label>
                  <Textarea value={content.about?.description2 || ''} onChange={(e) => updateAbout('description2', e.target.value)} className="bg-zinc-800 border-zinc-700" rows={3} />
                </div>
                <div>
                  <Label>Core Values (3)</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {[0, 1, 2].map((i) => (
                      <Input key={i} value={content.about?.values?.[i] || ''} onChange={(e) => {
                        const newValues = [...(content.about?.values || ['', '', ''])]
                        newValues[i] = e.target.value
                        updateAbout('values', newValues)
                      }} className="bg-zinc-800 border-zinc-700" placeholder={['Brotherhood', 'Freedom', 'Respect'][i]} />
                    ))}
                  </div>
                </div>
                <div>
                  <Label>About Image URL</Label>
                  <Input value={content.about?.image || ''} onChange={(e) => updateAbout('image', e.target.value)} className="bg-zinc-800 border-zinc-700" />
                  {content.about?.image && (
                    <img src={content.about.image} alt="Preview" className="mt-2 h-32 w-full object-cover rounded-lg" />
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Timeline Section */}
          {activeSection === 'timeline' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Clock size={20} /> Timeline</CardTitle>
                <CardDescription>Edit club history milestones</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {(content.timeline || []).map((item, index) => (
                  <div key={index} className="p-4 bg-zinc-800/50 rounded-lg space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-sm font-medium text-red-500">Milestone {index + 1}</span>
                      <Button size="sm" variant="destructive" onClick={() => removeTimeline(index)}>
                        <Trash2 size={14} />
                      </Button>
                    </div>
                    <div className="grid grid-cols-4 gap-3">
                      <div>
                        <Label>Year</Label>
                        <Input value={item.year} onChange={(e) => updateTimeline(index, 'year', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="2013" />
                      </div>
                      <div className="col-span-3">
                        <Label>Title</Label>
                        <Input value={item.title} onChange={(e) => updateTimeline(index, 'title', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="Foundation" />
                      </div>
                    </div>
                    <div>
                      <Label>Description</Label>
                      <Input value={item.description} onChange={(e) => updateTimeline(index, 'description', e.target.value)} className="bg-zinc-700 border-zinc-600" placeholder="ILTMC was founded..." />
                    </div>
                  </div>
                ))}
                <Button onClick={addTimelineItem} variant="outline" className="w-full">
                  <Plus size={16} className="mr-2" /> Add Timeline Item
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Contact Section */}
          {activeSection === 'contact' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Phone size={20} /> Contact Information</CardTitle>
                <CardDescription>Edit contact details displayed on website</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Badge Text</Label>
                    <Input value={content.contact?.badge || ''} onChange={(e) => updateContact('badge', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="GET IN TOUCH" />
                  </div>
                  <div>
                    <Label>Section Title</Label>
                    <Input value={content.contact?.title || ''} onChange={(e) => updateContact('title', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="CONTACT US" />
                  </div>
                </div>
                <div>
                  <Label>Address</Label>
                  <Input value={content.contact?.address || ''} onChange={(e) => updateContact('address', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="Agartala, Tripura, India" />
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Email</Label>
                    <Input value={content.contact?.email || ''} onChange={(e) => updateContact('email', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="contact@iltmc.com" />
                  </div>
                  <div>
                    <Label>Phone</Label>
                    <Input value={content.contact?.phone || ''} onChange={(e) => updateContact('phone', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="+91 XXXXXXXXXX" />
                  </div>
                </div>
                <div>
                  <Label>WhatsApp Number</Label>
                  <Input value={content.contact?.whatsapp || ''} onChange={(e) => updateContact('whatsapp', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="+91 XXXXXXXXXX" />
                </div>
              </CardContent>
            </Card>
          )}

          {/* Social Media */}
          {activeSection === 'social' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Globe size={20} /> Social Media Links</CardTitle>
                <CardDescription>Add your social media profile URLs</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>Facebook Page URL</Label>
                  <Input value={content.social?.facebook || ''} onChange={(e) => updateSocial('facebook', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="https://facebook.com/iltmc" />
                </div>
                <div>
                  <Label>Instagram Profile URL</Label>
                  <Input value={content.social?.instagram || ''} onChange={(e) => updateSocial('instagram', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="https://instagram.com/iltmc" />
                </div>
                <div>
                  <Label>YouTube Channel URL</Label>
                  <Input value={content.social?.youtube || ''} onChange={(e) => updateSocial('youtube', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="https://youtube.com/@iltmc" />
                </div>
              </CardContent>
            </Card>
          )}

          {/* Footer */}
          {activeSection === 'footer' && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><FileText size={20} /> Footer Content</CardTitle>
                <CardDescription>Edit footer text and copyright</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>Footer Description</Label>
                  <Textarea value={content.footer?.description || ''} onChange={(e) => updateFooter('description', e.target.value)} className="bg-zinc-800 border-zinc-700" rows={3} placeholder="Brotherhood forged on the open road since 2013..." />
                </div>
                <div>
                  <Label>Copyright Text</Label>
                  <Input value={content.footer?.copyright || ''} onChange={(e) => updateFooter('copyright', e.target.value)} className="bg-zinc-800 border-zinc-700" placeholder="© {year} ILTMC. All rights reserved." />
                  <p className="text-xs text-gray-400 mt-1">Use {'{year}'} for dynamic year</p>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

// Ranks & Positions Tab
function RanksPositionsTab({ token }) {
  const [ranks, setRanks] = useState([])
  const [positions, setPositions] = useState([])
  const [showDialog, setShowDialog] = useState(false)
  const [dialogType, setDialogType] = useState('rank')
  const [editingItem, setEditingItem] = useState(null)
  const [formData, setFormData] = useState({ name: '', level: 1, badge: '', description: '', color: '#dc2626', minPoints: 0, badgeImage: '' })

  useEffect(() => {
    fetchData()
  }, [])

  const fetchData = async () => {
    const [ranksRes, positionsRes] = await Promise.all([
      fetch('/api/ranks'),
      fetch('/api/positions')
    ])
    setRanks(await ranksRes.json())
    setPositions(await positionsRes.json())
  }

  const openAdd = (type) => {
    setDialogType(type)
    setEditingItem(null)
    setFormData({ name: '', level: 1, badge: '', description: '', color: '#dc2626', minPoints: 0, badgeImage: '' })
    setShowDialog(true)
  }

  const openEdit = (item, type) => {
    setDialogType(type)
    setEditingItem(item)
    setFormData({ name: item.name, level: item.level, badge: item.badge, description: item.description, color: item.color, minPoints: item.minPoints ?? 0, badgeImage: item.badgeImage || '' })
    setShowDialog(true)
  }

  const [badgeUploading, setBadgeUploading] = useState(false)
  const uploadBadgeImage = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 1.4 * 1024 * 1024) return toast.error('Image must be under 1.5 MB')
    setBadgeUploading(true)
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        const res = await fetch('/api/admin/badge-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ fileBase64: String(reader.result).split(',')[1] })
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'Upload failed')
        setFormData((f) => ({ ...f, badgeImage: data.url }))
        toast.success('Badge image uploaded - click Save')
      } catch (err) { toast.error(err.message) }
      setBadgeUploading(false)
    }
    reader.readAsDataURL(file)
  }

  const handleSave = async () => {
    const endpoint = dialogType === 'rank' ? 'ranks' : 'positions'
    const url = editingItem ? `/api/admin/${endpoint}/${editingItem.id}` : `/api/admin/${endpoint}`
    const method = editingItem ? 'PUT' : 'POST'

    await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(dialogType === 'rank' ? formData : (({ minPoints, ...rest }) => rest)(formData))
    })
    toast.success(editingItem ? 'Updated successfully' : 'Created successfully')
    setShowDialog(false)
    fetchData()
  }

  const handleDelete = async (id, type) => {
    if (!confirm('Are you sure?')) return
    const endpoint = type === 'rank' ? 'ranks' : 'positions'
    await fetch(`/api/admin/${endpoint}/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    })
    toast.success('Deleted successfully')
    fetchData()
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Ranks & Positions</h1>
        <p className="text-gray-400">Manage member ranks and club positions</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Ranks */}
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Ranks (Achievement Levels)</CardTitle>
              <CardDescription>Member achievement progression</CardDescription>
            </div>
            <Button size="sm" onClick={() => openAdd('rank')} className="bg-red-600 hover:bg-red-700">
              <Plus size={14} className="mr-1" /> Add
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {ranks.map((rank) => (
                <div key={rank.id} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center gap-3">
                    {rank.badgeImage ? <img src={rank.badgeImage} alt={rank.name} className="w-9 h-9 object-contain" /> : <span className="text-2xl">{rank.badge}</span>}
                    <div>
                      <p className="font-medium">{rank.name}</p>
                      <p className="text-xs text-gray-400">Level {rank.level} • {rank.minPoints === 0 ? 'starting rank' : `above ${rank.minPoints} points`} • {rank.description}</p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEdit(rank, 'rank')}><Edit size={14} /></Button>
                    <Button size="sm" variant="ghost" className="text-red-500" onClick={() => handleDelete(rank.id, 'rank')}><Trash2 size={14} /></Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Positions */}
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Positions (Club Roles)</CardTitle>
              <CardDescription>Official club positions</CardDescription>
            </div>
            <Button size="sm" onClick={() => openAdd('position')} className="bg-red-600 hover:bg-red-700">
              <Plus size={14} className="mr-1" /> Add
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {positions.map((position) => (
                <div key={position.id} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center gap-3">
                    {position.badgeImage ? <img src={position.badgeImage} alt={position.name} className="w-9 h-9 object-contain" /> : <span className="text-2xl">{position.badge}</span>}
                    <div>
                      <p className="font-medium">{position.name}</p>
                      <p className="text-xs text-gray-400">Level {position.level} • {position.description}</p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEdit(position, 'position')}><Edit size={14} /></Button>
                    <Button size="sm" variant="ghost" className="text-red-500" onClick={() => handleDelete(position.id, 'position')}><Trash2 size={14} /></Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-800">
          <DialogHeader>
            <DialogTitle>{editingItem ? 'Edit' : 'Add'} {dialogType === 'rank' ? 'Rank' : 'Position'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Name</Label>
                <Input value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="bg-zinc-800 border-zinc-700" />
              </div>
              <div>
                <Label>Level</Label>
                <Input type="number" value={formData.level} onChange={(e) => setFormData({...formData, level: parseInt(e.target.value)})} className="bg-zinc-800 border-zinc-700" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Badge (Emoji)</Label>
                <Input value={formData.badge} onChange={(e) => setFormData({...formData, badge: e.target.value})} className="bg-zinc-800 border-zinc-700" placeholder="🔫" />
              </div>
              <div>
                <Label>Color</Label>
                <Input type="color" value={formData.color} onChange={(e) => setFormData({...formData, color: e.target.value})} className="bg-zinc-800 border-zinc-700 h-10" />
              </div>
            </div>
            <div>
              <Label>Badge Image (optional)</Label>
              <div className="flex items-center gap-3 mt-1">
                <div className="w-14 h-14 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden">
                  {formData.badgeImage ? <img src={formData.badgeImage} alt="Badge" className="w-full h-full object-contain" /> : <span className="text-2xl">{formData.badge || '🔰'}</span>}
                </div>
                <div className="flex gap-2 flex-wrap">
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" id="badge-image-upload" className="hidden" onChange={uploadBadgeImage} />
                  <label htmlFor="badge-image-upload" className="inline-flex items-center gap-2 px-3 py-2 text-sm bg-zinc-800 border border-zinc-700 rounded-lg cursor-pointer hover:bg-zinc-700">
                    <Upload size={14} /> {badgeUploading ? 'Uploading...' : 'Upload Image'}
                  </label>
                  {formData.badgeImage && (
                    <Button type="button" size="sm" variant="outline" className="border-zinc-700" onClick={() => setFormData({ ...formData, badgeImage: '' })}>Use emoji instead</Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-gray-400 mt-1">PNG/JPG/WebP/GIF, under 1.5 MB. Square images with a transparent background look best. Click Save afterwards.</p>
            </div>
            {dialogType === 'rank' && (
              <div>
                <Label>Rank applies above (points)</Label>
                <Input type="number" min="0" step="0.01" value={formData.minPoints ?? 0} onChange={(e) => setFormData({...formData, minPoints: parseFloat(e.target.value) || 0})} className="bg-zinc-800 border-zinc-700" />
                <p className="text-xs text-gray-400 mt-1">Members get this rank automatically when their points go above this number (0 = starting rank).</p>
              </div>
            )}
            <div>
              <Label>Description</Label>
              <Input value={formData.description} onChange={(e) => setFormData({...formData, description: e.target.value})} className="bg-zinc-800 border-zinc-700" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Chapters Tab
function ChaptersTab({ token }) {
  const [chapters, setChapters] = useState([])
  const [showDialog, setShowDialog] = useState(false)
  const [editingChapter, setEditingChapter] = useState(null)
  const [formData, setFormData] = useState({ name: '', city: '', state: 'Tripura', isMain: false })

  useEffect(() => {
    fetchChapters()
  }, [])

  const fetchChapters = async () => {
    const res = await fetch('/api/chapters')
    setChapters(await res.json())
  }

  const openAdd = () => {
    setEditingChapter(null)
    setFormData({ name: '', city: '', state: 'Tripura', isMain: false })
    setShowDialog(true)
  }

  const openEdit = (chapter) => {
    setEditingChapter(chapter)
    setFormData({ name: chapter.name, city: chapter.city, state: chapter.state, isMain: chapter.isMain })
    setShowDialog(true)
  }

  const handleSave = async () => {
    const url = editingChapter ? `/api/admin/chapters/${editingChapter.id}` : '/api/admin/chapters'
    const method = editingChapter ? 'PUT' : 'POST'

    await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(formData)
    })
    toast.success(editingChapter ? 'Chapter updated' : 'Chapter created')
    setShowDialog(false)
    fetchChapters()
  }

  const handleDelete = async (id) => {
    if (!confirm('Delete this chapter?')) return
    await fetch(`/api/admin/chapters/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    })
    toast.success('Chapter deleted')
    fetchChapters()
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Chapters</h1>
          <p className="text-gray-400">Manage club chapters and locations</p>
        </div>
        <Button onClick={openAdd} className="bg-red-600 hover:bg-red-700">
          <Plus size={16} className="mr-2" /> Add Chapter
        </Button>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {chapters.map((chapter) => (
          <Card key={chapter.id} className="bg-zinc-900/50 border-zinc-800">
            <CardContent className="p-6">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl font-bold">{chapter.name}</h3>
                    {chapter.isMain && <Badge className="bg-red-600">Main</Badge>}
                  </div>
                  <p className="text-gray-400">{chapter.city}, {chapter.state}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => openEdit(chapter)}><Edit size={14} /></Button>
                  <Button size="sm" variant="ghost" className="text-red-500" onClick={() => handleDelete(chapter.id)}><Trash2 size={14} /></Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="bg-zinc-900 border-zinc-800">
          <DialogHeader>
            <DialogTitle>{editingChapter ? 'Edit' : 'Add'} Chapter</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label>Chapter Name</Label>
              <Input value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="bg-zinc-800 border-zinc-700" placeholder="Agartala" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>City</Label>
                <Input value={formData.city} onChange={(e) => setFormData({...formData, city: e.target.value})} className="bg-zinc-800 border-zinc-700" />
              </div>
              <div>
                <Label>State</Label>
                <Input value={formData.state} onChange={(e) => setFormData({...formData, state: e.target.value})} className="bg-zinc-800 border-zinc-700" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={formData.isMain} onCheckedChange={(v) => setFormData({...formData, isMain: v})} />
              <Label>Main Chapter</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} className="bg-red-600 hover:bg-red-700">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Profile Settings Tab
function ProfileTab({ token, user, setUser, setToken }) {
  const [profile, setProfile] = useState({ name: '', email: '' })
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [loading, setLoading] = useState(false)
  const [passwordLoading, setPasswordLoading] = useState(false)

  useEffect(() => {
    if (user) {
      setProfile({ name: user.name || '', email: user.email || '' })
    }
  }, [user])

  const handleUpdateProfile = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(profile)
      })
      const data = await res.json()
      if (res.ok) {
        toast.success('Profile updated successfully!')
        // Update local storage and state with new user data
        if (data.user) {
          storageSet('iltmc_user', JSON.stringify(data.user))
          setUser(data.user)
        }
        if (data.token) {
          storageSet('iltmc_token', data.token)
          setToken(data.token)
        }
      } else {
        toast.error(data.error || 'Failed to update profile')
      }
    } catch (error) {
      toast.error('Failed to update profile')
    }
    setLoading(false)
  }

  const handleChangePassword = async (e) => {
    e.preventDefault()
    
    if (passwords.newPassword !== passwords.confirmPassword) {
      toast.error('New passwords do not match')
      return
    }

    if (passwords.newPassword.length < 6) {
      toast.error('Password must be at least 6 characters')
      return
    }

    setPasswordLoading(true)
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          currentPassword: passwords.currentPassword,
          newPassword: passwords.newPassword
        })
      })
      const data = await res.json()
      if (res.ok) {
        toast.success('Password changed successfully!')
        setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' })
      } else {
        toast.error(data.error || 'Failed to change password')
      }
    } catch (error) {
      toast.error('Failed to change password')
    }
    setPasswordLoading(false)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Profile Settings</h1>
        <p className="text-gray-400">Manage your account settings and password</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Update Profile */}
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User size={20} className="text-red-500" />
              Account Information
            </CardTitle>
            <CardDescription>Update your name and email address</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpdateProfile} className="space-y-4">
              <div>
                <Label>Full Name</Label>
                <Input
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Enter your name"
                />
              </div>
              <div>
                <Label>Email Address</Label>
                <Input
                  type="email"
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Enter your email"
                />
              </div>
              <div>
                <Label>Role</Label>
                <Input
                  value={user?.role || 'N/A'}
                  className="bg-zinc-800 border-zinc-700"
                  disabled
                />
                <p className="text-xs text-gray-400 mt-1">Role cannot be changed from here</p>
              </div>
              <Button type="submit" className="w-full bg-red-600 hover:bg-red-700" disabled={loading}>
                {loading ? 'Saving...' : 'Save Changes'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield size={20} className="text-red-500" />
              Change Password
            </CardTitle>
            <CardDescription>Update your password for security</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <Label>Current Password</Label>
                <Input
                  type="password"
                  value={passwords.currentPassword}
                  onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Enter current password"
                  required
                />
              </div>
              <div>
                <Label>New Password</Label>
                <Input
                  type="password"
                  value={passwords.newPassword}
                  onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Enter new password (min 6 characters)"
                  required
                />
              </div>
              <div>
                <Label>Confirm New Password</Label>
                <Input
                  type="password"
                  value={passwords.confirmPassword}
                  onChange={(e) => setPasswords({ ...passwords, confirmPassword: e.target.value })}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Confirm new password"
                  required
                />
              </div>
              <Button type="submit" className="w-full bg-red-600 hover:bg-red-700" disabled={passwordLoading}>
                {passwordLoading ? 'Changing...' : 'Change Password'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Security Info */}
      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardHeader>
          <CardTitle>Security Tips</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm text-gray-400">
            <li className="flex items-center gap-2">
              <CheckCircle size={16} className="text-green-500" />
              Use a strong password with at least 6 characters
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle size={16} className="text-green-500" />
              Include numbers and special characters for better security
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle size={16} className="text-green-500" />
              Never share your login credentials with others
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle size={16} className="text-green-500" />
              Log out when using shared computers
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}

// Main Admin Page
export default function AdminPage() {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useUrlTab({
    defaultTab: 'dashboard',
    allowed: ADMIN_TAB_IDS,
    enabled: !!token,
  })

  useEffect(() => {
    // Check for existing session
    const savedToken = storageGet('iltmc_token')
    const savedUser = safeJsonParse(storageGet('iltmc_user'))
    if (savedToken && savedUser && typeof savedUser === 'object') {
      setToken(savedToken)
      setUser(savedUser)
    } else if (savedToken || storageGet('iltmc_user')) {
      storageRemove('iltmc_token')
      storageRemove('iltmc_user')
    }
    setLoading(false)
  }, [])

  const handleLogin = (userData, userToken) => {
    setUser(userData)
    setToken(userToken)
  }

  // Clear cache: server temporary data + browser caches, then reload the current screen's data.
  // Nothing stored in the database (members, rides, documents...) is deleted.
  const handleClearCache = async () => {
    if (clearing) return
    setClearing(true)
    try {
      const res = await fetch('/api/admin/clear-cache', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      })
      if (!res.ok) throw new Error('Server cache could not be cleared')
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys()
        await Promise.all(keys.map((k) => caches.delete(k)))
      }
      try { sessionStorage.clear() } catch (e) { /* storage may be blocked */ }
      setRefreshKey((k) => k + 1)
      setMobileOpen(false)
      toast.success('Cache cleared & data refreshed')
    } catch (e) {
      toast.error(e.message || 'Failed to clear cache')
    } finally {
      setClearing(false)
    }
  }

  const handleLogout = () => {
    storageRemove('iltmc_token')
    storageRemove('iltmc_user')
    setUser(null)
    setToken(null)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-center">
          <img src={LOGO_URL} alt="ILTMC" className="w-20 h-20 mx-auto animate-pulse" />
          <p className="mt-4 text-gray-400">Loading...</p>
        </div>
      </div>
    )
  }

  if (!user || !token) {
    return <LoginForm onLogin={handleLogin} />
  }

  const renderTab = () => {
    switch (activeTab) {
      case 'dashboard': return (
        <>
          <DashboardTab token={token} />
          {user?.role === 'super_admin' && <DownloadsCard token={token} />}
        </>
      )
      case 'content': return <ContentTab token={token} />
      case 'members': return <MembersTab token={token} />
      case 'membermanager': return <MemberManager token={token} />
      case 'scorecardrequests': return <ScorecardReviews token={token} />
      case 'ranks': return <RanksPositionsTab token={token} />
      case 'chapters': return <ChaptersTab token={token} />
      case 'rides': return <RidesTab token={token} />
      case 'weekend': return <WeekendRidesTab token={token} />
      case 'km': return <KmTab token={token} />
      case 'documents': return <DocumentsTab token={token} user={user} />
      case 'attendance': return <AttendanceTab token={token} />
      case 'events': return <EventsTab token={token} />
      case 'roadpoints': return <RoadPointsTab token={token} />
      case 'memberroadpoints': return <MemberRoadPoints token={token} />
      case 'subscriptions': return <SubscriptionManager token={token} isAdmin />
      case 'exemptions': return <ExemptionCenter token={token} mode="admin" />
      case 'elections': return <ElectionCenter token={token} mode="admin" />
      case 'gallery': return <GalleryTab token={token} />
      case 'applications': return <ApplicationsTab token={token} />
      case 'contacts': return <ContactsTab token={token} />
      case 'seo': return <SEOTab token={token} />
      case 'profile': return <ProfileTab token={token} user={user} setUser={setUser} setToken={setToken} />
      default: return <DashboardTab token={token} />
    }
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        user={user}
        onLogout={handleLogout}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        onClearCache={handleClearCache}
        clearing={clearing}
      />
      {/* Mobile top bar */}
      <header className="md:hidden bg-zinc-950 border-b border-zinc-800 flex items-center justify-between px-4 py-3">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="p-2 -ml-2 text-gray-300 hover:text-white"
          aria-label="Open menu"
        >
          <Menu size={24} />
        </button>
        <div className="flex items-center gap-2">
          <img src={LOGO_URL} alt="ILTMC" className="w-8 h-8" />
          <span className="font-bold text-sm" style={{ fontFamily: 'Oswald, sans-serif' }}>ILTMC Admin</span>
        </div>
        <button
          type="button"
          onClick={handleClearCache}
          disabled={clearing}
          className="p-2 -mr-2 text-gray-300 hover:text-white"
          aria-label="Clear cache"
        >
          <RefreshCw size={20} className={clearing ? 'animate-spin' : ''} />
        </button>
      </header>
      <main key={refreshKey} className={`transition-all duration-300 ${sidebarCollapsed ? 'md:ml-20' : 'md:ml-64'} p-4 md:p-8 overflow-x-hidden`}>
        {renderTab()}
      </main>
    </div>
  )
}
