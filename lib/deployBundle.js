import path from 'path'
import { existsSync, readFileSync } from 'fs'
import { collectFiles } from '@/lib/zip'

const ENV_TEMPLATE_RE = /^\.env\.(example|sample|template)$/

const SOURCE_EXCLUDED_DIRS = new Set([
  'node_modules', '.git', '.next', '.mlai', '.emergent', 'dump',
  'test_reports', 'memory', 'iltmc_full_package', 'database_export', 'tests',
  '.idea', '.vscode', 'coverage', 'out',
])

const SOURCE_EXCLUDED_FILES = new Set([
  '.gitconfig', '.env', '.env.local', '.env.production', '.env.development', '.env.production.local',
  'public/__test_session.html', 'test_result.md',
])

// Shared filter for website source: keeps code, skips secrets, build output and test artifacts.
export function shouldExcludeSource(relPath, isDir) {
  const clean = relPath.replace(/\/$/, '')
  const top = clean.split('/')[0]
  if (isDir) {
    if (SOURCE_EXCLUDED_DIRS.has(top)) return true
    return false
  }
  if (SOURCE_EXCLUDED_FILES.has(clean)) return true
  if (/\.(log|tar\.gz|tgz|zip)$/i.test(clean)) return true
  if (clean.startsWith('backend_test') && clean.endsWith('.py')) return true
  // Hide real environment files (they hold secrets); keep shareable templates.
  if (ENV_TEMPLATE_RE.test(path.basename(clean))) return false
  if (/^\.env(\..+)?$/.test(path.basename(clean))) return true
  return false
}

export function buildEnvTemplate(appDir) {
  const keys = new Set()
  for (const envFile of ['.env.local', '.env']) {
    const envPath = path.join(appDir, envFile)
    if (!existsSync(envPath)) continue
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const key = line.match(/^\s*([A-Z0-9_]+)\s*=/)?.[1]
      if (key) keys.add(key)
    }
  }
  if (!keys.has('UPLOAD_DIR')) keys.add('UPLOAD_DIR')
  return `# Copy to .env.local and fill in your own values (never commit this file)\n${[...keys].map(k => `${k}=`).join('\n')}\n`
}

// Everything under uploads/ (document vault, badges) so documents survive a move to a new server.
export function collectUploadEntries(appDir, uploadRoot) {
  const root = uploadRoot || path.join(appDir, 'uploads')
  if (!existsSync(root)) return []
  return collectFiles(root, () => false).map(e => ({ ...e, name: `uploads/${e.name}` }))
}

export function deployScriptEntries() {
  const mtime = new Date()
  return [
    {
      name: 'deploy/restore-database.mjs',
      mtime,
      data: Buffer.from(RESTORE_SCRIPT, 'utf8'),
    },
    {
      name: 'deploy/start.sh',
      mtime,
      data: Buffer.from(START_SCRIPT, 'utf8'),
    },
    {
      name: 'deploy/iltmc.service',
      mtime,
      data: Buffer.from(SYSTEMD_UNIT, 'utf8'),
    },
    {
      name: 'VPS_DEPLOY_README.txt',
      mtime,
      data: Buffer.from(VPS_README, 'utf8'),
    },
  ]
}

const RESTORE_SCRIPT = `#!/usr/bin/env node
// Restores database_export/*.json into MongoDB.
// Usage: node deploy/restore-database.mjs [--skip-backup]
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MongoClient, BSON } from 'mongodb'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const skipBackup = process.argv.includes('--skip-backup')

function loadEnv() {
  for (const f of ['.env.local', '.env']) {
    const p = path.join(root, f)
    if (!existsSync(p)) continue
    for (const line of readFileSync(p, 'utf8').split(/\\r?\\n/)) {
      const m = line.match(/^\\s*([A-Z0-9_]+)\\s*=\\s*(.*)\\s*$/)
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}
loadEnv()

const MONGO_URL = process.env.MONGO_URL
const DB_NAME = process.env.DB_NAME || 'iltmc'
const exportDir = path.join(root, 'database_export')
if (!MONGO_URL) { console.error('MONGO_URL is not set (add it to .env.local)'); process.exit(1) }
if (!existsSync(exportDir)) { console.error('database_export/ folder not found'); process.exit(1) }

const files = readdirSync(exportDir).filter(f => f.endsWith('.json')).sort()
const client = new MongoClient(MONGO_URL)
await client.connect()
const db = client.db(DB_NAME)

if (!skipBackup) {
  const existing = (await db.listCollections().toArray()).map(c => c.name)
  let total = 0
  const backup = {}
  for (const name of existing) {
    const docs = await db.collection(name).find({}).toArray()
    if (docs.length) { backup[name] = docs; total += docs.length }
  }
  if (total > 0) {
    const dir = path.join(root, \`pre-restore-backup-\${new Date().toISOString().replace(/[:.]/g, '-')}\`)
    mkdirSync(dir, { recursive: true })
    for (const [name, docs] of Object.entries(backup)) {
      writeFileSync(path.join(dir, \`\${name}.json\`), BSON.EJSON.stringify(docs, undefined, 2, { relaxed: false }))
    }
    console.log(\`Backed up \${total} existing documents to \${path.basename(dir)}/\`)
  }
}

for (const file of files) {
  const name = file.replace(/\\.json$/, '')
  const docs = BSON.EJSON.parse(readFileSync(path.join(exportDir, file), 'utf8'), { relaxed: false })
  if (!Array.isArray(docs)) { console.warn(\`Skipping \${file}: not an array\`); continue }
  const col = db.collection(name)
  await col.deleteMany({})
  for (let i = 0; i < docs.length; i += 500) {
    if (docs.slice(i, i + 500).length) await col.insertMany(docs.slice(i, i + 500), { ordered: true })
  }
  console.log(\`Restored \${name}: \${docs.length} documents\`)
}
await client.close()
console.log('Database restore complete.')
`

