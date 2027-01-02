import './globals.css'
import NoCacheFetch from '@/components/NoCacheFetch'
import ImageFallback from '@/components/ImageFallback'
import RegisterServiceWorker from '@/components/RegisterServiceWorker'
import { Toaster } from '@/components/ui/sonner'
import { getSeoSettings, parseSnippet } from '@/lib/seo'
import { connectToMongo } from '@/lib/db'

// Always read the latest SEO settings saved in the admin panel
export const dynamic = 'force-dynamic'

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#09090b',
}

async function getBrandingFavicon() {
  try {
    const db = await connectToMongo()
    const doc = await db.collection('website_content').findOne({ key: 'main' })
    const favicon = doc?.branding?.favicon
    return typeof favicon === 'string' ? favicon.trim() : ''
  } catch (e) {
    return ''
  }
}

export async function generateMetadata() {
  const [seo, favicon] = await Promise.all([getSeoSettings(), getBrandingFavicon()])
  const base = process.env.NEXT_PUBLIC_BASE_URL
  const images = seo.ogImage ? [seo.ogImage] : undefined
  const other = {}
  if (seo.bingVerification) other['msvalidate.01'] = seo.bingVerification
  if (seo.pinterestVerification) other['p:domain_verify'] = seo.pinterestVerification
  const verification = {}
  if (seo.googleVerification) verification.google = seo.googleVerification
  if (seo.yandexVerification) verification.yandex = seo.yandexVerification
  if (Object.keys(other).length) verification.other = other

  return {
    ...(base ? { metadataBase: new URL(base) } : {}),
    title: seo.title,
    description: seo.description,
    keywords: seo.keywords,
    alternates: { canonical: '/' },
    manifest: '/manifest.webmanifest',
    appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'ILTMC' },
    icons: {
      icon: [
        ...(favicon ? [{ url: favicon }] : []),
        { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    },
    openGraph: { title: seo.title, description: seo.description, type: 'website', siteName: 'ILTMC', images },
    twitter: { card: seo.ogImage ? 'summary_large_image' : 'summary', title: seo.title, description: seo.description, images },
    ...(Object.keys(verification).length ? { verification } : {}),
  }
}

function SnippetScripts({ scripts, keyPrefix }) {
  return scripts.map((s, i) =>
    s.src ? (
      <script key={`${keyPrefix}${i}`} src={s.src} async={s.async} defer={s.defer} {...(s.type ? { type: s.type } : {})} />
    ) : (
      <script key={`${keyPrefix}${i}`} {...(s.type ? { type: s.type } : {})} dangerouslySetInnerHTML={{ __html: s.code }} />
    )
  )
}

export default async function RootLayout({ children }) {
  const seo = await getSeoSettings()
  const head = parseSnippet(seo.headScripts)
  const body = parseSnippet(seo.bodyScripts)
  const gaId = /^(G|AW|UA|GT)-[A-Z0-9-]{4,}$/i.test(seo.analyticsId) ? seo.analyticsId : ''
  const pixelId = /^\d{5,20}$/.test(seo.facebookPixel) ? seo.facebookPixel : ''

  return (
    <html lang="en" className="dark">
      <head>
        {gaId && <script async src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} />}
        {gaId && (
          <script dangerouslySetInnerHTML={{ __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaId}');` }} />
        )}
        {pixelId && (
          <script dangerouslySetInnerHTML={{ __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');` }} />
        )}
        {head.metas.map((m, i) => <meta key={`hm${i}`} {...m} />)}
        {head.links.map((l, i) => <link key={`hl${i}`} {...l} />)}
        <SnippetScripts scripts={head.scripts} keyPrefix="hs" />
      </head>
      <body className="antialiased">
        <NoCacheFetch />
        <ImageFallback />
        <RegisterServiceWorker />
        {children}
        <Toaster position="top-right" theme="dark" richColors />
        <SnippetScripts scripts={body.scripts} keyPrefix="bs" />
      </body>
    </html>
  )
}
