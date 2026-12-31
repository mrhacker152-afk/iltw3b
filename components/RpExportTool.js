'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Download, Search, FileSpreadsheet } from 'lucide-react'

// Fetch an Excel file with the login token and save it
export async function downloadExcel(url, token, fallbackName) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) {
    const j = await r.json().catch(() => ({}))
    throw new Error(j.error || 'Download failed')
  }
  const blob = await r.blob()
  const cd = r.headers.get('Content-Disposition') || ''
  const name = (cd.match(/filename="?([^";]+)"?/) || [])[1] || fallbackName
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export default function RpExportTool({ token }) {
  const [members, setMembers] = useState([])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState('')

  useEffect(() => {
    fetch('/api/admin/members', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setMembers(Array.isArray(d) ? d.filter((m) => m.status !== 'rejected' && (!m.approvalStatus || m.approvalStatus === 'approved')) : []))
      .catch(() => {})
  }, [token])

  const run = async (key, url, name) => {
    setBusy(key)
    try { await downloadExcel(url, token, name); toast.success('Excel downloaded') } catch (e) { toast.error(e.message) }
    setBusy('')
  }

  const list = members
    .filter((m) => `${m.name} ${m.roadName || ''}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))

  return (
    <div className="space-y-5">
      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center gap-2 font-semibold"><FileSpreadsheet size={18} className="text-green-500" />All members in one Excel file</div>
          <p className="text-sm text-gray-400">
            Sheets: <strong>Master List</strong> (name, Total Accumulated RP, rank, position... in the same columns the Excel import reads, so you can re-upload it), one <strong>Scorecard</strong> sheet for each ride year with counts, kilometres and points, and the full <strong>History</strong> of every change.
          </p>
          <Button onClick={() => run('all', '/api/admin/rp-export', 'ILTMC-RP-Sheet-All-Members.xlsx')} disabled={busy === 'all'} className="bg-green-600 hover:bg-green-700">
            <Download size={16} className="mr-2" />{busy === 'all' ? 'Preparing...' : `Download all members (${members.length})`}
          </Button>
        </CardContent>
      </Card>

      <Card className="bg-zinc-900/50 border-zinc-800">
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center gap-2 font-semibold"><FileSpreadsheet size={18} className="text-blue-400" />One member&apos;s RP sheet</div>
          <p className="text-sm text-gray-400">The member&apos;s own sheet: every ride year in the same layout as the club sheet (milestones, distance, total ride point, Total Accumulated RP), plus their points history and awards.</p>
          <div className="relative sm:w-80">
            <Search size={16} className="absolute left-3 top-3 text-gray-400" />
            <Input placeholder="Search member..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 bg-zinc-900 border-zinc-700" />
          </div>
          <div className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
            {list.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-800/60">
                <div className="min-w-0">
                  <p className="font-medium truncate">{m.name}{m.roadName ? <span className="text-gray-400 text-sm"> · {m.roadName}</span> : null}</p>
                  <p className="text-xs text-gray-400"><Badge className="bg-zinc-700 mr-2">{m.rank || 'No rank'}</Badge>{Number(m.rankPoints || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} RP</p>
                </div>
                <Button size="sm" variant="outline" className="border-zinc-600 shrink-0" disabled={busy === m.id} onClick={() => run(m.id, `/api/admin/rp-export?memberId=${m.id}`, `RP-Sheet-${m.name}.xlsx`)}>
                  <Download size={14} className="mr-1" />{busy === m.id ? '...' : 'Excel'}
                </Button>
              </div>
            ))}
            {list.length === 0 && <p className="text-center text-gray-400 py-6 text-sm">No members found.</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