const START_SCRIPT = `#!/usr/bin/env bash
# Starts the ILTMC website. Works for both the ready-to-run bundle (server.js) and the source bundle.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env.local ]; then
  set -a; . ./.env.local; set +a
fi
export NODE_ENV=production
export PORT="\${PORT:-3000}"
export HOSTNAME="\${HOSTNAME:-0.0.0.0}"

if [ -f server.js ] && [ -d .next ]; then
  exec node server.js
fi

if [ ! -d node_modules ]; then npm ci; fi
npm run build
exec ./node_modules/.bin/next start -H 0.0.0.0 -p "$PORT"
`

const SYSTEMD_UNIT = `[Unit]
Description=ILTMC website (Next.js)
After=network.target

[Service]
Type=simple
WorkingDirectory=/var/www/iltmc
EnvironmentFile=-/var/www/iltmc/.env.local
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=HOSTNAME=0.0.0.0
ExecStart=/usr/bin/bash /var/www/iltmc/deploy/start.sh
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
`

const VPS_README = `ILTMC -> VPS deployment guide
================================

This ZIP is a complete snapshot taken from the live site: the website code,
the live database (database_export/*.json), uploaded documents (uploads/),
an .env.example template and the scripts below.

QUICK START (Ubuntu/Debian VPS with Node.js 20+, MongoDB and nginx)
-------------------------------------------------------------------
1. Upload and unzip into /var/www/iltmc:
     sudo mkdir -p /var/www/iltmc && cd /var/www/iltmc
     sudo unzip iltmc-vps-deploy-YYYY-MM-DD.zip
2. Create the env file from the template and fill in real values:
     cp .env.example .env.local
     nano .env.local        # MONGO_URL, DB_NAME, JWT_SECRET, UPLOAD_DIR
   Keep your uploaded documents OUTSIDE the code folder so future code
   uploads never delete them:
     sudo mkdir -p /var/www/iltmc-uploads
     sudo cp -r uploads/. /var/www/iltmc-uploads/
     # set UPLOAD_DIR=/var/www/iltmc-uploads in .env.local
3. Restore the database (it first saves a backup of any existing data in
   pre-restore-backup-<timestamp>/):
     node deploy/restore-database.mjs
4. Start the site:
     bash deploy/start.sh
   or install it as a service (starts automatically, restarts on crash):
     sudo cp deploy/iltmc.service /etc/systemd/system/
     sudo systemctl daemon-reload && sudo systemctl enable --now iltmc
5. Put nginx in front of port 3000 (reverse proxy) and point your domain at
   the server. Open http://your-domain to check it loads.

IF THIS ZIP HAS NO server.js (source bundle)
--------------------------------------------
It contains the full source code instead of a pre-built server. Step 4's
start script runs "npm ci" and "npm run build" first automatically, or do it
yourself:
     npm ci && npm run build
     npm start

KEEPING THE SITE SAFE
---------------------
- The restore script backs up existing database data before replacing it.
- Back up daily: run "npm run backup" or download the Website + Database ZIP
  from Admin -> Backups & Downloads on a schedule.
- Never change UPLOAD_DIR to a path inside the code folder that gets replaced.
- Keep .env.local private; it is not included in any download.
`

export { ENV_TEMPLATE_RE }
