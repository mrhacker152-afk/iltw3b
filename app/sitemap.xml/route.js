import { MongoClient } from 'mongodb'

let client
let db

async function connectToMongo() {
  if (!client) {
    client = new MongoClient(process.env.MONGO_URL)
    await client.connect()
    db = client.db(process.env.DB_NAME || 'iltmc')
  }
  return db
}

export const dynamic = 'force-dynamic'

export async function GET() {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://iltmc.com'
  
  try {
    const database = await connectToMongo()
    
    const members = await database.collection('members').find({ status: { $in: ['active', 'veteran'] } }).project({ id: 1, updatedAt: 1, createdAt: 1 }).toArray()
    const currentDate = new Date().toISOString().split('T')[0]
    const esc = (u) => String(u).replace(/&/g, '&amp;').replace(/</g, '&lt;')

    // Real pages only (no #anchors - those are not separate URLs)
    const staticPages = [
      { url: '/', priority: '1.0', changefreq: 'weekly' },
      { url: '/members', priority: '0.8', changefreq: 'weekly' },
      { url: '/leaderboard', priority: '0.8', changefreq: 'daily' },
    ]

    let sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
`
    for (const page of staticPages) {
      sitemap += `  <url>
    <loc>${esc(baseUrl + page.url)}</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
  </url>
`
    }
    for (const m of members) {
      const lastmod = new Date(m.updatedAt || m.createdAt || Date.now()).toISOString().split('T')[0]
      sitemap += `  <url>
    <loc>${esc(`${baseUrl}/profile/${m.id}`)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>
`
    }
    sitemap += `</urlset>`

    return new Response(sitemap, {
      headers: {
        'Content-Type': 'application/xml',
        'Cache-Control': 'public, max-age=300'
      }
    })
  } catch (error) {
    console.error('Sitemap generation error:', error)
    
    // Return basic sitemap on error
    const basicSitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`
    
    return new Response(basicSitemap, {
      headers: {
        'Content-Type': 'application/xml'
      }
    })
  }
}
