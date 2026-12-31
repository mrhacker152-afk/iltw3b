'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { motion } from 'framer-motion'
import { 
  User, Mail, Phone, Bike, MapPin, Shield, Award, Calendar,
  LogOut, Upload, CheckCircle, XCircle, Clock,
  TrendingUp, Eye, EyeOff, RefreshCw, Home, Settings, BarChart3, FileText, AlertCircle,
  MessageCircle, Send, Camera, Link, ExternalLink, Circle, Trophy, Trash2, Plus, Users, Instagram, Facebook, Youtube, Globe, Image as ImageIcon, Wallet, ClipboardCheck, ShieldCheck
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { toast } from 'sonner'
import dynamic from 'next/dynamic'
import { storageGet, storageSet, storageRemove, safeJsonParse } from '@/lib/safeStorage'
import { useUrlTab } from '@/hooks/useUrlTab'

const loadingCard = () => <p className="text-gray-400 p-4">Loading...</p>
const SubscriptionManager = dynamic(() => import('@/components/SubscriptionManager'), { ssr: false, loading: loadingCard })
const ClubSubscriptionTab = dynamic(() => import('@/components/ClubSubscriptionTab'), { ssr: false, loading: loadingCard })
const MemberScorecard = dynamic(() => import('@/components/MemberScorecard'), { ssr: false, loading: loadingCard })
const ScorecardReviews = dynamic(() => import('@/components/ScorecardReviews'), { ssr: false, loading: loadingCard })
const ExemptionCenter = dynamic(() => import('@/components/ExemptionCenter'), { ssr: false, loading: loadingCard })

const LOGO_URL = 'https://customer-assets.emergentagent.com/job_9bab05d4-0d45-4f8d-a396-cf0659408542/artifacts/lv5k959m_Ilt%20logo.png'

const clubToday = () => {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) }
  catch (e) { return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10) }
}

// Resize + compress an image file in the browser (keeps uploads small)
function compressImage(file, maxWidth = 1200, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => {
      const img = new window.Image()
      img.onerror = reject
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

// Documents are sent as base64 JSON, so shrink photos before upload. Large
// payloads (several MB) were being rejected by proxies with an HTML error page.
async function prepareDocument(file) {
  if (file.type === 'application/pdf') {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = reject
      reader.onload = () => resolve(reader.result)
      reader.readAsDataURL(file)
    })
    return dataUrl.split(',')[1]
  }
  for (const [maxWidth, quality] of [[1600, 0.75], [1400, 0.65], [1200, 0.55]]) {
    try {
      const dataUrl = await compressImage(file, maxWidth, quality)
      const size = Math.round((dataUrl.length * 3) / 4)
      if (size <= 450 * 1024) return dataUrl.split(',')[1]
      if (maxWidth === 1200) return dataUrl.split(',')[1]
    } catch (error) {
      break
    }
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(file)
  })
  return dataUrl.split(',')[1]
}

// Math Captcha Component
function MathCaptcha({ captchaId, setCaptchaId, captchaQuestion, setCaptchaQuestion, captchaAnswer, setCaptchaAnswer }) {
  const [loading, setLoading] = useState(false)

  const refreshCaptcha = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/captcha/generate', { cache: 'no-store' })
      const data = await res.json()
      setCaptchaId(data.captchaId)
      setCaptchaQuestion(data.question)
      setCaptchaAnswer('')
    } catch (error) {
      toast.error('Failed to load captcha')
    }
    setLoading(false)
  }

  useEffect(() => {
    refreshCaptcha()
  }, [])

  return (
    <div className="space-y-2">
      <Label>Security Check</Label>
      <div className="flex items-center gap-2">
        <div className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg p-3 text-center">
          <span className="text-lg font-mono font-bold text-yellow-400">
            {loading ? '...' : captchaQuestion}
          </span>
        </div>
        <Button 
          type="button" 
          variant="outline" 
          size="icon" 
          onClick={refreshCaptcha}
          disabled={loading}
          aria-label="Refresh security check"
          className="border-zinc-700"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </Button>
      </div>
      <Input
        type="number"
        value={captchaAnswer}
        onChange={(e) => setCaptchaAnswer(e.target.value)}
        className="bg-zinc-800 border-zinc-700"
        placeholder="Enter your answer"
        required
      />
    </div>
  )
}

