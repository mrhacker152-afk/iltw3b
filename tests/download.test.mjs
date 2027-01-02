import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { MongoClient, BSON } from 'mongodb'

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000'
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@iltmc.com'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123'

function loadEnvLocal() {
  const env = {}
  try {
    const text = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  } catch {}
  return env
}

const env = loadEnvLocal()
const MONGO_URL = process.env.MONGO_URL || env.MONGO_URL
const DB_NAME = process.env.DB_NAME || env.DB_NAME || 'iltmc'
const TMP_COLLECTION = 'download_test_tmp'
const MARKER = `download-test-${Date.now()}`
const UPLOAD_MARKER_NAME = 'vault/test-upload-marker.txt'
const UPLOAD_MARKER_PATH = path.join(process.cwd(), 'uploads', UPLOAD_MARKER_NAME)
const UPLOAD_MARKER_TEXT = `upload-marker-${Date.now()}`

let client
let db
let token

function readZip(buffer) {
  let eocd = -1
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  assert.ok(eocd >= 0, 'ZIP end-of-central-directory record not found')
  const entryCount = buffer.readUInt16LE(eocd + 10)
  let off = buffer.readUInt32LE(eocd + 16)
  const entries = new Map()
  for (let i = 0; i < entryCount; i++) {
    assert.equal(buffer.readUInt32LE(off), 0x02014b50, 'bad central directory record')
    const method = buffer.readUInt16LE(off + 10)
    const compressedSize = buffer.readUInt32LE(off + 20)
    const nameLen = buffer.readUInt16LE(off + 28)
    const extraLen = buffer.readUInt16LE(off + 30)
    const commentLen = buffer.readUInt16LE(off + 32)
    const localOffset = buffer.readUInt32LE(off + 42)
    const name = buffer.toString('utf8', off + 46, off + 46 + nameLen)
    const lNameLen = buffer.readUInt16LE(localOffset + 26)
    const lExtraLen = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)
    const data = method === 8 ? inflateRawSync(raw) : Buffer.from(raw)
    entries.set(name, data)
    off += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

async function dbState() {
  const names = (await db.listCollections().toArray()).map(c => c.name).sort((a, b) => a.localeCompare(b))
  const counts = {}
  let total = 0
  for (const name of names) {
    const n = await db.collection(name).countDocuments()
    counts[name] = n
    total += n
  }
  return { names, counts, total }
}

before(async () => {
  assert.ok(MONGO_URL, 'MONGO_URL must be set in .env.local or the environment')
  client = new MongoClient(MONGO_URL)
  await client.connect()
  db = client.db(DB_NAME)
  await db.collection(TMP_COLLECTION).insertOne({ marker: MARKER, createdAt: new Date() })
  mkdirSync(path.dirname(UPLOAD_MARKER_PATH), { recursive: true })
  writeFileSync(UPLOAD_MARKER_PATH, UPLOAD_MARKER_TEXT)

  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  })
  assert.equal(res.status, 200, 'admin login failed')
  const body = await res.json()
  token = body.token
  assert.ok(token, 'admin login returned no token')
})

after(async () => {
  rmSync(UPLOAD_MARKER_PATH, { force: true })
  if (db) await db.collection(TMP_COLLECTION).drop().catch(() => {})
  if (client) await client.close()
})

test('download endpoints refuse unauthenticated requests', async () => {
  for (const p of ['/api/download/package', '/api/download/database', '/api/download/deploy']) {
    const res = await fetch(`${BASE_URL}${p}`)
    assert.equal(res.status, 401, `${p} should require super admin`)
    const body = await res.json()
    assert.match(body.error, /Unauthorized/i)
  }
})

test('website ZIP includes current code and a live database snapshot', async () => {
  const state = await dbState()
  const res = await fetch(`${BASE_URL}/api/download/package`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /application\/zip/)
  assert.match(res.headers.get('content-disposition'), /attachment; filename="iltmc-website-with-database-\d{4}-\d{2}-\d{2}\.zip"/)
  assert.equal(res.headers.get('x-collection-count'), String(state.names.length))
  assert.equal(res.headers.get('x-document-count'), String(state.total))

  const entries = readZip(Buffer.from(await res.arrayBuffer()))
  assert.ok(entries.has('package.json'), 'package.json missing from ZIP')
  assert.ok(entries.has('app/admin/page.js'), 'admin page missing from ZIP')
  assert.ok(entries.has('app/api/download/package/route.js'), 'package route missing from ZIP')
  assert.ok(entries.has('.env.example'), '.env.example template missing from ZIP')
  assert.ok(!entries.has('.env.local'), '.env.local secrets leaked into ZIP')
  assert.ok(![...entries.keys()].some(n => n.startsWith('node_modules/')), 'node_modules leaked into ZIP')
  assert.ok(![...entries.keys()].some(n => n.startsWith('.next/')), '.next build output leaked into ZIP')

  assert.ok(entries.has('deploy/restore-database.mjs'), 'VPS restore script missing from ZIP')
  assert.ok(entries.has('deploy/start.sh'), 'VPS start script missing from ZIP')
  assert.ok(entries.has('deploy/iltmc.service'), 'systemd unit missing from ZIP')
  assert.ok(entries.has('VPS_DEPLOY_README.txt'), 'VPS deploy guide missing from ZIP')
  assert.equal(entries.get(`uploads/${UPLOAD_MARKER_NAME}`)?.toString('utf8'), UPLOAD_MARKER_TEXT, 'uploaded documents missing from ZIP')

  assert.ok(entries.has('database_export/README.txt'), 'database restore README missing')
  for (const name of state.names) {
    const buf = entries.get(`database_export/${name}.json`)
    assert.ok(buf, `database_export/${name}.json missing from ZIP`)
    const docs = BSON.EJSON.parse(buf.toString('utf8'), { relaxed: false })
    assert.ok(Array.isArray(docs), `${name} export is not an array`)
    assert.equal(docs.length, state.counts[name], `document count mismatch for ${name}`)
  }
  const tmpDocs = BSON.EJSON.parse(entries.get(`database_export/${TMP_COLLECTION}.json`).toString('utf8'), { relaxed: false })
  assert.equal(tmpDocs.length, 1)
  assert.equal(tmpDocs[0].marker, MARKER)
})

