#!/usr/bin/env node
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
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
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
    const dir = path.join(root, `pre-restore-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`)
    mkdirSync(dir, { recursive: true })
    for (const [name, docs] of Object.entries(backup)) {
      writeFileSync(path.join(dir, `${name}.json`), BSON.EJSON.stringify(docs, undefined, 2, { relaxed: false }))
    }
    console.log(`Backed up ${total} existing documents to ${path.basename(dir)}/`)
  }
}

for (const file of files) {
  const name = file.replace(/\.json$/, '')
  const docs = BSON.EJSON.parse(readFileSync(path.join(exportDir, file), 'utf8'), { relaxed: false })
  if (!Array.isArray(docs)) { console.warn(`Skipping ${file}: not an array`); continue }
  const col = db.collection(name)
  await col.deleteMany({})
  for (let i = 0; i < docs.length; i += 500) {
    if (docs.slice(i, i + 500).length) await col.insertMany(docs.slice(i, i + 500), { ordered: true })
  }
  console.log(`Restored ${name}: ${docs.length} documents`)
}
await client.close()
console.log('Database restore complete.')
