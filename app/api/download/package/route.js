import { NextResponse } from 'next/server'
import path from 'path'
import { requireSuperAdmin } from '@/lib/auth'
import { createZip, collectFiles } from '@/lib/zip'
import { exportDatabase, stringifyEJSON } from '@/lib/db'
import { buildEnvTemplate, collectUploadEntries, deployScriptEntries, shouldExcludeSource, ENV_TEMPLATE_RE } from '@/lib/deployBundle'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  if (!requireSuperAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized: super admin login required or download link expired' }, { status: 401 })
  }
  try {
    const appDir = process.cwd()
    const files = collectFiles(appDir, shouldExcludeSource)

    // Fresh snapshot of the live database, bundled as database_export/<collection>.json
    const { data, collectionCount, documentCount } = await exportDatabase()
    const dbEntries = Object.entries(data).map(([name, docs]) => ({
      name: `database_export/${name}.json`,
      data: Buffer.from(stringifyEJSON(docs), 'utf8'),
      mtime: new Date(),
    }))
    dbEntries.unshift({
      name: 'database_export/README.txt',
      data: Buffer.from(
        'Database snapshot exported from the live ILTMC database when this ZIP was generated.\n' +
        'Each file is an Extended JSON (EJSON) array, one per collection.\n\n' +
        'Restore (run inside the extracted folder, after setting MONGO_URL in .env.local):\n' +
        '  node deploy/restore-database.mjs\n' +
        'The script saves a backup of any existing data first, then replaces each collection.\n\n' +
        'Manual alternative:\n' +
        '  for f in database_export/*.json; do n=$(basename "$f" .json); [ "$n" = "README" ] || mongoimport --db iltmc --collection "$n" --jsonArray --file "$f"; done\n',
        'utf8'
      ),
      mtime: new Date(),
    })

    const entries = [...files, ...collectUploadEntries(appDir), ...deployScriptEntries(), ...dbEntries]
    // If the project has no env template of its own, build one from the local env keys (names only, never values).
    const hasEnvTemplate = files.some(e => ENV_TEMPLATE_RE.test(path.basename(e.name)))
    if (!hasEnvTemplate) {
      entries.unshift({ name: '.env.example', data: Buffer.from(buildEnvTemplate(appDir), 'utf8') })
    }

    const buffer = createZip(entries)
    const stamp = new Date().toISOString().slice(0, 10)

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="iltmc-website-with-database-${stamp}.zip"`,
        'Content-Length': buffer.length.toString(),
        'X-Collection-Count': String(collectionCount),
        'X-Document-Count': String(documentCount),
      },
    })
  } catch (error) {
    console.error('Website download error:', error)
    return NextResponse.json({ error: 'Failed to create website download' }, { status: 500 })
  }
}
