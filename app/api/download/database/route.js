import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth'
import { exportDatabase, stringifyEJSON } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  if (!requireSuperAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized: super admin login required or download link expired' }, { status: 401 })
  }
  try {
    const { data, collectionCount, documentCount } = await exportDatabase()
    const stamp = new Date().toISOString().slice(0, 10)
    const jsonString = stringifyEJSON(data)

    return new NextResponse(jsonString, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="iltmc-database-${stamp}.json"`,
        'X-Collection-Count': String(collectionCount),
        'X-Document-Count': String(documentCount),
      },
    })
  } catch (error) {
    console.error('Database export error:', error)
    return NextResponse.json({ error: 'Failed to export database' }, { status: 500 })
  }
}
