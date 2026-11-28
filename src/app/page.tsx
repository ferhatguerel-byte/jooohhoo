import Link from 'next/link'
import {
  CheckCircle,
  ShieldCheck,
  Sparkles,
  FileText,
  Wrench,
  BadgeCheck,
} from 'lucide-react'
import { TIERS, TIER_ORDER } from '@/lib/tiers'
import { getActiveGewerkeSeo } from '@/lib/seo/gewerke-seo'
import { getActiveCities } from '@/lib/seo/cities'
import { getCurrentUser } from '@/lib/current-user'
import TrackedCtaLink from '@/components/seo/TrackedCtaLink'
import SiteFooter from '@/components/layout/SiteFooter'
import HomeHeader from './HomeHeader'

const STEPS = [
  {
    n: '01',
    title: 'Projekt beschreiben',
    desc: 'Beschreibe dein Vorhaben in normaler Sprache. Unsere KI erstellt daraus automatisch ein strukturiertes Leistungsverzeichnis.',
  },
  {
    n: '02',
    title: 'Passende Anbieter',
    desc: 'Geprüfte Handwerksbetriebe mit passendem Gewerk, Region und Kapazität erhalten deinen Auftrag.',
  },
  {
    n: '03',
    title: 'Angebote vergleichen',
    desc: 'Alle Angebote beziehen sich auf denselben Leistungsumfang – Position für Position direkt vergleichbar.',
  },
]

const COMPARE_ROWS = [
  { label: 'Abrechnung', bc: 'Festes Abo, unbegrenzt Aufträge', leads: 'Bezahlung pro einzelnem Kontakt' },
  { label: 'Kontakt exklusiv?', bc: 'Ja, kein Weiterverkauf', leads: 'Oft an mehrere Betriebe gleichzeitig verkauft' },
  { label: 'Angebote direkt vergleichbar', bc: 'Ja', leads: 'Nein' },
  { label: 'KI-Leistungsverzeichnis', bc: 'Ja', leads: 'Nein' },
  { label: 'Festpreis-Kennzeichnung', bc: 'Ja', leads: 'Nein' },
  { label: 'Geprüfte Betriebe', bc: 'Ja', leads: 'Teilweise' },
]

const VORTEILE = [
  { icon: <ShieldCheck size={22} />, title: 'Verifizierte Profile', desc: 'Gewerbe, Haftpflicht, Qualifikationsnachweise und Bewertungen strukturiert dargestellt.' },
  { icon: <FileText size={22} />, title: 'Transparente Preise', desc: 'Leistungspositionen statt schwer vergleichbarer Gesamtpreise – inklusive Festpreis-Kennzeichnung.' },
  { icon: <Sparkles size={22} />, title: 'Alles an einem Ort', desc: 'Auftrag, Leistungsverzeichnis, Angebote, Nachrichten und Vergabe – zentral organisiert.' },
]

const TRUST_POINTS = [
  'Kostenlos für Auftraggeber – keine versteckten Gebühren',
  'Verifizierung von Gewerbeanmeldung, Qualifikation und Haftpflicht',
  'Vergleichbare Angebote statt schwer vergleichbarer Gesamtpreise',
]

