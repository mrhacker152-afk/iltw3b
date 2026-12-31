import { KmBoard, PointsBoard, Spotlight } from '@/components/LeaderboardPanels'

const LOGO_URL = 'https://customer-assets.emergentagent.com/job_9bab05d4-0d45-4f8d-a396-cf0659408542/artifacts/lv5k959m_Ilt%20logo.png'

export const metadata = {
  title: 'Leaderboard | ILTMC',
  description: 'Top riders of Intrepidus Leones Tripura Motorcycle Club by kilometers and rank points.',
}

export default function LeaderboardPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <header className="border-b border-zinc-800 bg-zinc-950/80 backdrop-blur sticky top-0 z-30">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <a href="/" className="flex items-center gap-3">
            <img src={LOGO_URL} alt="ILTMC" className="h-10 w-10 object-contain" />
            <span className="font-bold tracking-wider" style={{ fontFamily: 'Oswald, sans-serif' }}>ILTMC</span>
          </a>
          <nav className="flex items-center gap-1 sm:gap-3 text-sm text-gray-300">
            <a href="/" className="px-2 py-1 hover:text-red-500">Home</a>
            <a href="/members" className="px-2 py-1 hover:text-red-500">Members</a>
            <a href="/member" className="px-2 py-1 hover:text-red-500">Member Login</a>
          </nav>
        </div>
      </header>

      <main className="container mx-auto px-4 py-10 max-w-6xl">
        <div className="text-center mb-10">
          <p className="text-red-500 text-sm tracking-widest mb-2">ROAD WARRIORS</p>
          <h1 className="text-4xl md:text-5xl font-bold" style={{ fontFamily: 'Oswald, sans-serif' }}>
            CLUB <span className="text-red-500">LEADERBOARD</span>
          </h1>
          <p className="text-gray-400 mt-3">The riders who cover the most distance and earn the most rank points</p>
        </div>
        <Spotlight />
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <KmBoard limit={50} />
          <PointsBoard limit={50} />
        </div>
      </main>
    </div>
  )
}
