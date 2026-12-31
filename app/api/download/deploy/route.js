import { NextResponse } from 'next/server'
import path from 'path'
import { existsSync, readFileSync } from 'fs'
import { requireSuperAdmin } from '@/lib/auth'
import { createZip, collectFiles } from '@/lib/zip'
import { exportDatabase, stringifyEJSON } from '@/lib/db'
import { buildEnvTemplate, collectUploadEntries, deployScriptEntries, shouldExcludeSource, ENV_TEMPLATE_RE } from '@/lib/deployBundle'

export const dynamic = 'force-dynamic'

function databaseEntries(data, collectionCount, documentCount) {
  const entries = Object.entries(data).map(([name, docs]) => ({
    name: `database_export/${name}.json`,
    data: Buffer.from(stringifyEJSON(docs), 'utf8'),
    mtime: new Date(),
  }))
  entries.unshift({
    name: 'database_export/README.txt',
    data: Buffer.from(
      `Database snapshot exported when this deploy package was generated.\n` +
      `Collections: ${collectionCount}, documents: ${documentCount}.\n\n` +
      'Restore on the server (after setting MONGO_URL in .env.local):\n' +
      '  node deploy/restore-database.mjs\n' +
      'It backs up any existing data first, then replaces each collection.\n',
      'utf8'
    ),
    mtime: new Date(),
  })
  return entries
}

function standaloneExclude(relPath, isDir) {
  const clean = relPath.replace(/\/$/, '')
  if (isDir && clean === '.next/cache') return true
  if (!isDir && /^\.env(\..+)?$/.test(path.basename(clean)) && !ENV_TEMPLATE_RE.test(path.basename(clean))) return true
  if (!isDir && /\.(log|zip|tgz|tar\.gz)$/i.test(clean)) return true
  return false
}

function deployedExclude(relPath, isDir) {
  const clean = relPath.replace(/\/$/, '')
  const top = clean.split('/')[0]
  if (isDir && ['database_export', 'uploads', '.git', '.mlai'].includes(top)) return true
  if (isDir && top.startsWith('pre-restore-backup-')) return true
  if (!isDir && /^\.env(\..+)?$/.test(path.basename(clean)) && !ENV_TEMPLATE_RE.test(path.basename(clean))) return true
  if (!isDir && /\.(log|zip|tgz|tar\.gz)$/i.test(clean)) return true
  return false
}

// Ready-to-run VPS package: built standalone server (when the site has been built),
// live database snapshot, uploaded documents, launch scripts and a deployment guide.
export async function GET(request) {
  if (!requireSuperAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized: super admin login required or download link expired' }, { status: 401 })
  }
  try {
    const appDir = process.cwd()
    const standaloneDir = path.join(appDir, '.next', 'standalone')
    const hasStandalone = existsSync(path.join(standaloneDir, 'server.js'))
    const runningStandalone = existsSync(path.join(appDir, 'server.js')) && existsSync(path.join(appDir, '.next'))

    const codeEntries = hasStandalone
      ? collectFiles(standaloneDir, standaloneExclude)
      : runningStandalone
        ? collectFiles(appDir, deployedExclude)
        : collectFiles(appDir, shouldExcludeSource)

    const entries = [...codeEntries]

    if (hasStandalone) {
      // Next.js does not copy static assets into the standalone folder; add them where server.js expects them.
      for (const e of collectFiles(path.join(appDir, '.next', 'static'), () => false)) {
        entries.push({ ...e, name: `.next/static/${e.name}` })
      }
      for (const e of collectFiles(path.join(appDir, 'public'), () => false)) {
        if (e.name === '__test_session.html') continue
        entries.push({ ...e, name: `public/${e.name}` })
      }
    }

    const hasEnvTemplate = entries.some(e => ENV_TEMPLATE_RE.test(path.basename(e.name)))
    if (!hasEnvTemplate) {
      entries.push({ name: '.env.example', data: Buffer.from(buildEnvTemplate(appDir), 'utf8') })
    }

    const { data, collectionCount, documentCount } = await exportDatabase()
    entries.push(...collectUploadEntries(appDir), ...deployScriptEntries(), ...databaseEntries(data, collectionCount, documentCount))

    const buffer = createZip(entries)
    const stamp = new Date().toISOString().slice(0, 10)

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="iltmc-vps-deploy-${stamp}.zip"`,
        'Content-Length': buffer.length.toString(),
        'X-Deploy-Mode': (hasStandalone || runningStandalone) ? 'standalone' : 'source',
        'X-Collection-Count': String(collectionCount),
        'X-Document-Count': String(documentCount),
      },
    })
  } catch (error) {
    console.error('Deploy bundle error:', error)
    return NextResponse.json({ error: 'Failed to create deploy package' }, { status: 500 })
  }
}
