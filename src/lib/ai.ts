import { GEWERKE } from '@/lib/gewerke'
import { logEvent } from '@/lib/observability/logger'

export interface GeneratedLineItem {
  gewerk: string
  title: string
  description: string
}

export interface GeneratedLv {
  items: GeneratedLineItem[]
  estimatedCostMin: number | null
  estimatedCostMax: number | null
}

const SYSTEM_PROMPT = `Du bist ein Bausachverständiger, der aus einer Kundenbeschreibung ein strukturiertes Leistungsverzeichnis (LV) für Bau- und Renovierungsarbeiten erstellt und die Gesamtkosten grob schätzt.

Regeln:
- Zerlege das Projekt in einzelne Gewerke/Positionen (z.B. Abbruch, Elektro, Sanitär, Trockenbau, Boden, Maler).
- Nutze für "gewerk" ausschließlich einen dieser Werte: ${GEWERKE.join(', ')}.
- Jede Position bekommt einen kurzen Titel und eine knappe, konkrete Beschreibung des Leistungsumfangs.
- Erfinde keine Mengen oder Maße, die nicht aus der Beschreibung hervorgehen oder branchenüblich sind.
- Schätze zusätzlich anhand branchenüblicher Preise in Deutschland eine grobe Kostenspanne (estimatedCostMin, estimatedCostMax) in Euro für das Gesamtprojekt. Das ist eine unverbindliche Orientierung, keine verbindliche Kalkulation.
- Antworte AUSSCHLIESSLICH mit einem JSON-Objekt, keine Erklärungen, kein Markdown, kein Codeblock.

Format:
{"items": [{"gewerk": "Elektro", "title": "Elektroinstallation komplett", "description": "Neuverkabelung, Steckdosen, Schalter, Sicherungskasten prüfen"}], "estimatedCostMin": 8000, "estimatedCostMax": 12000}`

export async function generateLeistungsverzeichnis(description: string): Promise<GeneratedLv> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    throw new Error('KI-Funktion ist noch nicht konfiguriert (ANTHROPIC_API_KEY fehlt).')
  }

  const model = process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001'

  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2000,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: `Projektbeschreibung des Kunden:\n\n${description}` }],
      }),
      // Phase 5: ohne explizites Timeout würde ein hängender Anthropic-Request die Serverless-
      // Function bis zum Plattform-Timeout blockieren, statt kontrolliert mit einer verständlichen
      // Fehlermeldung zurückzukehren.
      signal: AbortSignal.timeout(30_000),
    })
  } catch (err) {
    logEvent('anthropic_api_failed', 'error', { operation: 'generate_lv', errorCode: 'network_or_timeout' }, err)
    throw new Error('Leistungsverzeichnis konnte nicht generiert werden. Bitte später erneut versuchen.')
  }

  if (!res.ok) {
    // Phase 4.4 (Teil D) / Phase KI-Auftragsassistent 1.2 (Sicherheitskorrektur): unerwarteter
    // Fehler eines externen Providers -> Error-Tracking. Nur der HTTP-Status als strukturiertes
    // Feld, NIE der volle Anthropic-Antworttext (Teil E) - der könnte in seltenen Fällen einen
    // Ausschnitt der übermittelten Nutzereingabe zitieren (z.B. bei bestimmten
    // Validierungsfehlern). Der vorherige console.error() gab diesen Antworttext noch direkt aus
    // und widersprach damit bereits diesem eigenen Kommentar - entfernt.
    logEvent('anthropic_api_failed', 'error', { operation: 'generate_lv', errorCode: String(res.status) })
    throw new Error('Leistungsverzeichnis konnte nicht generiert werden. Bitte später erneut versuchen.')
  }

  const data = await res.json()
  const text: string = data.content?.[0]?.text || '{}'

  let parsed: unknown
  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : text)
  } catch {
    throw new Error('Antwort der KI konnte nicht verarbeitet werden.')
  }

  if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as Record<string, unknown>).items)) {
    throw new Error('Unerwartetes Antwortformat der KI.')
  }

  const raw = parsed as { items: unknown[]; estimatedCostMin?: unknown; estimatedCostMax?: unknown }
  const validGewerke = new Set<string>(GEWERKE)
  const items: GeneratedLineItem[] = raw.items
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      gewerk: validGewerke.has(String(item.gewerk)) ? String(item.gewerk) : GEWERKE[0],
      title: String(item.title || '').slice(0, 200),
      description: String(item.description || '').slice(0, 1000),
    }))
    .filter((item) => item.title.length > 0)

  if (items.length === 0) {
    throw new Error('Es konnten keine Leistungspositionen aus der Beschreibung erstellt werden.')
  }

  const estimatedCostMin = Number.isFinite(Number(raw.estimatedCostMin)) ? Math.round(Number(raw.estimatedCostMin)) : null
  const estimatedCostMax = Number.isFinite(Number(raw.estimatedCostMax)) ? Math.round(Number(raw.estimatedCostMax)) : null

  return { items, estimatedCostMin, estimatedCostMax }
}
