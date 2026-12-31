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
    const seo = await database.collection('seo_settings').findOne({ key: 'global' })
    
    let robotsTxt = seo?.robotsTxt || `# ILTMC - Intrepidus Leones Tripura Motorcycle Club
# robots.txt

User-agent: *
Allow: /

# Disallow admin pages
Disallow: /admin
Disallow: /api/admin

# Sitemap
Sitemap: ${baseUrl}/sitemap.xml`
    
    // Sitemap must be an absolute URL
    robotsTxt = robotsTxt.replace(/^Sitemap:\s*\/(\S*)\s*$/gim, `Sitemap: ${baseUrl}/$1`)
    if (!/^Sitemap:\s*https?:\/\//im.test(robotsTxt)) {
      robotsTxt += `\n\nSitemap: ${baseUrl}/sitemap.xml`
    }
    // Private areas are never meant for search engines
    for (const path of ['/admin', '/member', '/api']) {
      if (!new RegExp(`^Disallow:\\s*${path}\\s*$`, 'im').test(robotsTxt)) {
        robotsTxt = robotsTxt.replace(/^(User-agent:.*)$/im, `$1\nDisallow: ${path}`)
      }
    }
    
    return new Response(robotsTxt, {
      headers: {
        'Content-Type': 'text/plain',
        'Cache-Control': 'public, max-age=300'
      }
    })
  } catch (error) {
    console.error('Robots.txt generation error:', error)
    
    const defaultRobots = `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/admin

Sitemap: ${baseUrl}/sitemap.xml`
    
    return new Response(defaultRobots, {
      headers: {
        'Content-Type': 'text/plain'
      }
    })
  }
}
