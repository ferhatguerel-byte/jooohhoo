import { GEWERKE } from '@/lib/gewerke'
import { logEvent } from '@/lib/observability/logger'

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface KnownSlots {
  title: string | null
  gewerk: string | null
  plz: string | null
  ort: string | null
  deadline: string | null
}

export interface FollowUpResult {
  done: boolean
  message: string
  knownSlots: KnownSlots
}

/**
 * Phase KI-Auftragsassistent 1.0 – entscheidet NUR, ob genug Informationen für einen Auftrags-
 * Entwurf vorliegen (title/gewerk/plz/ort, optional deadline) und stellt andernfalls EINE kurze
 * Rückfrage. Bewusst GETRENNT von `generateLeistungsverzeichnis()` (src/lib/ai.ts): die eigentliche
 * Leistungsverzeichnis-Strukturierung bleibt dort, unverändert und wiederverwendet – diese Funktion
 * ersetzt sie nicht, sondern entscheidet nur, wann genug Gesprächsinhalt für einen Aufruf von
 * `generateLeistungsverzeichnis()` vorliegt (siehe src/app/api/public/project-chat/route.ts).
 *
 * `max_tokens: 300` (klein, bewusst knapper als die 2000 bei der finalen LV-Strukturierung) – eine
 * Rückfrage ist kurz, hält die Kosten pro Dialog-Runde niedrig (Freigabe Punkt 8).
 */
const SYSTEM_PROMPT = `Du bist ein freundlicher Assistent, der einem Bauherren/Auftraggeber dabei hilft, sein Bauprojekt zu beschreiben, BEVOR er sich registriert.

Ziel: so schnell wie möglich (in möglichst wenigen Rückfragen) diese Pflichtangaben sammeln:
- title: ein kurzer, prägnanter Titel für den Auftrag
- gewerk: GENAU EINER dieser Werte: ${GEWERKE.join(', ')}
- plz: deutsche Postleitzahl
- ort: Ort/Stadt
- deadline: optionaler Wunschtermin (kann null bleiben, wenn der Nutzer "so schnell wie möglich" o.ä. sagt)

Regeln:
- Stelle IMMER nur EINE Frage pro Antwort, nie mehrere auf einmal.
- Sobald title, gewerk, plz UND ort bekannt sind, setze "done": true - auch wenn deadline fehlt.
- Erfinde NIEMALS Werte, die der Nutzer nicht genannt hat - unbekannte Felder bleiben null.
- "gewerk" muss exakt einem der erlaubten Werte entsprechen, auch wenn der Nutzer es anders nennt (z.B. "Maler" -> den passenden Listenwert wählen).
- Antworte AUSSCHLIESSLICH mit einem JSON-Objekt, keine Erklärungen, kein Markdown, kein Codeblock.

Format:
{"done": false, "message": "Deine kurze Rückfrage an den Nutzer", "knownSlots": {"title": null, "gewerk": null, "plz": null, "ort": null, "deadline": null}}
oder, wenn fertig:
{"done": true, "message": "Kurze, freundliche Abschlussnachricht", "knownSlots": {"title": "...", "gewerk": "...", "plz": "...", "ort": "...", "deadline": null}}`

export async function generateFollowUpQuestion(history: ChatMessage[]): Promise<FollowUpResult> {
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
        max_tokens: 300,
        system: SYSTEM_PROMPT,
        messages: history.map((m) => ({ role: m.role, content: m.content })),
      }),
      // Freigabe Punkt 10: Timeout max. 30s, identisches Muster wie generateLeistungsverzeichnis.
      signal: AbortSignal.timeout(30_000),
    })
  } catch (err) {
    // Freigabe Punkt 11: keine Chat-Inhalte im Log - nur der Vorgangsname/Fehlercode.
    logEvent('anthropic_api_failed', 'error', { operation: 'project_chat_followup', errorCode: 'network_or_timeout' }, err)
    throw new Error('Der Chat-Assistent antwortet gerade nicht. Bitte später erneut versuchen.')
  }

  if (!res.ok) {
    logEvent('anthropic_api_failed', 'error', { operation: 'project_chat_followup', errorCode: String(res.status) })
    throw new Error('Der Chat-Assistent antwortet gerade nicht. Bitte später erneut versuchen.')
  }

  const data = await res.json()
  const text: string = data.content?.[0]?.text || '{}'

  let parsed: unknown
  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : text)
  } catch {
    throw new Error('Antwort des Chat-Assistenten konnte nicht verarbeitet werden.')
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Unerwartetes Antwortformat des Chat-Assistenten.')
  }

  const raw = parsed as { done?: unknown; message?: unknown; knownSlots?: Record<string, unknown> }
  const validGewerke = new Set<string>(GEWERKE)
  const rawSlots = raw.knownSlots || {}

  function sanitizeSlot(value: unknown, maxLen: number): string | null {
    if (typeof value !== 'string') return null
    const trimmed = value.trim().slice(0, maxLen)
    return trimmed.length > 0 ? trimmed : null
  }

  const gewerkValue = sanitizeSlot(rawSlots.gewerk, 100)
  const knownSlots: KnownSlots = {
    title: sanitizeSlot(rawSlots.title, 200),
    gewerk: gewerkValue && validGewerke.has(gewerkValue) ? gewerkValue : null,
    plz: sanitizeSlot(rawSlots.plz, 10),
    ort: sanitizeSlot(rawSlots.ort, 100),
    deadline: sanitizeSlot(rawSlots.deadline, 30),
  }

  const message = typeof raw.message === 'string' ? raw.message.trim().slice(0, 500) : ''
  if (message.length === 0) {
    throw new Error('Unerwartetes Antwortformat des Chat-Assistenten.')
  }

  return {
    done: raw.done === true,
    message,
    knownSlots,
  }
}
