'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Menu, X } from 'lucide-react'
import BackButton from '@/components/layout/BackButton'
import { getPublicFallbackHref } from '@/lib/navigation'
import { usePathname } from 'next/navigation'

export default function HomeHeader({ loggedIn, showBackButton = true }: { loggedIn: boolean; showBackButton?: boolean }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-line h-[72px] flex items-center">
      <div className="w-full max-w-6xl mx-auto px-6 flex items-center justify-between">
        <div className="flex items-center gap-4 min-w-0">
          {showBackButton && <BackButton fallbackHref={getPublicFallbackHref(pathname)} hiddenOn={['/']} />}
          <Link href={loggedIn ? '/dashboard' : '/'} className="font-extrabold text-xl tracking-tight text-navy">
            BAU<span className="text-orange">VERSUS</span>
          </Link>
        </div>

        {/* "So funktioniert's"/"Vorteile"/"Für Unternehmen" verweisen auf Abschnitte, die
            ausschließlich auf der Startseite existieren (src/app/page.tsx) – dieser Header wird
            aber auf allen öffentlichen Seiten wiederverwendet. Ein bloßes href="#..." würde auf
            jeder anderen Seite ins Leere laufen (kein Element mit dieser ID im DOM). Mit
            href="/#..." navigiert Next.js bei Bedarf clientseitig zur Startseite und scrollt dort
            automatisch zum passenden Abschnitt; ist man bereits auf "/", scrollt derselbe Link
            ohne Reload direkt zum Abschnitt (natives Anchor-Verhalten). */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          <Link href="/#so-funktionierts" className="hover:text-navy transition">So funktioniert&apos;s</Link>
          <Link href="/#vorteile" className="hover:text-navy transition">Für Auftraggeber</Link>
          <Link href="/#unternehmen" className="hover:text-navy transition">Für Bauunternehmen</Link>
          <Link href="/#preise" className="hover:text-navy transition">Preise</Link>
          <Link href="/branchenbuch" className="hover:text-navy transition">Branchenbuch</Link>
          <Link href="/ratgeber" className="hover:text-navy transition">Ratgeber</Link>
        </nav>

        <div className="hidden md:flex items-center gap-3">
          {loggedIn ? (
            <Link href="/dashboard" className="bg-navy hover:bg-navy-hover text-white rounded-lg px-4 py-2.5 text-sm font-semibold transition">
              Zum Dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-sm font-semibold text-slate-600 hover:text-navy transition px-2">
                Anmelden
              </Link>
              <Link href="/registrieren" className="bg-orange hover:bg-orange-hover text-white rounded-lg px-4 py-2.5 text-sm font-semibold transition">
                Registrieren
              </Link>
            </>
          )}
        </div>

        <button
          className="md:hidden text-navy"
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Menü schließen' : 'Menü öffnen'}
          aria-expanded={open}
          aria-controls="mobile-menu"
        >
          {open ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {open && (
        <div id="mobile-menu" className="md:hidden absolute top-[72px] left-0 right-0 border-t border-line px-6 py-4 flex flex-col gap-4 bg-white shadow-sm">
          <Link href="/#so-funktionierts" onClick={() => setOpen(false)} className="text-slate-700 font-medium">So funktioniert&apos;s</Link>
          <Link href="/#vorteile" onClick={() => setOpen(false)} className="text-slate-700 font-medium">Für Auftraggeber</Link>
          <Link href="/#unternehmen" onClick={() => setOpen(false)} className="text-slate-700 font-medium">Für Bauunternehmen</Link>
          <Link href="/#preise" onClick={() => setOpen(false)} className="text-slate-700 font-medium">Preise</Link>
          <Link href="/branchenbuch" onClick={() => setOpen(false)} className="text-slate-700 font-medium">Branchenbuch</Link>
          <Link href="/ratgeber" onClick={() => setOpen(false)} className="text-slate-700 font-medium">Ratgeber</Link>
          {loggedIn ? (
            <Link href="/dashboard" onClick={() => setOpen(false)} className="bg-navy text-white font-semibold py-3 rounded-lg text-sm text-center">
              Zum Dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" onClick={() => setOpen(false)} className="text-slate-700 font-semibold">Anmelden</Link>
              <Link href="/registrieren" onClick={() => setOpen(false)} className="bg-orange text-white font-semibold py-3 rounded-lg text-sm text-center">
                Registrieren
              </Link>
            </>
          )}
        </div>
      )}
    </header>
  )
}