test('database JSON download matches the live database', async () => {
  const state = await dbState()
  const res = await fetch(`${BASE_URL}/api/download/database`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /application\/json/)
  assert.match(res.headers.get('content-disposition'), /attachment; filename="iltmc-database-\d{4}-\d{2}-\d{2}\.json"/)
  assert.equal(res.headers.get('x-collection-count'), String(state.names.length))
  assert.equal(res.headers.get('x-document-count'), String(state.total))

  const data = BSON.EJSON.parse(await res.text(), { relaxed: false })
  assert.deepEqual(Object.keys(data).sort((a, b) => a.localeCompare(b)), state.names)
  for (const name of state.names) {
    assert.equal(data[name].length, state.counts[name], `document count mismatch for ${name}`)
  }
  assert.equal(data[TMP_COLLECTION].length, 1)
  assert.equal(data[TMP_COLLECTION][0].marker, MARKER)
  assert.ok(data[TMP_COLLECTION][0]._id, 'export lost the _id field')
  assert.ok(data[TMP_COLLECTION][0].createdAt instanceof Date, 'export lost Date typing')
})

test('VPS deploy package is a complete ready-to-upload bundle', async () => {
  const state = await dbState()
  const res = await fetch(`${BASE_URL}/api/download/deploy`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /application\/zip/)
  assert.match(res.headers.get('content-disposition'), /attachment; filename="iltmc-vps-deploy-\d{4}-\d{2}-\d{2}\.zip"/)
  assert.equal(res.headers.get('x-collection-count'), String(state.names.length))
  assert.equal(res.headers.get('x-document-count'), String(state.total))
  const mode = res.headers.get('x-deploy-mode')
  assert.ok(mode === 'standalone' || mode === 'source', 'deploy mode header missing')

  const entries = readZip(Buffer.from(await res.arrayBuffer()))
  assert.ok(!entries.has('.env.local'), '.env.local secrets leaked into deploy ZIP')
  assert.ok(entries.has('.env.example'), '.env.example template missing from deploy ZIP')
  assert.ok(entries.has('deploy/restore-database.mjs'), 'restore script missing')
  assert.ok(entries.has('deploy/start.sh'), 'start script missing')
  assert.ok(entries.has('deploy/iltmc.service'), 'systemd unit missing')
  assert.ok(entries.has('VPS_DEPLOY_README.txt'), 'deploy guide missing')
  assert.equal(entries.get(`uploads/${UPLOAD_MARKER_NAME}`)?.toString('utf8'), UPLOAD_MARKER_TEXT, 'uploaded documents missing')
  assert.ok(entries.has('database_export/README.txt'), 'database README missing')
  for (const name of state.names) {
    assert.ok(entries.has(`database_export/${name}.json`), `database_export/${name}.json missing`)
  }
  if (mode === 'standalone') {
    assert.ok(entries.has('server.js'), 'standalone server.js missing')
    assert.ok([...entries.keys()].some(n => n.startsWith('.next/static/')), 'static assets missing from standalone bundle')
  } else {
    assert.ok(entries.has('package.json'), 'source package.json missing')
    assert.ok(entries.has('app/admin/page.js'), 'source app files missing')
  }
})

test('homepage uses the favicon URL saved in website content branding', async () => {
  const faviconUrl = 'https://example.com/iltmc-test-favicon-32.png'
  const col = db.collection('website_content')
  const original = await col.findOne({ key: 'main' })
  try {
    await col.updateOne({ key: 'main' }, { $set: { 'branding.favicon': faviconUrl } }, { upsert: true })
    const res = await fetch(`${BASE_URL}/`)
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.ok(html.includes(`href="${faviconUrl}"`), 'saved favicon URL is not rendered as a <link rel="icon">')
  } finally {
    if (original) {
      const { _id, ...rest } = original
      await col.replaceOne({ key: 'main' }, rest, { upsert: true })
    } else {
      await col.deleteOne({ key: 'main' })
    }
  }
})