export default async function HomePage() {
  const user = await getCurrentUser()
  const gewerke = getActiveGewerkeSeo()
  const cities = getActiveCities()

  return (
    <div className="min-h-screen bg-white text-[#17202a]">
      <HomeHeader loggedIn={!!user} />

      {/* Hero */}
      <section className="bg-white py-16 md:py-24 border-b border-line">
        <div className="max-w-6xl mx-auto px-6 grid md:grid-cols-[1.1fr_0.9fr] gap-14 items-center">
          <div>
            <div className="text-orange font-bold text-xs uppercase tracking-widest mb-4">
              Die Plattform für Bau &amp; Handwerk
            </div>
            <h1 className="text-4xl md:text-5xl font-extrabold leading-[1.1] tracking-tight mb-6 max-w-xl text-navy">
              Die richtige Verbindung für jedes Bauprojekt.
            </h1>
            <p className="text-lg text-slate-600 leading-relaxed max-w-xl mb-8">
              Finden Sie passende Bauaufträge und qualifizierte Baupartner. BAUVERSUS verbindet
              Auftraggeber und Bauunternehmen auf einer Plattform.
            </p>
            <div className="flex flex-col sm:flex-row gap-4">
              <Link
                href="/handwerker"
                className="bg-navy hover:bg-navy-hover text-white font-semibold py-3.5 px-7 rounded-lg text-center transition"
              >
                Für Auftraggeber: Handwerker finden
              </Link>
              <Link
                href="/nachunternehmer"
                className="border border-line hover:border-navy/40 text-navy font-semibold py-3.5 px-7 rounded-lg text-center transition bg-white"
              >
                Für Bauunternehmen: Nachunternehmer finden
              </Link>
            </div>
          </div>

          <div className="bg-white border border-line rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
              <FileText size={18} className="text-navy" />
              <h3 className="font-bold text-sm uppercase tracking-wide text-slate-500">Beispiel-Leistungsverzeichnis</h3>
            </div>
            <div className="border border-line rounded-lg p-3.5 mb-3 bg-surface">
              <strong className="block text-sm text-navy mb-0.5">Projekt</strong>
              <span className="text-sm text-slate-600">120 m² Wohnung komplett renovieren</span>
            </div>
            <div className="border border-line rounded-lg p-3.5 mb-3 bg-surface">
              <strong className="block text-sm text-navy mb-0.5">Ort</strong>
              <span className="text-sm text-slate-600">Berlin · 120 m² · Start flexibel</span>
            </div>
            <div className="border border-line rounded-lg p-4 mt-4">
              <div className="font-bold text-base text-navy mb-1">Intelligentes Matching</div>
              <div className="text-sm text-slate-500 leading-relaxed">
                Passende geprüfte Fachbetriebe werden anhand von Qualifikation, Erfahrung, Entfernung, Kapazität und
                Preisniveau ermittelt.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="so-funktionierts" className="scroll-mt-24 max-w-6xl mx-auto px-6 py-20 text-center">
        <div className="text-orange font-bold text-xs uppercase tracking-widest mb-3">Einfacher Ablauf</div>
        <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-3 text-navy">Von der Idee bis zum passenden Betrieb.</h2>
        <p className="text-slate-500 max-w-xl mx-auto mb-14">
          Kein Durchtelefonieren. Keine unübersichtlichen Angebote. Ein strukturierter Prozess.
        </p>
        <div className="grid md:grid-cols-3 gap-6 text-left">
          {STEPS.map((s) => (
            <div key={s.n} className="border border-line rounded-xl p-7">
              <div className="w-9 h-9 rounded-full bg-navy text-white text-sm font-bold flex items-center justify-center mb-4">
                {s.n}
              </div>
              <h3 className="font-bold text-lg mb-2 text-navy">{s.title}</h3>
              <p className="text-slate-500 text-sm leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Compare */}
      <section className="bg-navy text-white py-20">
        <div className="max-w-6xl mx-auto px-6 grid md:grid-cols-[0.8fr_1.2fr] gap-14 items-center">
          <div>
            <div className="text-orange font-bold text-xs uppercase tracking-widest mb-3">Unser Unterschied</div>
            <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-4">
              Nicht möglichst viele Kontakte. Sondern die richtigen.
            </h2>
            <p className="text-slate-300 leading-relaxed">
              BAUVERSUS setzt auf Qualität, Transparenz und passende Anbieter statt auf eine möglichst große Liste
              von Handwerkern.
            </p>
          </div>
          <div className="bg-white text-[#17202a] rounded-xl overflow-hidden">
            {/* Mobile: gestapelte Karten, kein Scrollen nötig */}
            <div className="sm:hidden divide-y divide-slate-100">
              {COMPARE_ROWS.map((row) => (
                <div key={row.label} className="px-4 py-3.5">
                  <div className="font-bold text-sm mb-2">{row.label}</div>
                  <div className="space-y-1 text-xs">
                    <div className="flex items-start gap-1.5">
                      <span className="font-bold text-navy shrink-0">BAUVERSUS:</span>
                      <span className="text-slate-700">{row.bc}</span>
                    </div>
                    <div className="flex items-start gap-1.5">
                      <span className="font-bold text-slate-400 shrink-0">Lead-Portale:</span>
                      <span className="text-slate-400">{row.leads}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {/* Ab Tablet: klassische Tabelle */}
            <div className="hidden sm:block">
              <div className="grid grid-cols-[1.1fr_1.2fr_1.2fr] px-5 py-4 font-bold bg-surface text-sm border-b border-line">
                <div>Kriterium</div>
                <div>BAUVERSUS</div>
                <div>Lead-Kauf-Portale</div>
              </div>
              {COMPARE_ROWS.map((row) => (
                <div key={row.label} className="grid grid-cols-[1.1fr_1.2fr_1.2fr] px-5 py-4 text-sm border-b border-line last:border-0 items-center">
                  <div className="font-semibold">{row.label}</div>
                  <div className="font-bold text-navy">{row.bc}</div>
                  <div className="text-slate-500">{row.leads}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Vorteile */}
      <section id="vorteile" className="scroll-mt-24 max-w-6xl mx-auto px-6 py-20 text-center">
        <div className="text-orange font-bold text-xs uppercase tracking-widest mb-3">Für Auftraggeber</div>
        <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-14 text-navy">Mehr Kontrolle. Weniger Risiko.</h2>
        <div className="grid md:grid-cols-3 gap-6 text-left">
          {VORTEILE.map((v) => (
            <div key={v.title} className="border border-line rounded-xl p-7 hover:border-navy/30 hover:shadow-sm transition">
              <div className="text-orange mb-4">{v.icon}</div>
              <h3 className="font-bold text-lg mb-2 text-navy">{v.title}</h3>
              <p className="text-slate-500 text-sm leading-relaxed">{v.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Für Unternehmen / Nachunternehmer-Börse */}
      <section id="unternehmen" className="scroll-mt-24 max-w-6xl mx-auto px-6 pb-20">
        <div className="grid md:grid-cols-3 gap-6">
          <div className="md:col-span-2 border border-line rounded-xl p-8 bg-surface">
            <div className="text-orange font-bold text-xs uppercase tracking-widest mb-3">Für Bauunternehmen</div>
            <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight mb-3 text-navy">Nachunternehmer finden – professionell.</h2>
            <p className="text-slate-600 mb-6 max-w-lg">
              Leistungsverzeichnis hochladen, Anforderungen definieren und passende Fachfirmen bzw. Kolonnen für dein
              Projekt erreichen.
            </p>
            <Link href="/registrieren?rolle=auftraggeber" className="bg-navy hover:bg-navy-hover text-white font-semibold py-3 px-6 rounded-lg inline-block transition">
              Nachunternehmer suchen
            </Link>
          </div>
          <div className="border border-line rounded-xl p-8 flex flex-col justify-center">
            <div className="flex items-center gap-2 mb-3">
              <Wrench size={20} className="text-orange" />
              <h3 className="font-bold text-lg text-navy">Gewerke</h3>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {gewerke.map((g) => (
                <Link
                  key={g.slug}
                  href={`/handwerker/${g.slug}`}
                  className="text-xs font-medium text-slate-600 bg-surface hover:bg-line rounded-full px-2.5 py-1 transition"
                >
                  {g.name}
                </Link>
              ))}
            </div>
            <Link href="/handwerker" className="text-sm font-semibold text-navy hover:underline mt-4 inline-block">
              Alle Gewerke ansehen →
            </Link>
          </div>
        </div>
      </section>

      {/* Städte / Baukosten / Branchenbuch / Ratgeber */}
      <section className="max-w-6xl mx-auto px-6 pb-20 grid md:grid-cols-2 gap-6">
        <div className="border border-line rounded-xl p-8">
          <h3 className="font-bold text-lg mb-3 text-navy">Handwerker in Ihrer Stadt</h3>
          <div className="flex flex-wrap gap-1.5 mb-4">
            {cities.map((c) => (
              <Link
                key={c.slug}
                href={`/branchenbuch/${c.slug}`}
                className="text-xs font-medium text-slate-600 bg-surface hover:bg-line rounded-full px-2.5 py-1 transition"
              >
                {c.name}
              </Link>
            ))}
          </div>
          <Link href="/branchenbuch" className="text-sm font-semibold text-navy hover:underline">
            Zum Branchenbuch →
          </Link>
        </div>
        <div className="border border-line rounded-xl p-8">
          <h3 className="font-bold text-lg mb-3 text-navy">Baukosten &amp; Ratgeber</h3>
          <p className="text-slate-500 text-sm mb-4">
            Orientierung zu typischen Bauleistungen und Sanierungsprojekten sowie Fachwissen rund um Bau und
            Handwerk.
          </p>
          <div className="flex flex-wrap gap-4">
            <Link href="/baukosten" className="text-sm font-semibold text-navy hover:underline">
              Baukosten →
            </Link>
            <Link href="/ratgeber" className="text-sm font-semibold text-navy hover:underline">
              Ratgeber →
            </Link>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="preise" className="scroll-mt-24 bg-surface border-y border-line py-20">
        <div className="max-w-6xl mx-auto px-6">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <div className="text-orange font-bold text-xs uppercase tracking-widest mb-3">Für Handwerksbetriebe</div>
            <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-3 text-navy">Preise</h2>
            <p className="text-slate-500">Für Auftraggeber sind Auftragserstellung und Suche dauerhaft kostenlos. Unternehmer wählen zwischen zwei Abrechnungsmodellen – beide mit unbegrenztem Zugriff auf alle Aufträge.</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-6 max-w-2xl mx-auto">
            {TIER_ORDER.map((tierId) => {
              const tier = TIERS[tierId]
              const popular = tierId === 'yearly'
              return (
                <div key={tier.id} className={`bg-white rounded-xl p-8 border relative ${popular ? 'border-navy shadow-md' : 'border-line'}`}>
                  {popular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-navy text-white text-xs font-bold px-3 py-1 rounded-full">
                      GÜNSTIGSTER PREIS
                    </div>
                  )}
                  <div className="text-lg font-bold mb-1 text-navy">{tier.name}</div>
                  <div className="text-4xl font-extrabold mb-1 text-navy">€{tier.priceEuroPerMonth}</div>
                  <div className="text-slate-400 text-sm mb-6">/Monat zzgl. MwSt. · {tier.billingNote}</div>
                  <ul className="space-y-3 mb-8">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-center gap-2 text-sm text-slate-600">
                        <CheckCircle size={16} className="text-orange shrink-0" /> {f}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/registrieren?rolle=subunternehmer"
                    className={`block text-center w-full py-3 rounded-lg font-semibold transition ${
                      popular ? 'bg-navy hover:bg-navy-hover text-white' : 'bg-surface hover:bg-line text-navy'
                    }`}
                  >
                    Jetzt starten
                  </Link>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Vertrauensbereich + Abschluss-CTA */}
      <section className="py-20 px-6 text-center">
        <div className="max-w-2xl mx-auto mb-10">
          <div className="flex flex-col sm:flex-row justify-center gap-4 sm:gap-8 text-sm text-slate-600">
            {TRUST_POINTS.map((t) => (
              <div key={t} className="flex items-center justify-center gap-2">
                <BadgeCheck size={16} className="text-navy shrink-0" />
                <span>{t}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-navy rounded-2xl py-16 px-6">
          <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-3 text-white">Ihr Projekt. Die richtigen Fachleute.</h2>
          <p className="text-slate-300 mb-6">Erstellen Sie Ihren ersten Auftrag kostenlos.</p>
          <TrackedCtaLink
            href="/registrieren?rolle=auftraggeber"
            source="homepage_bottom_cta"
            className="bg-orange hover:bg-orange-hover text-white font-semibold py-3.5 px-8 rounded-lg inline-block transition"
          >
            Jetzt Auftrag erstellen →
          </TrackedCtaLink>
        </div>
      </section>

      <SiteFooter />
    </div>
  )
}
