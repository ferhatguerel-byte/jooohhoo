import Link from 'next/link'

/**
 * Phase 4.1 – zentraler Footer für alle öffentlichen (nicht-authentifizierten) Seiten. Vorher
 * existierte dieser Footer nur inline auf der Startseite (`src/app/page.tsx`), auf jeder anderen
 * öffentlichen Seite (Branchenbuch, Firma, Handwerker, Nachunternehmer, Leistungen, Baukosten,
 * Ratgeber, Login, Registrieren, Passwort-Reset, Impressum/Datenschutz/AGB selbst) fehlten die
 * Pflichtlinks zu Impressum/Datenschutz/AGB vollständig (Phase-4.0-Audit-Fund).
 *
 * Bewusst NICHT im Root-Layout (`src/app/layout.tsx`) eingebunden: `/dashboard/*` hat ein eigenes,
 * App-artiges Layout (`src/app/dashboard/layout.tsx`, eigener Header/Nav, kein Footer-Slot
 * vorgesehen) – ein zusätzlicher, andersfarbiger Marketing-Footer dort würde optisch/strukturell
 * nicht zum bestehenden Dashboard-Layout passen. Stattdessen wird dieser Footer gezielt auf jeder
 * öffentlichen Seite eingebunden (siehe deren jeweilige page.tsx/Komponente).
 *
 * "Kontakt" verlinkt auf die einzige tatsächlich vorhandene öffentliche Kontaktmöglichkeit
 * (mailto, dieselbe Adresse wie im Organization-JSON-LD in src/app/layout.tsx) – es gibt aktuell
 * keine eigene /kontakt-Seite im Repository, ein Link dorthin wäre daher eine tote URL.
 *
 * Phase UI-REDESIGN 1.0 – rein optische Überarbeitung (Navy-Hintergrund, Spalten). Exakt dieselben
 * Links/Ziele wie zuvor, keine neue Route hinzugefügt oder entfernt. Dieser Footer wird auch von
 * Login/Registrieren/Passwort-Reset eingebunden (außerhalb des Redesign-Scopes) – das ist eine
 * bewusst in Kauf genommene Nebenwirkung der gemeinsamen Komponente, siehe Bericht.
 */
export default function SiteFooter() {
  return (
    <footer className="bg-navy text-slate-300">
      <div className="max-w-6xl mx-auto px-6 py-14 grid gap-10 sm:grid-cols-2 md:grid-cols-4">
        <div className="md:col-span-1">
          <div className="font-extrabold text-xl tracking-tight text-white mb-3">
            BAU<span className="text-orange">VERSUS</span>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed">
            Die Plattform für strukturierte Bauprojekte und vergleichbare Angebote.
          </p>
        </div>

        <div>
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-3">Plattform</div>
          <ul className="space-y-2 text-sm">
            <li><Link href="/handwerker" className="hover:text-white transition">Handwerker</Link></li>
            <li><Link href="/nachunternehmer" className="hover:text-white transition">Nachunternehmer</Link></li>
            <li><Link href="/branchenbuch" className="hover:text-white transition">Branchenbuch</Link></li>
          </ul>
        </div>

        <div>
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-3">Ressourcen</div>
          <ul className="space-y-2 text-sm">
            <li><Link href="/baukosten" className="hover:text-white transition">Baukosten</Link></li>
            <li><Link href="/ratgeber" className="hover:text-white transition">Ratgeber</Link></li>
            <li><a href="mailto:kontakt@bauversus.de" className="hover:text-white transition">Kontakt</a></li>
          </ul>
        </div>

        <div>
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-3">Rechtliches</div>
          <ul className="space-y-2 text-sm">
            <li><Link href="/impressum" className="hover:text-white transition">Impressum</Link></li>
            <li><Link href="/datenschutz" className="hover:text-white transition">Datenschutz</Link></li>
            <li><Link href="/agb" className="hover:text-white transition">AGB</Link></li>
            <li><Link href="/widerruf" className="hover:text-white transition">Widerruf</Link></li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-6xl mx-auto px-6 py-5 text-xs text-slate-400">
          © {new Date().getFullYear()} BAUVERSUS – eine Marke der GGV BAU GmbH.
        </div>
      </div>
    </footer>
  )
}
