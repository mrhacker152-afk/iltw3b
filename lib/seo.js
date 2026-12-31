import { connectToMongo } from '@/lib/db'

export const SEO_DEFAULTS = {
  title: 'ILTMC - Intrepidus Leones Tripura Motorcycle Club',
  description: 'Elite motorcycle club based in Tripura, India. Est. 2013. Brotherhood, Freedom, Respect.',
  keywords: 'motorcycle club, Tripura, ILTMC, bikers, riding club, India',
  ogImage: '', analyticsId: '', facebookPixel: '',
  googleVerification: '', bingVerification: '', yandexVerification: '', pinterestVerification: '',
  headScripts: '', bodyScripts: ''
}

// Reads the SEO settings saved in the admin panel (falls back to defaults)
export async function getSeoSettings() {
  try {
    const db = await connectToMongo()
    const saved = await db.collection('seo_settings').findOne({ key: 'global' })
    const merged = { ...SEO_DEFAULTS }
    if (saved) for (const k of Object.keys(SEO_DEFAULTS)) if (typeof saved[k] === 'string' && saved[k].trim() !== '') merged[k] = saved[k].trim()
    // scripts/ids can be intentionally emptied by the admin
    if (saved) for (const k of ['ogImage', 'analyticsId', 'facebookPixel', 'googleVerification', 'bingVerification', 'yandexVerification', 'pinterestVerification', 'headScripts', 'bodyScripts']) {
      if (typeof saved[k] === 'string') merged[k] = saved[k].trim()
    }
    return merged
  } catch (e) {
    return { ...SEO_DEFAULTS }
  }
}

const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
function parseAttrs(str) {
  const out = {}
  let m
  attrRe.lastIndex = 0
  while ((m = attrRe.exec(str))) out[m[1]] = m[2] ?? m[3] ?? m[4] ?? true
  return out
}

// Turns an admin-pasted snippet into safe-to-render pieces: <script>, <meta>, <link>
export function parseSnippet(html) {
  const scripts = [], metas = [], links = []
  const text = String(html || '')
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  let m
  while ((m = scriptRe.exec(text))) {
    const a = parseAttrs(m[1])
    scripts.push({ src: typeof a.src === 'string' ? a.src : '', async: !!a.async, defer: !!a.defer, type: typeof a.type === 'string' ? a.type : '', code: m[2] })
  }
  const rest = text.replace(scriptRe, '')
  const tagRe = /<(meta|link)\b([^>]*?)\/?>/gi
  while ((m = tagRe.exec(rest))) {
    const a = parseAttrs(m[2])
    const clean = {}
    for (const [k, v] of Object.entries(a)) if (/^[a-z-]+$/i.test(k) && !/^on/i.test(k)) clean[k === 'class' ? 'className' : k === 'http-equiv' ? 'httpEquiv' : k === 'charset' ? 'charSet' : k] = v === true ? '' : v
    ;(m[1].toLowerCase() === 'meta' ? metas : links).push(clean)
  }
  return { scripts, metas, links }
}
