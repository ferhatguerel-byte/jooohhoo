'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { getActiveCities } from '@/lib/seo/cities'

/**
 * Phase UI-REDESIGN 1.2 – schnelle Einstiegssuche im Hero (Nutzerwunsch, Vorbild Blauarbeit-
 * Suchleiste). Baut bewusst KEINE neue Backend-Suche: Gewerk-Auswahl und PLZ/Ort-Eingabe werden
 * ausschließlich gegen bereits vorhandene, statische Daten (getActiveGewerkeSeo()/getActiveCities(),
 * siehe src/lib/seo/) aufgelöst und dann client-seitig zu einer bestehenden Route (/handwerker/[gewerk]/[stadt],
 * /handwerker/[gewerk], /branchenbuch/[stadt] oder /handwerker) weitergeleitet - keine neue API-Route,
 * keine neue DB-Query.
 */
export default function HeroSearch({ gewerke }: { gewerke: { slug: string; name: string }[] }) {
  const router = useRouter()
  const [gewerkSlug, setGewerkSlug] = useState('')
  const [ort, setOrt] = useState('')

  function resolveCitySlug(input: string): string | undefined {
    const trimmed = input.trim()
    if (!trimmed) return undefined
    const cities = getActiveCities()
    if (/^\d+$/.test(trimmed)) {
      const prefix = trimmed.slice(0, 2)
      return cities.find((c) => c.postalCodePrefixes.includes(prefix))?.slug
    }
    const lower = trimmed.toLowerCase()
    return cities.find((c) => c.name.toLowerCase() === lower || c.name.toLowerCase().startsWith(lower))?.slug
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const citySlug = resolveCitySlug(ort)

    if (gewerkSlug && citySlug) {
      router.push(`/handwerker/${gewerkSlug}/${citySlug}`)
    } else if (gewerkSlug) {
      router.push(`/handwerker/${gewerkSlug}`)
    } else if (citySlug) {
      router.push(`/branchenbuch/${citySlug}`)
    } else {
      router.push('/handwerker')
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white rounded-xl p-3 shadow-xl flex flex-col sm:flex-row gap-2 w-full max-w-xl"
    >
      <select
        value={gewerkSlug}
        onChange={(e) => setGewerkSlug(e.target.value)}
        aria-label="Gewerk oder Leistung"
        className="flex-1 min-w-0 border border-line rounded-lg px-4 py-3 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-navy/20"
      >
        <option value="">Gewerk oder Leistung</option>
        {gewerke.map((g) => (
          <option key={g.slug} value={g.slug}>{g.name}</option>
        ))}
      </select>
      <input
        type="text"
        value={ort}
        onChange={(e) => setOrt(e.target.value)}
        placeholder="PLZ oder Ort"
        aria-label="PLZ oder Ort"
        className="w-full sm:w-36 border border-line rounded-lg px-4 py-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-navy/20"
      />
      <button
        type="submit"
        className="bg-orange hover:bg-orange-hover text-white font-semibold px-6 py-3 rounded-lg whitespace-nowrap flex items-center justify-center gap-2 transition"
      >
        <Search size={16} /> Vergleichen
      </button>
    </form>
  )
}