// Login Form Component
function LoginForm({ onLogin, onSwitchToSignup }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [captchaId, setCaptchaId] = useState('')
  const [captchaQuestion, setCaptchaQuestion] = useState('')
  const [captchaAnswer, setCaptchaAnswer] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const res = await fetch('/api/member/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password, captchaId, captchaAnswer })
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        storageSet('iltmc_member_token', data.token)
        storageSet('iltmc_member_user', JSON.stringify(data.user))
        onLogin(data.user, data.token)
        toast.success('Welcome back!')
      } else {
        toast.error(data.error || 'Login failed')
        try {
          const captchaRes = await fetch('/api/captcha/generate', { cache: 'no-store' })
          const captchaData = await captchaRes.json()
          setCaptchaId(captchaData.captchaId)
          setCaptchaQuestion(captchaData.question)
          setCaptchaAnswer('')
        } catch (e) {
          // keep the previous captcha if refreshing fails
        }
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
              MEMBER <span className="text-red-500">LOGIN</span>
            </CardTitle>
            <CardDescription>Sign in to your member account</CardDescription>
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
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="bg-zinc-800 border-zinc-700 pr-10"
                    placeholder="Enter your password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              
              <MathCaptcha
                captchaId={captchaId}
                setCaptchaId={setCaptchaId}
                captchaQuestion={captchaQuestion}
                setCaptchaQuestion={setCaptchaQuestion}
                captchaAnswer={captchaAnswer}
                setCaptchaAnswer={setCaptchaAnswer}
              />

              <Button type="submit" className="w-full bg-red-600 hover:bg-red-700" disabled={loading}>
                {loading ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>
            <div className="mt-4 text-center">
              <p className="text-gray-400 text-sm">
                Don&apos;t have an account?{' '}
                <button onClick={onSwitchToSignup} className="text-red-500 hover:underline">
                  Sign up
                </button>
              </p>
            </div>
          </CardContent>
        </Card>
        <div className="mt-4 text-center">
          <a href="/" className="text-gray-400 hover:text-white text-sm flex items-center justify-center gap-2">
            <Home size={14} /> Back to Homepage
          </a>
        </div>
      </motion.div>
    </div>
  )
}

// Signup Form Component (Simplified - just email/password/name)
function SignupForm({ onLogin, onSwitchToLogin }) {
  const [formData, setFormData] = useState({
    name: '', email: '', password: '', confirmPassword: ''
  })
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [captchaId, setCaptchaId] = useState('')
  const [captchaQuestion, setCaptchaQuestion] = useState('')
  const [captchaAnswer, setCaptchaAnswer] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    
    if (formData.password !== formData.confirmPassword) {
      toast.error('Passwords do not match')
      return
    }

    if (formData.password.length < 6) {
      toast.error('Password must be at least 6 characters')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/member/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          email: formData.email.trim().toLowerCase(),
          password: formData.password,
          captchaId,
          captchaAnswer
        })
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        storageSet('iltmc_member_token', data.token)
        storageSet('iltmc_member_user', JSON.stringify(data.user))
        onLogin(data.user, data.token)
        toast.success('Account created! Please complete the joining form.')
      } else {
        toast.error(data.error || 'Signup failed')
        try {
          const captchaRes = await fetch('/api/captcha/generate', { cache: 'no-store' })
          const captchaData = await captchaRes.json()
          setCaptchaId(captchaData.captchaId)
          setCaptchaQuestion(captchaData.question)
          setCaptchaAnswer('')
        } catch (e) {
          // keep the previous captcha if refreshing fails
        }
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
            <img src={LOGO_URL} alt="ILTMC" className="w-20 h-20 mx-auto mb-2" />
            <CardTitle className="text-2xl" style={{ fontFamily: 'Oswald, sans-serif' }}>
              MEMBER <span className="text-red-500">SIGNUP</span>
            </CardTitle>
            <CardDescription>Create your account to join ILTMC</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label>Full Name *</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({...formData, name: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Your full name"
                  required
                />
              </div>
              <div>
                <Label>Email *</Label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({...formData, email: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="your@email.com"
                  required
                />
              </div>
              <div>
                <Label>Password *</Label>
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    value={formData.password}
                    onChange={(e) => setFormData({...formData, password: e.target.value})}
                    className="bg-zinc-800 border-zinc-700 pr-10"
                    placeholder="Min 6 characters"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
                  >
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
              <div>
                <Label>Confirm Password *</Label>
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={formData.confirmPassword}
                  onChange={(e) => setFormData({...formData, confirmPassword: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Repeat password"
                  required
                />
              </div>

              <MathCaptcha
                captchaId={captchaId}
                setCaptchaId={setCaptchaId}
                captchaQuestion={captchaQuestion}
                setCaptchaQuestion={setCaptchaQuestion}
                captchaAnswer={captchaAnswer}
                setCaptchaAnswer={setCaptchaAnswer}
              />

              <Button type="submit" className="w-full bg-red-600 hover:bg-red-700" disabled={loading}>
                {loading ? 'Creating account...' : 'Create Account'}
              </Button>
            </form>
            <div className="mt-4 text-center">
              <p className="text-gray-400 text-sm">
                Already have an account?{' '}
                <button onClick={onSwitchToLogin} className="text-red-500 hover:underline">
                  Sign in
                </button>
              </p>
            </div>
          </CardContent>
        </Card>
        <div className="mt-4 text-center">
          <a href="/" className="text-gray-400 hover:text-white text-sm flex items-center justify-center gap-2">
            <Home size={14} /> Back to Homepage
          </a>
        </div>
      </motion.div>
    </div>
  )
}

// Joining Form Component (shown when status is 'pending')
function JoiningForm({ token, onSubmit, onLogout }) {
  const [formData, setFormData] = useState({
    roadName: '', phone: '', bike: '', experience: '', reason: '', chapter: 'Agartala',
    aadhaarCard: '', aadhaarFileName: '', drivingLicense: '', drivingLicenseFileName: ''
  })
  const [loading, setLoading] = useState(false)
  const [chapters, setChapters] = useState([])

  useEffect(() => {
    fetchChapters()
  }, [])

  const fetchChapters = async () => {
    try {
      const res = await fetch('/api/chapters')
      setChapters(await res.json())
    } catch (error) {
      console.error(error)
    }
  }

  const handleFileUpload = async (e, field) => {
    const file = e.target.files[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be less than 5MB')
      return
    }

    const validTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
    if (!validTypes.includes(file.type)) {
      toast.error('Please upload a JPG, PNG, or PDF file')
      return
    }

    try {
      const base64 = await prepareDocument(file)
      setFormData((prev) => ({
        ...prev,
        [field]: base64,
        [field + 'FileName']: file.name
      }))
      toast.success(`${field === 'aadhaarCard' ? 'Aadhaar Card' : 'Driving License'} uploaded`)
    } catch (error) {
      toast.error('Could not read that file. Please try another one.')
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (loading) return

    if (!formData.aadhaarCard || !formData.drivingLicense) {
      toast.error('Please upload both Aadhaar Card and Driving License')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/member/joining-form', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(formData)
      })
      const text = await res.text()
      let data = {}
      try { data = JSON.parse(text) } catch (parseError) {}
      if (res.ok) {
        toast.success('Application submitted! Waiting for admin approval.')
        onSubmit()
      } else if (res.status === 413) {
        toast.error('The uploaded files are too large for the server. Please upload smaller photos and try again.')
      } else {
        toast.error(data.error || `Submission failed (server error ${res.status}). Please try again.`)
      }
    } catch (error) {
      toast.error('Could not reach the server. Check your connection and try again.')
    }
    setLoading(false)
  }

  return (
    <div className="min-h-screen bg-black py-8 px-4">
      <div className="max-w-2xl mx-auto">
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardHeader className="text-center">
            <img src={LOGO_URL} alt="ILTMC" className="w-20 h-20 mx-auto mb-4" />
            <CardTitle className="text-2xl" style={{ fontFamily: 'Oswald, sans-serif' }}>
              COMPLETE YOUR <span className="text-red-500">APPLICATION</span>
            </CardTitle>
            <CardDescription>Fill out the joining form to become a member</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label>Road Name (Nickname)</Label>
                  <Input
                    value={formData.roadName}
                    onChange={(e) => setFormData({...formData, roadName: e.target.value})}
                    className="bg-zinc-800 border-zinc-700"
                    placeholder="Your biker nickname"
                  />
                </div>
                <div>
                  <Label>Phone *</Label>
                  <Input
                    value={formData.phone}
                    onChange={(e) => setFormData({...formData, phone: e.target.value})}
                    className="bg-zinc-800 border-zinc-700"
                    placeholder="+91 xxxxxxxxxx"
                    required
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label>Your Bike *</Label>
                  <Input
                    value={formData.bike}
                    onChange={(e) => setFormData({...formData, bike: e.target.value})}
                    className="bg-zinc-800 border-zinc-700"
                    placeholder="e.g., Royal Enfield Classic 350"
                    required
                  />
                </div>
                <div>
                  <Label>Chapter</Label>
                  <select
                    value={formData.chapter}
                    onChange={(e) => setFormData({...formData, chapter: e.target.value})}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-md p-2"
                  >
                    <option value="Agartala">Agartala</option>
                    {chapters.map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <Label>Riding Experience *</Label>
                <Input
                  value={formData.experience}
                  onChange={(e) => setFormData({...formData, experience: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="e.g., 5 years of riding"
                  required
                />
              </div>
              <div>
                <Label>Why do you want to join ILTMC? *</Label>
                <Textarea
                  value={formData.reason}
                  onChange={(e) => setFormData({...formData, reason: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Tell us about yourself and your passion for riding..."
                  rows={4}
                  required
                />
              </div>

              {/* Document Uploads */}
              <div className="border-t border-zinc-800 pt-6">
                <h3 className="text-lg font-medium mb-4 flex items-center gap-2">
                  <FileText className="text-red-500" size={20} />
                  Required Documents (Self-Attested)
                </h3>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Aadhaar Card *</Label>
                    <div className="relative">
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                        onChange={(e) => handleFileUpload(e, 'aadhaarCard')}
                        className="hidden"
                        id="aadhaar-upload"
                      />
                      <label
                        htmlFor="aadhaar-upload"
                        className={`flex items-center justify-center gap-2 p-4 border-2 border-dashed rounded-lg cursor-pointer transition-colors ${
                          formData.aadhaarCard 
                            ? 'border-green-500 bg-green-500/10' 
                            : 'border-zinc-700 hover:border-red-500'
                        }`}
                      >
                        {formData.aadhaarCard ? (
                          <>
                            <CheckCircle className="text-green-500" size={20} />
                            <span className="text-sm text-green-500 truncate">{formData.aadhaarFileName || 'Uploaded'}</span>
                          </>
                        ) : (
                          <>
                            <Upload className="text-gray-400" size={20} />
                            <span className="text-sm text-gray-400">Upload Aadhaar</span>
                          </>
                        )}
                      </label>
                    </div>
                  </div>
                  <div>
                    <Label>Driving License *</Label>
                    <div className="relative">
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                        onChange={(e) => handleFileUpload(e, 'drivingLicense')}
                        className="hidden"
                        id="dl-upload"
                      />
                      <label
                        htmlFor="dl-upload"
                        className={`flex items-center justify-center gap-2 p-4 border-2 border-dashed rounded-lg cursor-pointer transition-colors ${
                          formData.drivingLicense 
                            ? 'border-green-500 bg-green-500/10' 
                            : 'border-zinc-700 hover:border-red-500'
                        }`}
                      >
                        {formData.drivingLicense ? (
                          <>
                            <CheckCircle className="text-green-500" size={20} />
                            <span className="text-sm text-green-500 truncate">{formData.drivingLicenseFileName || 'Uploaded'}</span>
                          </>
                        ) : (
                          <>
                            <Upload className="text-gray-400" size={20} />
                            <span className="text-sm text-gray-400">Upload DL</span>
                          </>
                        )}
                      </label>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-gray-400 mt-2">Max 5MB each. Accepted: JPG, PNG, PDF</p>
              </div>

              <Button type="submit" className="w-full bg-red-600 hover:bg-red-700 py-6 text-lg" disabled={loading}>
                {loading ? 'Submitting...' : 'SUBMIT APPLICATION'}
              </Button>
            </form>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="w-full mt-4 py-3 text-sm text-gray-400 hover:text-white underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded"
              >
                Log out and sign in with another account
              </button>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

// Waiting for Approval Component
function WaitingApproval({ profile, onLogout }) {
  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md text-center"
      >
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-8">
            <div className="w-20 h-20 mx-auto mb-6 bg-yellow-500/20 rounded-full flex items-center justify-center">
              <Clock className="text-yellow-500" size={40} />
            </div>
            <h2 className="text-2xl font-bold mb-2" style={{ fontFamily: 'Oswald, sans-serif' }}>
              APPLICATION <span className="text-yellow-500">PENDING</span>
            </h2>
            <p className="text-gray-400 mb-6">
              Your application has been submitted and is waiting for admin approval. 
              We&apos;ll notify you once your membership is approved.
            </p>
            
            <div className="bg-zinc-800/50 rounded-lg p-4 text-left mb-6">
              <h4 className="font-medium mb-2">Application Details:</h4>
              <p className="text-sm text-gray-400">Name: {profile?.name}</p>
              <p className="text-sm text-gray-400">Email: {profile?.email}</p>
              <p className="text-sm text-gray-400">Bike: {profile?.bike || 'Not specified'}</p>
              <p className="text-sm text-gray-400">
                Submitted: {profile?.formSubmittedAt ? new Date(profile.formSubmittedAt).toLocaleDateString() : 'Recently'}
              </p>
            </div>

            <Button variant="outline" onClick={onLogout} className="border-zinc-700">
              <LogOut size={16} className="mr-2" /> Logout
            </Button>
          </CardContent>
        </Card>
        <div className="mt-4">
          <a href="/" className="text-gray-400 hover:text-white text-sm flex items-center justify-center gap-2">
            <Home size={14} /> Back to Homepage
          </a>
        </div>
      </motion.div>
    </div>
  )
}

// Dashboard Tab
function PointsHistoryCard({ token }) {
  const [data, setData] = useState(null)

  useEffect(() => {
    fetch('/api/member/points-history', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => {})
  }, [token])

  if (!data) return null
  const fmt = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })
  const badge = (img, emoji) => (img ? <img src={img} alt="" className="w-5 h-5 object-contain inline-block" /> : <span>{emoji}</span>)

  return (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 flex-wrap">
          <span className="flex items-center gap-2"><Award className="text-yellow-500" size={20} /> Rank Points History</span>
          <span className="text-sm font-normal text-gray-400 flex items-center gap-2">
            {badge(data.rankBadgeImage, data.rankBadge)} {data.currentRank || 'Unranked'} ·
            <strong className="text-red-400 text-lg">{fmt(data.currentPoints)} pts</strong>
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {data.history.length === 0 ? (
          <p className="text-sm text-gray-400 py-4 text-center">No yearly points recorded yet. Your points appear here once the admin updates them.</p>
        ) : (
          <div className="space-y-2">
            {data.history.map((h) => (
              <div key={h.id} className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg bg-zinc-800/60">
                <div className="min-w-0">
                  <p className="font-medium text-sm break-words">{h.rideYear || 'Update'}</p>
                  <p className="text-xs text-gray-400">{new Date(h.date).toLocaleDateString()}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold">{fmt(h.points)} pts{' '}
                    {h.change !== null && h.change !== 0 && (
                      <span className={`text-xs font-semibold ${h.change > 0 ? 'text-green-500' : 'text-red-500'}`}>
                        {h.change > 0 ? '▲ +' : '▼ '}{fmt(h.change)}
                      </span>
                    )}
                  </p>
                  <p className="text-xs flex items-center justify-end gap-1 text-gray-300">
                    {h.rankChanged && <span className="text-gray-400">{h.previousRank} →</span>}
                    {badge(h.rankBadgeImage, h.rankBadge)} {h.rank}
                    {h.rankChanged && <span className={h.rankDirection === 'up' ? 'text-green-500' : 'text-red-500'}>{h.rankDirection === 'up' ? '▲ promoted' : '▼ moved down'}</span>}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function DashboardTab({ token, profile, stats }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>
          Welcome, <span className="text-red-500">{profile?.name}</span>
        </h1>
        <p className="text-gray-400">Your member dashboard</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4 text-center">
            <TrendingUp className="mx-auto text-green-500 mb-2" size={32} />
            <p className="text-2xl font-bold">{stats?.totalKilometers || 0}</p>
            <p className="text-sm text-gray-400">Total KM</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4 text-center">
            <MapPin className="mx-auto text-blue-500 mb-2" size={32} />
            <p className="text-2xl font-bold">{stats?.ridesCount || 0}</p>
            <p className="text-sm text-gray-400">Rides Attended</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4 text-center">
            <Award className="mx-auto text-yellow-500 mb-2" size={32} />
            <p className="text-2xl font-bold">{stats?.rank || 'N/A'}</p>
            <p className="text-sm text-gray-400">Current Rank</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4 text-center">
            <Shield className="mx-auto text-red-500 mb-2" size={32} />
            <p className="text-2xl font-bold">{stats?.position || 'N/A'}</p>
            <p className="text-sm text-gray-400">Position</p>
          </CardContent>
        </Card>
      </div>

      <PointsHistoryCard token={token} />

      {/* Member Type Badge */}
      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <h3 className="text-lg font-medium">Membership Status</h3>
              <p className="text-gray-400 text-sm">Your current membership type</p>
            </div>
            <Badge className={profile?.memberType === 'member' ? 'bg-green-800 text-lg px-4 py-2' : 'bg-orange-700 text-lg px-4 py-2'}>
              {profile?.memberType === 'member' ? '✓ Permanent Member' : '⏳ Prospect'}
            </Badge>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardHeader>
          <CardTitle>Your Profile Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid md:grid-cols-2 gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <User className="text-gray-400 shrink-0" size={20} />
              <div className="min-w-0">
                <p className="text-sm text-gray-400">Name</p>
                <p className="font-medium break-words">{profile?.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <Mail className="text-gray-400 shrink-0" size={20} />
              <div className="min-w-0">
                <p className="text-sm text-gray-400">Email</p>
                <p className="font-medium break-all">{profile?.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <Bike className="text-gray-400 shrink-0" size={20} />
              <div className="min-w-0">
                <p className="text-sm text-gray-400">Bike</p>
                <p className="font-medium break-words">{profile?.bike || 'Not specified'}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <MapPin className="text-gray-400 shrink-0" size={20} />
              <div className="min-w-0">
                <p className="text-sm text-gray-400">Chapter</p>
                <p className="font-medium break-words">{profile?.chapter || 'Not assigned'}</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// Profile Tab
function ProfileTab({ token, profile, setProfile }) {
  const [formData, setFormData] = useState({
    name: '', roadName: '', phone: '', bike: '', chapter: '', profilePicture: '', rankPointsLink: '',
    coverImage: '', socialLinks: { instagram: '', facebook: '', youtube: '', x: '', website: '' }
  })
  const [loading, setLoading] = useState(false)
  const [uploadingPicture, setUploadingPicture] = useState(false)
  const [chapters, setChapters] = useState([])

  useEffect(() => {
    if (profile) {
      setFormData({
        name: profile.name || '',
        roadName: profile.roadName || '',
        phone: profile.phone || '',
        bike: profile.bike || '',
        chapter: profile.chapter || '',
        profilePicture: profile.profilePicture || '',
        rankPointsLink: profile.rankPointsLink || '',
        coverImage: profile.coverImage || '',
        socialLinks: { instagram: '', facebook: '', youtube: '', x: '', website: '', ...(profile.socialLinks || {}) }
      })
    }
    fetchChapters()
  }, [profile])

  const fetchChapters = async () => {
    try {
      const res = await fetch('/api/chapters')
      setChapters(await res.json())
    } catch (error) {
      console.error(error)
    }
  }

  const handleProfilePictureUpload = (e) => {
    const file = e.target.files[0]
    if (!file) return

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Image size must be less than 2MB')
      return
    }

    const validTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp']
    if (!validTypes.includes(file.type)) {
      toast.error('Please upload a JPG, PNG, or WEBP image')
      return
    }

    setUploadingPicture(true)
    const reader = new FileReader()
    reader.onload = () => {
      setFormData({...formData, profilePicture: reader.result})
      toast.success('Profile picture uploaded! Click Save to update.')
      setUploadingPicture(false)
    }
    reader.readAsDataURL(file)
  }

  const handleCoverUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) return toast.error('Please choose an image file')
    try {
      const dataUrl = await compressImage(file, 1200, 0.8)
      setFormData((f) => ({ ...f, coverImage: dataUrl }))
      toast.success('Cover image ready! Click Save Changes to update.')
    } catch (err) {
      toast.error('Could not read that image')
    }
  }

  const setSocial = (key, value) => setFormData((f) => ({ ...f, socialLinks: { ...f.socialLinks, [key]: value } }))

  const handleSave = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const res = await fetch('/api/member/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(formData)
      })
      const data = await res.json()
      if (res.ok) {
        toast.success('Profile updated!')
        setProfile(data.profile)
      } else {
        toast.error(data.error || 'Failed to update')
      }
    } catch (error) {
      toast.error('Failed to update profile')
    }
    setLoading(false)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Edit Profile</h1>
        <p className="text-gray-400">Update your member information</p>
      </div>

      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-6">
          <form onSubmit={handleSave} className="space-y-4">
            {/* Profile Picture Upload */}
            <div>
              <Label className="flex items-center gap-2 mb-2">
                <Camera size={16} className="text-red-500" />
                Profile Picture
              </Label>
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-red-600 to-red-800 flex items-center justify-center text-2xl overflow-hidden">
                  {formData.profilePicture ? (
                    <img src={formData.profilePicture} alt="Profile" className="w-full h-full object-cover" />
                  ) : (
                    profile?.name?.charAt(0) || '?'
                  )}
                </div>
                <div className="flex-1">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleProfilePictureUpload}
                    className="hidden"
                    id="profile-picture-upload"
                    disabled={uploadingPicture}
                  />
                  <label
                    htmlFor="profile-picture-upload"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-zinc-800 border border-zinc-700 rounded-lg cursor-pointer hover:bg-zinc-700 transition-colors"
                  >
                    <Upload size={16} />
                    {uploadingPicture ? 'Uploading...' : 'Upload Photo'}
                  </label>
                  <p className="text-xs text-gray-400 mt-1">Max 2MB. JPG, PNG, or WEBP</p>
                </div>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label>Full Name</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({...formData, name: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
              </div>
              <div>
                <Label className="flex items-center gap-2">
                  Road Name (Nickname)
                  <Badge variant="outline" className="text-xs border-red-500 text-red-500">Public</Badge>
                </Label>
                <Input
                  value={formData.roadName}
                  onChange={(e) => setFormData({...formData, roadName: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                  placeholder="Your biker nickname"
                />
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label>Phone</Label>
                <Input
                  value={formData.phone}
                  onChange={(e) => setFormData({...formData, phone: e.target.value})}
                  className="bg-zinc-800 border-zinc-700"
                />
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
            <div>
              <Label>Chapter</Label>
              <select
                value={formData.chapter}
                onChange={(e) => setFormData({...formData, chapter: e.target.value})}
                className="w-full bg-zinc-800 border border-zinc-700 rounded-md p-2"
              >
                <option value="">Select chapter</option>
                {chapters.map(c => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>

            {/* Cover Image (public) */}
            <div>
              <Label className="flex items-center gap-2 mb-2">
                <ImageIcon size={16} className="text-red-500" />
                Cover Image
                <Badge variant="outline" className="text-xs border-red-500 text-red-500">Public</Badge>
              </Label>
              <div className="w-full h-32 sm:h-40 rounded-lg overflow-hidden bg-gradient-to-r from-zinc-800 to-zinc-900 border border-zinc-700 flex items-center justify-center">
                {formData.coverImage ? (
                  <img src={formData.coverImage} alt="Cover" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-sm text-gray-400">No cover image</span>
                )}
              </div>
              <div className="flex gap-2 mt-2 flex-wrap">
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" id="cover-image-upload" />
                <label htmlFor="cover-image-upload" className="inline-flex items-center gap-2 px-4 py-2 bg-zinc-800 border border-zinc-700 rounded-lg cursor-pointer hover:bg-zinc-700 transition-colors">
                  <Upload size={16} /> Upload Cover
                </label>
                {formData.coverImage && (
                  <Button type="button" variant="outline" className="border-zinc-700" onClick={() => setFormData({ ...formData, coverImage: '' })}>
                    <Trash2 size={14} className="mr-1" /> Remove
                  </Button>
                )}
              </div>
              <p className="text-xs text-gray-400 mt-1">Wide photos work best. It is resized automatically.</p>
            </div>

            {/* Social links (public) */}
            <div>
              <Label className="flex items-center gap-2 mb-2">
                <Link size={16} className="text-red-500" />
                Social Media Links
                <Badge variant="outline" className="text-xs border-red-500 text-red-500">Public</Badge>
              </Label>
              <div className="grid md:grid-cols-2 gap-3">
                {[
                  ['instagram', 'Instagram', 'instagram.com/yourname'],
                  ['facebook', 'Facebook', 'facebook.com/yourname'],
                  ['youtube', 'YouTube', 'youtube.com/@yourchannel'],
                  ['x', 'X (Twitter)', 'x.com/yourname'],
                  ['website', 'Website', 'yourwebsite.com'],
                ].map(([key, label, ph]) => (
                  <div key={key}>
                    <Label className="text-xs text-gray-400">{label}</Label>
                    <Input
                      value={formData.socialLinks?.[key] || ''}
                      onChange={(e) => setSocial(key, e.target.value)}
                      className="bg-zinc-800 border-zinc-700"
                      placeholder={ph}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-zinc-800">
              <h3 className="font-medium mb-2">Read-only Information</h3>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-gray-400">Rank (Assigned by Admin)</Label>
                  <div className="bg-zinc-800/50 border border-zinc-700 rounded-md p-2">
                    <Badge className="bg-yellow-600">{profile?.rank || 'Not assigned'}</Badge>
                  </div>
                </div>
                <div>
                  <Label className="text-gray-400">Position (Assigned by Admin)</Label>
                  <div className="bg-zinc-800/50 border border-zinc-700 rounded-md p-2">
                    <Badge className="bg-red-600">{profile?.position || 'Member'}</Badge>
                  </div>
                </div>
              </div>
            </div>

            <Button type="submit" className="bg-red-600 hover:bg-red-700" disabled={loading}>
              {loading ? 'Saving...' : 'Save Changes'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

// Attendance Tab
function AttendanceTab({ token }) {
  const [attendance, setAttendance] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchAttendance()
  }, [])

  const fetchAttendance = async () => {
    try {
      const res = await fetch('/api/member/attendance', {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        setAttendance(await res.json())
      }
    } catch (error) {
      console.error(error)
    }
    setLoading(false)
  }

  if (loading) return <div className="text-center py-8">Loading...</div>

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Attendance History</h1>
        <p className="text-gray-400">Your ride attendance record</p>
      </div>

      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-0">
          <ScrollArea className="h-[500px]">
            {attendance.length > 0 ? (
              <div className="divide-y divide-zinc-800">
                {attendance.map((record) => (
                  <div key={record.id} className="p-4 flex items-center justify-between">
                    <div>
                      <p className="font-medium">{record.ride?.title || 'Unknown Ride'}</p>
                      <p className="text-sm text-gray-400">
                        {record.ride?.date ? new Date(record.ride.date).toLocaleDateString() : 'N/A'} 
                        {record.ride?.distance && ` • ${record.ride.distance} KM`}
                      </p>
                    </div>
                    <Badge className={record.present ? 'bg-green-600' : 'bg-red-600'}>
                      {record.present ? <CheckCircle size={14} className="mr-1" /> : <XCircle size={14} className="mr-1" />}
                      {record.present ? 'Present' : 'Absent'}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-gray-400">
                No attendance records yet
              </div>
            )}
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  )
}

// Lightweight live chat: one SSE stream for messages + presence, no polling.
function ChatTab({ token, profile }) {
  const [contacts, setContacts] = useState([])
  const [conversations, setConversations] = useState([])
  const [online, setOnline] = useState({})
  const [selectedPartner, setSelectedPartner] = useState(null)
  const [messages, setMessages] = useState([])
  const [newMessage, setNewMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [connected, setConnected] = useState(false)
  const [viewMode, setViewMode] = useState('conversations')
  const [searchQuery, setSearchQuery] = useState('')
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

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const [c, v] = await Promise.all([
          fetchJson('/api/chat/contacts'),
          fetchJson('/api/chat/conversations'),
        ])
        if (cancelled) return
        setContacts(c.contacts || [])
        setConversations(v.conversations || [])
      } catch (e) { /* transient */ } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    const interval = setInterval(load, 20000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [fetchJson])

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
    setMessages([])
    fetchJson(`/api/chat/messages/${encodeURIComponent(partnerKey)}`)
      .then((data) => {
        if (cancelled) return
        setMessages(data.messages || [])
        if (data.partner) {
          setSelectedPartner((prev) => (prev && prev.id === data.partner.id ? { ...prev, ...data.partner } : prev))
        }
        setConversations((prev) => prev.map((c) => (c.partnerId === partnerKey ? { ...c, unreadCount: 0, unread: 0 } : c)))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [partnerKey, fetchJson])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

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

  const query = searchQuery.trim().toLowerCase()
  const filteredContacts = contacts.filter((m) =>
    !query ||
    m.name?.toLowerCase().includes(query) ||
    m.roadName?.toLowerCase().includes(query)
  )
  const onlineContacts = filteredContacts.filter((m) => online[m.id])
  const offlineContacts = filteredContacts.filter((m) => !online[m.id])
  const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0)

  const renderMemberRow = (member, isConversation, conv) => (
    <button
      key={`${isConversation ? 'c' : 'm'}-${member.id}`}
      onClick={() => {
        setSelectedPartner({
          id: member.id,
          name: isConversation ? conv.partnerName : member.name,
          roadName: isConversation ? conv.partnerRoadName : member.roadName,
          picture: isConversation ? conv.partnerPicture : member.picture,
        })
        if (!isConversation) setViewMode('members')
      }}
      className={`w-full p-3 border-b border-zinc-800 hover:bg-zinc-800/50 text-left transition-colors ${
        selectedPartner?.id === member.id ? 'bg-zinc-800/50' : ''
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="relative flex-shrink-0">
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-red-600 to-red-800 flex items-center justify-center text-sm overflow-hidden">
            {(isConversation ? conv.partnerPicture : member.picture) ? (
              <img
                src={isConversation ? conv.partnerPicture : member.picture}
                alt={isConversation ? conv.partnerName : member.name}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            ) : (
              (isConversation ? conv.partnerName : member.name)?.charAt(0) || '?'
            )}
          </div>
          <span
            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-zinc-900 ${
              online[member.id] ? 'bg-green-500' : 'bg-zinc-600'
            }`}
            aria-label={online[member.id] ? 'Online' : 'Offline'}
          />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium truncate text-sm">{isConversation ? conv.partnerName : member.name}</p>
            {isConversation && conv.unreadCount > 0 ? (
              <Badge className="bg-red-600 text-xs">{conv.unreadCount}</Badge>
            ) : null}
          </div>
          {(isConversation ? conv.partnerRoadName : member.roadName) && (
            <p className="text-xs text-red-500 truncate">&quot;{isConversation ? conv.partnerRoadName : member.roadName}&quot;</p>
          )}
          {isConversation ? (
            <p className="text-xs text-gray-400 truncate">{conv.lastMessage}</p>
          ) : (
            <p className="text-xs text-gray-400 truncate">
              {online[member.id] ? 'Online' : member.rank || 'Offline'}
            </p>
          )}
        </div>
      </div>
    </button>
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>
          <MessageCircle className="inline text-red-500 mr-2" size={32} />
          Member Chat
        </h1>
        <p className="text-gray-400 flex items-center gap-2">
          Connect with fellow club members
          <span className={`inline-flex items-center gap-1 text-xs ${connected ? 'text-green-500' : 'text-yellow-500'}`}>
            <span className={`w-2 h-2 rounded-full ${connected ? 'bg-green-500' : 'bg-yellow-500'}`} />
            {connected ? 'Live' : 'Reconnecting…'}
          </span>
          {totalUnread > 0 ? <span className="text-xs text-red-500">· {totalUnread} unread</span> : null}
        </p>
      </div>

      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-0">
          <div className="flex h-[600px]">
            {/* Sidebar - Chats or Members List */}
            <div className="w-1/3 border-r border-zinc-800 flex flex-col">
              <div className="p-2 border-b border-zinc-800 flex gap-2">
                <button
                  onClick={() => setViewMode('conversations')}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    viewMode === 'conversations' ? 'bg-red-600 text-white' : 'bg-zinc-800 text-gray-400 hover:bg-zinc-700'
                  }`}
                >
                  Chats
                  {totalUnread > 0 && <Badge className="ml-2 bg-zinc-900">{totalUnread}</Badge>}
                </button>
                <button
                  onClick={() => setViewMode('members')}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    viewMode === 'members' ? 'bg-red-600 text-white' : 'bg-zinc-800 text-gray-400 hover:bg-zinc-700'
                  }`}
                >
                  Members
                  <Badge className="ml-2 bg-green-600">{onlineContacts.length} online</Badge>
                </button>
              </div>

              <div className="p-3 border-b border-zinc-800">
                <Input
                  placeholder="Search members..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="bg-zinc-800 border-zinc-700 text-sm"
                />
              </div>

              <ScrollArea className="flex-1">
                {viewMode === 'conversations' && (
                  <>
                    {loading ? (
                      <p className="text-center p-4 text-gray-400">Loading...</p>
                    ) : conversations.length > 0 ? (
                      conversations.map((conv) => renderMemberRow(
                        { id: conv.partnerId, name: conv.partnerName },
                        true,
                        conv
                      ))
                    ) : (
                      <div className="text-center p-8 text-gray-400">
                        <MessageCircle size={48} className="mx-auto mb-3 opacity-30" />
                        <p className="mb-2">No conversations yet</p>
                        <p className="text-sm text-gray-400">Open &quot;Members&quot; to start chatting</p>
                      </div>
                    )}
                  </>
                )}

                {viewMode === 'members' && (
                  <>
                    {loading ? (
                      <p className="text-center p-4 text-gray-400">Loading...</p>
                    ) : (
                      <>
                        <p className="px-3 pt-3 pb-1 text-xs uppercase tracking-wide text-green-500">
                          Online ({onlineContacts.length})
                        </p>
                        {onlineContacts.length > 0 ? (
                          onlineContacts.map((m) => renderMemberRow(m, false))
                        ) : (
                          <p className="text-center p-3 text-xs text-gray-500">No one else is online right now</p>
                        )}
                        {offlineContacts.length > 0 && (
                          <>
                            <p className="px-3 pt-3 pb-1 text-xs uppercase tracking-wide text-gray-500">
                              Offline ({offlineContacts.length})
                            </p>
                            {offlineContacts.map((m) => renderMemberRow(m, false))}
                          </>
                        )}
                        {!onlineContacts.length && !offlineContacts.length && (
                          <p className="text-center p-4 text-gray-400">
                            {query ? 'No members found' : 'No members available'}
                          </p>
                        )}
                      </>
                    )}
                  </>
                )}
              </ScrollArea>
            </div>

            {/* Messages Area */}
            <div className="flex-1 flex flex-col">
              {selectedPartner ? (
                <>
                  <div className="p-4 border-b border-zinc-800 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-red-600 to-red-800 flex items-center justify-center text-sm overflow-hidden">
                      {selectedPartner.picture ? (
                        <img src={selectedPartner.picture} alt={selectedPartner.name} className="w-full h-full object-cover" />
                      ) : (
                        selectedPartner.name?.charAt(0) || '?'
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <div>
                        <p className="font-medium">{selectedPartner.name}</p>
                        {selectedPartner.roadName && (
                          <p className="text-xs text-red-500">&quot;{selectedPartner.roadName}&quot;</p>
                        )}
                        <p className={`text-xs ${online[selectedPartner.id] ? 'text-green-500' : 'text-gray-400'}`}>
                          {online[selectedPartner.id] ? 'Online' : lastSeenText(selectedPartner.lastSeen)}
                        </p>
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${online[selectedPartner.id] ? 'bg-green-500' : 'bg-zinc-600'}`}
                        aria-label={online[selectedPartner.id] ? 'Online' : 'Offline'}
                      />
                    </div>
                  </div>

                  <ScrollArea className="flex-1 p-4">
                    <div className="space-y-3">
                      {messages.map((msg) => {
                        const isMe = msg.senderId === myId
                        return (
                          <div key={msg.clientId || msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                            <div className={`max-w-[70%] rounded-lg p-3 ${
                              isMe ? 'bg-red-600 text-white' : 'bg-zinc-800 text-white'
                            } ${msg.pending ? 'opacity-60' : ''}`}>
                              <p className="text-sm break-words">{msg.message}</p>
                              <p className="text-xs mt-1 opacity-70">
                                {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                {isMe ? (msg.read ? ' · Read' : msg.pending ? ' · Sending…' : ' · Sent') : ''}
                              </p>
                            </div>
                          </div>
                        )
                      })}
                      <div ref={messagesEndRef} />
                    </div>
                  </ScrollArea>

                  <form onSubmit={handleSendMessage} className="p-4 border-t border-zinc-800">
                    <div className="flex gap-2">
                      <Input
                        value={newMessage}
                        onChange={(e) => setNewMessage(e.target.value)}
                        placeholder="Type a message..."
                        className="bg-zinc-800 border-zinc-700"
                        disabled={sending}
                        maxLength={2000}
                      />
                      <Button type="submit" className="bg-red-600 hover:bg-red-700" disabled={sending || !newMessage.trim()}>
                        <Send size={16} />
                      </Button>
                    </div>
                  </form>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-gray-400">
                  <div className="text-center">
                    <MessageCircle size={48} className="mx-auto mb-3 opacity-50" />
                    <p>Select a chat to start messaging</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// Password Tab
function KmTab({ token }) {
  const [entries, setEntries] = useState([])
  const [board, setBoard] = useState([])
  const [period, setPeriod] = useState('all')
  const [form, setForm] = useState({ km: '', date: clubToday(), note: '' })
  const [saving, setSaving] = useState(false)
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

  const fetchEntries = async () => {
    const res = await fetch('/api/member/km', { headers })
    if (res.ok) setEntries(await res.json())
  }
  const fetchBoard = async () => {
    const res = await fetch(`/api/leaderboard/km?period=${period}`, { headers })
    if (res.ok) setBoard((await res.json()).leaderboard || [])
  }

  useEffect(() => { fetchEntries() }, [])
  useEffect(() => { fetchBoard() }, [period])

  const submit = async (e) => {
    e.preventDefault()
    if (!form.km || !form.date) return toast.error('Enter kilometers and date')
    setSaving(true)
    try {
      const res = await fetch('/api/member/km', { method: 'POST', headers, body: JSON.stringify(form) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not submit')
      toast.success('Submitted! It will count after admin approval.')
      setForm({ ...form, km: '', note: '' })
      fetchEntries()
    } catch (err) { toast.error(err.message) } finally { setSaving(false) }
  }

  const withdraw = async (id) => {
    const res = await fetch(`/api/member/km/${id}`, { method: 'DELETE', headers })
    if (!res.ok) return toast.error('Could not withdraw entry')
    toast.success('Entry withdrawn')
    fetchEntries()
  }

  const statusColor = { pending: 'bg-yellow-600', approved: 'bg-green-600', rejected: 'bg-red-600' }
  const approvedTotal = Math.round(entries.filter((e) => e.status === 'approved').reduce((a, e) => a + e.km, 0) * 10) / 10

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Kilometers</h1>
        <p className="text-gray-400">Add the kilometers you have ridden. An admin approves them before they count on the leaderboard.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-6">
          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardHeader><CardTitle className="text-lg">Add Kilometers</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Kilometers</Label>
                    <Input type="number" min="0" step="0.1" inputMode="decimal" value={form.km} onChange={(e) => setForm({ ...form, km: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" placeholder="e.g. 120" />
                  </div>
                  <div>
                    <Label>Date</Label>
                    <Input type="date" max={clubToday()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" />
                  </div>
                </div>
                <div>
                  <Label>Note (optional)</Label>
                  <Input value={form.note} maxLength={300} onChange={(e) => setForm({ ...form, note: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" placeholder="Where did you ride?" />
                </div>
                <Button type="submit" disabled={saving} className="w-full bg-red-600 hover:bg-red-700">
                  {saving ? 'Submitting...' : 'Submit for Approval'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-lg flex items-center justify-between">
                <span>My Entries</span>
                <span className="text-green-500 text-base">{approvedTotal} km approved</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {entries.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-2 p-3 rounded-lg bg-zinc-800/60">
                  <div className="min-w-0">
                    <p className="font-semibold">{e.km} km <span className="text-xs text-gray-400 font-normal">· {e.date}</span></p>
                    {e.note && <p className="text-xs text-gray-400 truncate">{e.note}</p>}
                    {e.source === 'admin' && <p className="text-xs text-blue-400">Added by admin</p>}
                    {e.source === 'weekend_ride' && <p className="text-xs text-blue-400">Weekend ride attendance</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={statusColor[e.status]}>{e.status}</Badge>
                    {e.status === 'pending' && (
                      <button type="button" onClick={() => withdraw(e.id)} className="text-gray-400 hover:text-red-500" aria-label="Withdraw entry">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {entries.length === 0 && <p className="text-center text-gray-400 py-6">No entries yet</p>}
            </CardContent>
          </Card>
        </div>

        <Card className="bg-zinc-900/50 border-zinc-800 h-fit">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2"><Trophy className="text-yellow-500" size={20} /> Leaderboard</CardTitle>
            <div className="flex gap-2 flex-wrap pt-2">
              {[['month', 'This Month'], ['year', 'This Year'], ['all', 'All Time']].map(([v, label]) => (
                <Button key={v} size="sm" type="button" variant={period === v ? 'default' : 'outline'} className={period === v ? 'bg-zinc-700' : 'border-zinc-700'} onClick={() => setPeriod(v)}>
                  {label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {board.map((r) => (
              <div key={r.memberId} className={`flex items-center gap-3 p-3 rounded-lg ${r.isMe ? 'bg-red-950/60 border border-red-700' : 'bg-zinc-800/60'}`}>
                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${r.rank === 1 ? 'bg-yellow-500 text-black' : r.rank === 2 ? 'bg-gray-300 text-black' : r.rank === 3 ? 'bg-orange-600' : 'bg-zinc-700'}`}>{r.rank}</div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{r.name}{r.isMe ? ' (You)' : ''}</p>
                  {r.roadName && <p className="text-xs text-gray-400 truncate">&quot;{r.roadName}&quot;</p>}
                </div>
                <p className="font-bold text-green-500 whitespace-nowrap">{r.totalKm} km</p>
              </div>
            ))}
            {board.length === 0 && <p className="text-center text-gray-400 py-6">No approved kilometers yet</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function WeekendRidesTab({ token, profile }) {
  const [rides, setRides] = useState([])
  const [canCreate, setCanCreate] = useState(false)
  const [loading, setLoading] = useState(true)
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
  const today = new Date().toISOString().slice(0, 10)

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
    try {
      const res = await fetch('/api/weekend-rides', { headers })
      if (res.ok) {
        const data = await res.json()
        setRides(data.rides || [])
        setCanCreate(!!data.canCreate)
      }
    } catch (e) { console.error(e) }
    setLoading(false)
  }
  useEffect(() => { fetchRides() }, [])

  const act = async (url, method, okMsg, body) => {
    const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(data.error || 'Something went wrong')
    toast.success(okMsg)
    fetchRides()
  }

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
    } catch (e) { toast.error(e.message) }
    setSaving(false)
  }

  const statusBadge = (r) => r.status === 'cancelled' ? 'bg-red-600' : r.status === 'completed' ? 'bg-gray-600' : 'bg-green-600'
  const upcoming = rides.filter((r) => r.status === 'open' && r.date >= today).sort((a, b) => a.date.localeCompare(b.date))
  const past = rides.filter((r) => !(r.status === 'open' && r.date >= today))

  const RideCard = ({ r }) => {
    const full = r.maxRiders > 0 && r.participantCount >= r.maxRiders
    const joinable = r.status === 'open' && r.date >= today
    return (
      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <h3 className="font-bold text-lg">{r.title}</h3>
              <p className="text-sm text-gray-400">
                <Calendar size={14} className="inline mr-1" />
                {new Date(r.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}{r.time ? ` · ${r.time}` : ''}
              </p>
            </div>
            <Badge className={statusBadge(r)}>{r.status}</Badge>
          </div>
          <div className="grid sm:grid-cols-2 gap-1 text-sm text-gray-300">
            <p><MapPin size={14} className="inline mr-1 text-red-500" />Meet: {r.meetingPoint}</p>
            {r.destination && <p><Bike size={14} className="inline mr-1 text-red-500" />To: {r.destination}</p>}
            {r.distanceKm > 0 && <p>Distance: {r.distanceKm} km</p>}
            <p>Organiser: {r.createdByName} <span className="text-xs text-gray-400">({r.createdByRole})</span></p>
          </div>
          {r.description && <p className="text-sm text-gray-400 whitespace-pre-line break-words">{r.description}</p>}
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => setExpanded(expanded === r.id ? null : r.id)} className="text-sm text-blue-400 hover:text-blue-300 flex items-center gap-1">
              <Users size={14} /> {r.participantCount}{r.maxRiders > 0 ? ` / ${r.maxRiders}` : ''} riders joined{r.attendanceMarked ? ` · ${r.attendedCount} attended` : ''}
            </button>
            <div className="ml-auto flex gap-2 flex-wrap">
              {joinable && (r.joined ? (
                <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => act(`/api/weekend-rides/${r.id}/leave`, 'POST', 'You left the ride')}>Leave Ride</Button>
              ) : (
                <Button size="sm" className="bg-red-600 hover:bg-red-700" disabled={full} onClick={() => act(`/api/weekend-rides/${r.id}/join`, 'POST', 'You joined the ride!')}>
                  {full ? 'Ride Full' : 'Join Ride'}
                </Button>
              ))}
              {r.canManage && r.status !== 'cancelled' && r.date <= today && (
                <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => openAttendance(r)}>
                  {r.attendanceMarked ? 'Edit Attendance' : 'Mark Attendance'}
                </Button>
              )}
              {r.canManage && r.status === 'open' && (
                <>
                  <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => openEdit(r)}>Edit</Button>
                  <Button size="sm" variant="outline" className="border-zinc-700" onClick={() => act(`/api/weekend-rides/${r.id}`, 'PUT', 'Marked completed', { status: 'completed' })}>Complete</Button>
                  <Button size="sm" variant="outline" className="border-red-700 text-red-500" onClick={() => window.confirm('Cancel this ride?') && act(`/api/weekend-rides/${r.id}`, 'PUT', 'Ride cancelled', { status: 'cancelled' })}>Cancel</Button>
                </>
              )}
            </div>
          </div>
          {r.joined && joinable && <p className="text-xs text-green-500">You are riding on this one!</p>}
          {r.attendedByMe && <p className="text-xs text-green-500">✓ You attended this ride{r.distanceKm > 0 ? ` - ${r.distanceKm} km added to your total` : ''}</p>}
          {expanded === r.id && (
            <div className="flex flex-wrap gap-2 pt-1">
              {(r.participants || []).map((p) => (
                <Badge key={p.memberId} variant="outline" className={p.attended ? 'border-green-600 text-green-400' : 'border-zinc-600'}>{p.attended ? '✓ ' : ''}{p.name}{p.roadName ? ` "${p.roadName}"` : ''}</Badge>
              ))}
              {(r.participants || []).length === 0 && <span className="text-sm text-gray-400">No one yet - be the first!</span>}
            </div>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Weekend Rides</h1>
          <p className="text-gray-400">Join the upcoming rides organised by the club. Attended rides count in ILT Charity / Club Rides: 0.5 RP once 5 attended rides are reached (10 stays 0.5); fewer than 5 earns −0.5 RP.</p>
        </div>
        {canCreate && (
          <Button onClick={openCreate} className="bg-red-600 hover:bg-red-700 w-full sm:w-auto">
            <Plus size={16} className="mr-2" /> Create Ride
          </Button>
        )}
      </div>

      {loading ? <p className="text-gray-400">Loading...</p> : (
        <>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Upcoming</h2>
            {upcoming.map((r) => <RideCard key={r.id} r={r} />)}
            {upcoming.length === 0 && <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-8 text-center text-gray-400">No upcoming weekend rides yet</CardContent></Card>}
          </div>
          {past.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-gray-400">Past &amp; Cancelled</h2>
              {past.slice(0, 20).map((r) => <RideCard key={r.id} r={r} />)}
            </div>
          )}
        </>
      )}

      <Dialog open={!!attRide} onOpenChange={(o) => !o && setAttRide(null)}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Attendance - {attRide?.title}</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-400">
            Tick the riders who actually showed up.{attRide?.distanceKm > 0 ? ` Each gets ${attRide.distanceKm} km added to their kilometers and the leaderboard.` : ' (No distance is set for this ride, so no km will be added.)'}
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
            <div><Label>Title *</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" placeholder="Sunday Breakfast Ride" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Date *</Label><Input type="date" min={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
              <div><Label>Time</Label><Input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            </div>
            <div><Label>Meeting point *</Label><Input value={form.meetingPoint} onChange={(e) => setForm({ ...form, meetingPoint: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            <div><Label>Destination</Label><Input value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Distance (km)</Label><Input type="number" min="0" value={form.distanceKm} onChange={(e) => setForm({ ...form, distanceKm: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
              <div><Label>Max riders (0 = no limit)</Label><Input type="number" min="0" value={form.maxRiders} onChange={(e) => setForm({ ...form, maxRiders: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" /></div>
            </div>
            <div><Label>Details</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="bg-zinc-800 border-zinc-700 mt-1" placeholder="Route, rules, what to bring..." /></div>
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

function RoadPointsTab({ token }) {
  const [data, setData] = useState(null)
  const [year, setYear] = useState(new Date().getFullYear())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    fetch(`/api/member/road-points?year=${year}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setData(d) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [year, token])

  const fmt = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>My Road Points</h1>
          <p className="text-gray-400">Your event, ride and meeting attendance and the Road Points you earned each year</p>
        </div>
        {data && (
          <div className="flex gap-2 flex-wrap">
            {data.years.map((y) => (
              <Button key={y} size="sm" variant={y === data.year ? 'default' : 'outline'} className={y === data.year ? 'bg-red-600 hover:bg-red-700' : 'border-zinc-700'} onClick={() => setYear(y)}>{y}</Button>
            ))}
          </div>
        )}
      </div>

      <MemberScorecard token={token} />

      {loading && !data && <p className="text-gray-400">Loading...</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">Total rank points</p><p className="text-2xl font-bold text-red-500">{fmt(data.totalPoints)}</p></CardContent></Card>
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">Current rank</p><p className="text-2xl font-bold">{data.rank || '-'}</p></CardContent></Card>
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">Earned in {data.year}</p><p className="text-2xl font-bold text-green-500">+{fmt(data.earned)}</p></CardContent></Card>
            <Card className="bg-zinc-900/50 border-zinc-800"><CardContent className="p-4"><p className="text-xs text-gray-400">Penalties in {data.year}</p><p className={`text-2xl font-bold ${data.penalties < 0 ? 'text-red-500' : ''}`}>{fmt(data.penalties)}</p></CardContent></Card>
          </div>

          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardHeader><CardTitle className="text-lg">Attendance progress - {data.year}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {data.summary.map((c) => (
                <div key={c.key} className="p-3 rounded-lg bg-zinc-800/60">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="font-medium text-sm">{c.name}</p>
                    <div className="flex items-center gap-2">
                      {c.minRequired > 0 && (
                        <Badge className={c.onTrack ? 'bg-green-700' : 'bg-yellow-800'}>{c.onTrack ? 'Requirement met' : `Need ${c.minRequired - c.attended} more`}</Badge>
                      )}
                      <span className={`text-sm font-semibold ${c.pendingMinimum ? 'text-gray-400' : 'text-green-500'}`}>{c.pendingMinimum ? '0 pts' : `+${fmt(c.earned)} pts`}</span>
                    </div>
                  </div>
                  <p className="text-xs text-gray-400 mt-1">
                    Attended {c.attended}{c.minRequired > 0 ? ` of ${c.minRequired} required` : ''}{c.maxPerYear > 0 ? ` · counts up to ${c.maxPerYear} per year` : ''}
                    {c.pendingMinimum ? ` · points awarded after ${c.minRequired} attended` : ''}
                    {c.minRequired > 0 && !c.onTrack && c.penalty < 0 ? ` · ${c.penalty} pts penalty if missed` : ''}
                  </p>
                  {c.minRequired > 0 && (
                    <div className="mt-2 h-1.5 rounded-full bg-zinc-700 overflow-hidden">
                      <div className={`h-full ${c.onTrack ? 'bg-green-500' : 'bg-yellow-500'}`} style={{ width: `${Math.min(100, (c.attended / c.minRequired) * 100)}%` }} />
                    </div>
                  )}
                </div>
              ))}
              {data.summary.length === 0 && <p className="text-center text-gray-400 py-4 text-sm">No attendance recorded for {data.year} yet.</p>}
            </CardContent>
          </Card>

          <Card className="bg-zinc-900/50 border-zinc-800">
            <CardHeader><CardTitle className="text-lg">Events &amp; meetings - {data.year}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {data.attendance.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-800/60">
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{a.title || a.category}</p>
                    <p className="text-xs text-gray-400">{a.category} · {a.date}{a.capped ? ' · yearly limit reached' : ''}{a.pendingMinimum ? ' · pending minimum attendance' : ''}</p>
                  </div>
                  <span className={`font-bold whitespace-nowrap ${a.points < 0 ? 'text-red-500' : a.points > 0 ? 'text-green-500' : 'text-gray-400'}`}>{a.points > 0 ? '+' : ''}{fmt(a.points)} pts</span>
                </div>
              ))}
              {data.attendance.length === 0 && <p className="text-center text-gray-400 py-4 text-sm">Nothing recorded yet.</p>}
            </CardContent>
          </Card>

          {data.weekendRides.length > 0 && (
            <Card className="bg-zinc-900/50 border-zinc-800">
              <CardHeader><CardTitle className="text-lg">Weekend rides attended - {data.year}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {data.weekendRides.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-800/60">
                    <div className="min-w-0"><p className="font-medium text-sm truncate">{r.title}</p><p className="text-xs text-gray-400">{r.date}</p></div>
                    {r.distanceKm > 0 && <span className="text-sm text-blue-400 whitespace-nowrap">{r.distanceKm} km</span>}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

function PasswordTab({ token }) {
  const [passwords, setPasswords] = useState({
    currentPassword: '', newPassword: '', confirmPassword: ''
  })
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()

    if (passwords.newPassword !== passwords.confirmPassword) {
      toast.error('New passwords do not match')
      return
    }

    if (passwords.newPassword.length < 6) {
      toast.error('Password must be at least 6 characters')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/member/change-password', {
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
    setLoading(false)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>Change Password</h1>
        <p className="text-gray-400">Update your account password</p>
      </div>

      <Card className="bg-zinc-900/50 border-zinc-800 max-w-md">
        <CardContent className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label>Current Password</Label>
              <Input
                type={showPassword ? 'text' : 'password'}
                value={passwords.currentPassword}
                onChange={(e) => setPasswords({...passwords, currentPassword: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                required
              />
            </div>
            <div>
              <Label>New Password</Label>
              <Input
                type={showPassword ? 'text' : 'password'}
                value={passwords.newPassword}
                onChange={(e) => setPasswords({...passwords, newPassword: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                placeholder="Min 6 characters"
                required
              />
            </div>
            <div>
              <Label>Confirm New Password</Label>
              <Input
                type={showPassword ? 'text' : 'password'}
                value={passwords.confirmPassword}
                onChange={(e) => setPasswords({...passwords, confirmPassword: e.target.value})}
                className="bg-zinc-800 border-zinc-700"
                required
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="showPwd"
                checked={showPassword}
                onChange={(e) => setShowPassword(e.target.checked)}
              />
              <label htmlFor="showPwd" className="text-sm text-gray-400">Show passwords</label>
            </div>
            <Button type="submit" className="w-full bg-red-600 hover:bg-red-700" disabled={loading}>
              {loading ? 'Changing...' : 'Change Password'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

// Events & Rides (admin-created) — members can Join or mark Interested
function fmtItemDate(d) {
  if (!d) return ''
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

function MemberEventsTab({ token }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  useEffect(() => {
    let cancelled = false
    fetch('/api/member/community', { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load events and rides')
        if (!cancelled) { setData(j); setError('') }
      })
      .catch((e) => { if (!cancelled) setError(e.message || 'Could not load events and rides') })
    return () => { cancelled = true }
  }, [token])

  const respond = async (kind, id, status) => {
    const item = (data?.[kind] || []).find((x) => x.id === id)
    const next = item?.myStatus === status ? 'none' : status
    setBusy(`${kind}:${id}`)
    try {
      const r = await fetch(`/api/member/${kind}/${id}/respond`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next })
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save your response')
      setData((d) => ({
        ...d,
        [kind]: (d?.[kind] || []).map((x) => x.id === id ? { ...x, myStatus: j.item.myStatus, joinedCount: j.item.joinedCount, interestedCount: j.item.interestedCount } : x)
      }))
      toast.success(j.message || 'Saved')
    } catch (e) {
      toast.error(e.message || 'Something went wrong')
    }
    setBusy('')
  }

  const renderList = (kind, title, emptyText, meta) => (
    <Card className="bg-zinc-900/50 border-zinc-800">
      <CardHeader>
        <CardTitle className="text-lg text-white" style={{ fontFamily: 'Oswald, sans-serif' }}>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {(data?.[kind] || []).length === 0 ? (
          <p className="text-sm text-gray-400">{emptyText}</p>
        ) : data[kind].map((item) => (
          <div key={item.id} className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 space-y-2">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <p className="font-semibold text-white">{item.title}</p>
                <p className="text-xs text-gray-400">{meta(item)}</p>
              </div>
              {item.myStatus === 'joined' && <Badge className="bg-green-700 text-white">Joined</Badge>}
              {item.myStatus === 'interested' && <Badge className="bg-amber-600 text-white">Interested</Badge>}
            </div>
            {item.description ? <p className="text-sm text-gray-300">{item.description}</p> : null}
            <p className="text-xs text-gray-400">{item.joinedCount} joined · {item.interestedCount} interested</p>
            <div className="flex gap-2 flex-wrap">
              <Button
                size="sm"
                disabled={busy === `${kind}:${item.id}`}
                onClick={() => respond(kind, item.id, 'joined')}
                className={item.myStatus === 'joined' ? 'bg-green-700 hover:bg-green-600 text-white' : 'bg-red-600 hover:bg-red-700 text-white'}
              >
                {item.myStatus === 'joined' ? 'Joined ✓' : 'Join'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy === `${kind}:${item.id}`}
                onClick={() => respond(kind, item.id, 'interested')}
                className={item.myStatus === 'interested' ? 'border-amber-500 bg-amber-600 text-white hover:bg-amber-500' : 'border-amber-500 text-amber-400 hover:bg-amber-500 hover:text-white'}
              >
                {item.myStatus === 'interested' ? 'Interested ✓' : 'Interested'}
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )

  if (error) return <p className="text-sm text-red-400">{error}</p>
  if (!data) return <p className="text-gray-400">Loading events and rides...</p>

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-white" style={{ fontFamily: 'Oswald, sans-serif' }}>Events &amp; Rides</h2>
        <p className="text-sm text-gray-400">Events and rides created by the admin. Choose Join or Interested.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {renderList('events', 'Events', 'No events yet.', (e) => [e.type, fmtItemDate(e.date), e.venue].filter(Boolean).join(' · '))}
        {renderList('rides', 'Rides', 'No rides yet.', (r) => [fmtItemDate(r.date), [r.startPoint, r.endPoint].filter(Boolean).join(' → '), r.distance ? `${r.distance} km` : r.distanceKm ? `${r.distanceKm} km` : ''].filter(Boolean).join(' · '))}
      </div>
    </div>
  )
}

// Main Member Portal
export default function MemberPortal() {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(null)
  const [isLogin, setIsLogin] = useState(true)
  const [profile, setProfile] = useState(null)
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [canManageSubs, setCanManageSubs] = useState(false)
  const [canReviewCards, setCanReviewCards] = useState(false)
  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'chat', label: 'Chat', icon: MessageCircle },
    { id: 'km', label: 'Kilometers', icon: TrendingUp },
    { id: 'attendance', label: 'Attendance', icon: Calendar },
    { id: 'roadpoints', label: 'My Road Points', icon: Award },
    { id: 'clubsubscription', label: 'Club Subscription', icon: Wallet },
    { id: 'exemptions', label: 'Exemption', icon: ShieldCheck },
    ...(canManageSubs ? [{ id: 'subscriptions', label: 'Subscriptions', icon: Wallet }] : []),
    ...(canReviewCards ? [{ id: 'cardreviews', label: 'Scorecard Approvals', icon: ClipboardCheck }] : []),
    { id: 'weekend', label: 'Rides/Charity', icon: Bike },
    { id: 'commune', label: 'Events & Rides', icon: Globe },
    { id: 'password', label: 'Password', icon: Settings },
  ]
  const [activeTab, setActiveTab] = useUrlTab({
    defaultTab: 'dashboard',
    allowed: tabs.map((tab) => tab.id),
    enabled: !!user && !!token,
  })

  useEffect(() => {
    const savedToken = storageGet('iltmc_member_token')
    const savedUser = safeJsonParse(storageGet('iltmc_member_user'))
    if (savedToken && savedUser && typeof savedUser === 'object') {
      setToken(savedToken)
      setUser(savedUser)
    } else if (savedToken || storageGet('iltmc_member_user')) {
      storageRemove('iltmc_member_token')
      storageRemove('iltmc_member_user')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    if (token) {
      fetchProfile()
      fetchStats()
    }
  }, [token])

  const fetchProfile = async () => {
    try {
      const res = await fetch('/api/member/profile', {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.status === 401 || res.status === 404) {
        // Session no longer matches an account: clear it so the login form shows
        storageRemove('iltmc_member_token')
        storageRemove('iltmc_member_user')
        setToken(null)
        setUser(null)
        setProfile(null)
        return
      }
      if (res.ok) {
        const data = await res.json()
        setProfile(data)
        // Update user with latest approval status
        setUser(prev => ({ ...prev, approvalStatus: data.approvalStatus }))
      }
    } catch (error) {
      console.error(error)
    }
  }

  const fetchStats = async () => {
    try {
      const res = await fetch('/api/member/stats', {
        headers: { Authorization: `Bearer ${token}` }
      })
      if (res.ok) {
        setStats(await res.json())
      }
    } catch (error) {
      console.error(error)
    }
  }

  const handleLogin = (userData, userToken) => {
    setUser(userData)
    setToken(userToken)
  }

  const handleLogout = () => {
    storageRemove('iltmc_member_token')
    storageRemove('iltmc_member_user')
    setUser(null)
    setToken(null)
    setProfile(null)
    setStats(null)
  }

  const handleFormSubmit = () => {
    fetchProfile()
  }

  // Heartbeat to update online status - must be before early returns
  useEffect(() => {
    if (token && profile) {
      const sendHeartbeat = async () => {
        try {
          await fetch('/api/member/heartbeat', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` }
          })
        } catch (error) {
          console.error('Heartbeat failed:', error)
        }
      }
      
      sendHeartbeat() // Send immediately
      const interval = setInterval(() => {
        if (document.visibilityState === 'visible') sendHeartbeat()
      }, 30000)
      const onVisible = () => {
        if (document.visibilityState === 'visible') sendHeartbeat()
      }
      document.addEventListener('visibilitychange', onVisible)
      return () => {
        clearInterval(interval)
        document.removeEventListener('visibilitychange', onVisible)
      }
    }
  }, [token, profile])

  // Treasurer: show the Subscriptions tab (must be before early returns)
  useEffect(() => {
    if (token && profile && profile.approvalStatus !== 'pending') {
      fetch('/api/member/subscription', { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setCanManageSubs(!!d?.canManage))
        .catch(() => {})
      fetch('/api/scorecard-review/access', { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setCanReviewCards(!!d?.canReview))
        .catch(() => {})
    }
  }, [token, profile])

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

  // Not logged in
  if (!user || !token) {
    if (isLogin) {
      return <LoginForm onLogin={handleLogin} onSwitchToSignup={() => setIsLogin(false)} />
    } else {
      return <SignupForm onLogin={handleLogin} onSwitchToLogin={() => setIsLogin(true)} />
    }
  }

  // Check approval status
  const approvalStatus = profile?.approvalStatus || user?.approvalStatus

  // Show joining form if status is pending
  if (approvalStatus === 'pending') {
    return <JoiningForm token={token} onSubmit={handleFormSubmit} onLogout={handleLogout} />
  }

  // Show waiting screen if form submitted but not approved
  if (approvalStatus === 'form_submitted') {
    return <WaitingApproval profile={profile} onLogout={handleLogout} />
  }

  // Show rejected message
  if (approvalStatus === 'rejected') {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-4">
        <Card className="bg-zinc-900/50 border-zinc-800 max-w-md text-center">
          <CardContent className="p-8">
            <XCircle className="mx-auto text-red-500 mb-4" size={48} />
            <h2 className="text-2xl font-bold mb-2">Application Rejected</h2>
            <p className="text-gray-400 mb-4">Unfortunately, your membership application was not approved.</p>
            <Button variant="outline" onClick={handleLogout}>Logout</Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Approved - show full dashboard

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Header */}
      <header className="bg-zinc-950 border-b border-zinc-800 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src={LOGO_URL} alt="ILTMC" className="w-10 h-10" />
            <div>
              <p className="font-bold text-sm" style={{ fontFamily: 'Oswald, sans-serif' }}>ILTMC</p>
              <p className="text-xs text-red-500">Member Portal</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-medium">{user?.name}</p>
              <div className="flex items-center gap-2 justify-end">
                <p className="text-xs text-gray-400">{profile?.rank || 'Member'}</p>
                <Badge className={profile?.memberType === 'member' ? 'bg-green-700 text-xs' : 'bg-orange-700 text-xs'}>
                  {profile?.memberType === 'member' ? 'Member' : 'Prospect'}
                </Badge>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={handleLogout} className="border-zinc-700">
              <LogOut size={16} className="mr-2" /> Logout
            </Button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 py-6">
        {/* Tabs */}
        <div className="flex gap-2 mb-6 overflow-x-auto pb-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'bg-red-600 text-white'
                  : 'bg-zinc-900 text-gray-400 hover:bg-zinc-800'
              }`}
            >
              <tab.icon size={16} />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <DashboardTab token={token} profile={profile} stats={stats} />
            <MemberScorecard token={token} />
          </div>
        )}
        {activeTab === 'cardreviews' && canReviewCards && <ScorecardReviews token={token} />}
        {activeTab === 'profile' && <ProfileTab token={token} profile={profile} setProfile={setProfile} />}
        {activeTab === 'chat' && <ChatTab token={token} profile={profile} />}
        {activeTab === 'km' && <KmTab token={token} />}
        {activeTab === 'attendance' && <AttendanceTab token={token} />}
        {activeTab === 'roadpoints' && <RoadPointsTab token={token} />}
        {activeTab === 'clubsubscription' && <ClubSubscriptionTab token={token} />}
        {activeTab === 'exemptions' && <ExemptionCenter token={token} mode="member" />}
        {activeTab === 'subscriptions' && canManageSubs && <SubscriptionManager token={token} isAdmin={false} />}
        {activeTab === 'weekend' && <WeekendRidesTab token={token} profile={profile} />}
        {activeTab === 'commune' && <MemberEventsTab token={token} />}
        {activeTab === 'password' && <PasswordTab token={token} />}
      </div>

      {/* Footer */}
      <footer className="bg-zinc-950 border-t border-zinc-800 py-4 text-center text-gray-400 text-sm">
        <a href="/" className="hover:text-white">← Back to Main Website</a>
      </footer>
    </div>
  )
}
