import { deflateRawSync } from 'zlib'
import { readdirSync, readFileSync, lstatSync } from 'fs'
import path from 'path'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function dosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980)
  return {
    time: ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((date.getSeconds() >> 1) & 31),
    date: (((year - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31),
  }
}

// Builds a standard ZIP archive in memory. Entries: [{ name, data?: Buffer, mtime?: Date }]
export function createZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8')
    const isDir = entry.name.endsWith('/')
    const raw = isDir ? Buffer.alloc(0) : Buffer.from(entry.data || Buffer.alloc(0))
    const crc = crc32(raw)
    let method = 0
    let data = raw
    if (!isDir && raw.length > 0) {
      const compressed = deflateRawSync(raw, { level: 9 })
      if (compressed.length < raw.length) { method = 8; data = compressed }
    }
    const { time, date } = dosDateTime(entry.mtime || new Date())

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    localParts.push(local, nameBuf, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x031e, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(time, 12)
    central.writeUInt16LE(date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    // Unix permission bits so unzip creates readable files (and dirs) on Linux
    const unixMode = isDir ? 0o40755 : ((entry.mode & 0o111) ? 0o100755 : 0o100644)
    central.writeUInt32LE(((unixMode << 16) | (isDir ? 0x10 : 0)) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centralParts.push(central, nameBuf)

    offset += local.length + nameBuf.length + data.length
  }

  const centralSize = centralParts.reduce((n, b) => n + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, ...centralParts, eocd])
}

// Collects all files under rootDir, skipping anything matched by exclude(relativePath, isDir)
export function collectFiles(rootDir, exclude) {
  const entries = []
  const walk = (dir, rel) => {
    let items
    try { items = readdirSync(dir) } catch { return }
    items.sort()
    for (const name of items) {
      const full = path.join(dir, name)
      const relPath = rel ? `${rel}/${name}` : name
      let stat
      try { stat = lstatSync(full) } catch { continue }
      if (stat.isSymbolicLink()) continue
      if (stat.isDirectory()) {
        if (exclude(relPath + '/', true)) continue
        walk(full, relPath)
      } else if (stat.isFile()) {
        if (exclude(relPath, false)) continue
        try {
          entries.push({ name: relPath, data: readFileSync(full), mtime: stat.mtime, mode: stat.mode })
        } catch {}
      }
    }
  }
  walk(rootDir, '')
  return entries
}
