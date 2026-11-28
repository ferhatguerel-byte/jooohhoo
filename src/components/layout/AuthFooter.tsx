import Link from 'next/link'

/**
 * Phase UI-REDESIGN 1.1 – unveränderter Footer in der Optik VOR dem Redesign (Phase
 * UI-REDESIGN 1.0), ausschließlich für Login, Registrierung und Passwort-Reset. `SiteFooter.tsx`
 * wurde für die öffentlichen Marketing-/SEO-Seiten neu gestaltet (Navy-Hintergrund) – diese drei
 * Auth-Seiten sind laut Freigabe ausdrücklich NICHT Teil des Redesigns und sollen ihr bisheriges
 * Erscheinungsbild behalten. Identischer Linksatz, identische Ziele wie zuvor – rein kosmetisch
 * aus `SiteFooter.tsx` vor Phase 1.0 übernommen, keine neue Logik.
 */
export default function AuthFooter() {
  return (
    <footer className="px-6 py-8 flex flex-col sm:flex-row justify-between items-center gap-3 text-sm text-slate-500 max-w-6xl mx-auto">
      <div>© {new Date().getFullYear()} BAUVERSUS – eine Marke der GGV BAU GmbH.</div>
      <div className="flex gap-4 flex-wrap justify-center">
        <Link href="/handwerker" className="hover:text-[#17202a]">Handwerker</Link>
        <Link href="/nachunternehmer" className="hover:text-[#17202a]">Nachunternehmer</Link>
        <Link href="/baukosten" className="hover:text-[#17202a]">Baukosten</Link>
        <Link href="/branchenbuch" className="hover:text-[#17202a]">Branchenbuch</Link>
        <Link href="/ratgeber" className="hover:text-[#17202a]">Ratgeber</Link>
        <a href="mailto:kontakt@bauversus.de" className="hover:text-[#17202a]">Kontakt</a>
        <Link href="/impressum" className="hover:text-[#17202a]">Impressum</Link>
        <Link href="/datenschutz" className="hover:text-[#17202a]">Datenschutz</Link>
        <Link href="/agb" className="hover:text-[#17202a]">AGB</Link>
        <Link href="/widerruf" className="hover:text-[#17202a]">Widerruf</Link>
      </div>
    </footer>
  )
}
