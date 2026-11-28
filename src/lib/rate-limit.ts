import type { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'

/** Wird von handleApiError (src/lib/api-error.ts) in eine 429-Antwort übersetzt. */
export class RateLimitError extends Error {
  constructor(message = 'Zu viele Anfragen. Bitte versuchen Sie es später erneut.') {
    super(message)
    this.name = 'RateLimitError'
  }
}

/**
 * Phase KI-Auftragsassistent 1.2 (Sicherheitsprüfung, Abschnitt D) – Dokumentation, KEINE
 * Verhaltensänderung: Diese Funktion vertraut darauf, dass die vorgelagerte Infrastruktur
 * (Vercel) den `x-forwarded-for`-Header beim Eingang auf die tatsächliche Client-IP setzt bzw.
 * einen vom Client mitgesendeten Wert überschreibt. Das entspricht der üblichen Funktionsweise
 * von Vercels Edge-Netzwerk, konnte im Rahmen dieser Prüfung aber NICHT gegen die aktuelle
 * Vercel-Dokumentation oder die tatsächliche Projektkonfiguration verifiziert werden (keine
 * Live-Prüfung durchgeführt) - diese Unsicherheit wird hier bewusst offen dokumentiert, statt sie
 * stillschweigend als gegeben vorauszusetzen.
 *
 * Auswirkung, falls die Annahme falsch wäre: ein Angreifer könnte durch einen selbst gesetzten
 * `X-Forwarded-For`-Header unterschiedliche "IPs" vortäuschen und so IP-basierte Limits (Login,
 * Registrierung, Upload, den anonymen KI-Chat) umgehen. Das beträfe diese Funktion überall dort,
 * wo sie bereits heute verwendet wird - nicht nur den neuen Chat-Endpunkt.
 *
 * Bewusst KEINE Änderung dieser Funktion im Rahmen dieser Phase: eine projektweite Änderung der
 * IP-Ermittlung würde Login, Registrierung und Upload mitbetreffen und hätte vor einer Umsetzung
 * eine eigene Prüfung dieser Auswirkungen verdient - das ist nicht Teil der hier erteilten
 * Freigabe. Die sicherste Lösung INNERHALB der bestehenden Infrastruktur, ohne diese Funktion
 * anzufassen: IP-Limits auch weiterhin nur als EINE von mehreren Schutzebenen behandeln, nie als
 * alleinigen Schutz. Für den anonymen Chat ist das bereits so umgesetzt - die serverseitige,
 * atomare Nachrichten-/Sitzungssperre (siehe src/lib/project-chat/session-store.ts) wirkt
 * unabhängig von der IP-Erkennung und bleibt auch bei einer theoretisch umgangenen IP-Zuordnung
 * wirksam.
 */
export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0]!.trim()
  return req.headers.get('x-real-ip') || 'unknown'
}

/**
 * Erlaubt maximal `maxHits` Aktionen innerhalb von `windowMinutes` Minuten für einen
 * bestimmten Bucket+Identifier (z.B. Login-Versuche pro IP+E-Mail). Gibt false zurück,
 * wenn das Limit bereits erreicht ist – die Aktion selbst wird dann nicht gezählt.
 */
export async function checkRateLimit(
  bucket: string,
  identifier: string,
  maxHits: number,
  windowMinutes: number
): Promise<boolean> {
  const db = getDb()

  const result = await db.query(
    `SELECT COUNT(*)::int AS count FROM rate_limit_hits
     WHERE bucket = $1 AND identifier = $2 AND created_at > now() - make_interval(mins => $3)`,
    [bucket, identifier, windowMinutes]
  )
  if (result.rows[0].count >= maxHits) {
    return false
  }

  await db.query('INSERT INTO rate_limit_hits (bucket, identifier) VALUES ($1, $2)', [bucket, identifier])

  // Beiläufiges Aufräumen alter Einträge, damit die Tabelle nicht unbegrenzt wächst.
  if (Math.random() < 0.05) {
    db.query("DELETE FROM rate_limit_hits WHERE created_at < now() - interval '1 day'").catch(() => {})
  }

  return true
}

/** Wie checkRateLimit, wirft aber RateLimitError statt false zurückzugeben. */
export async function enforceRateLimit(
  bucket: string,
  identifier: string,
  maxHits: number,
  windowMinutes: number,
  message?: string
): Promise<void> {
  const allowed = await checkRateLimit(bucket, identifier, maxHits, windowMinutes)
  if (!allowed) throw new RateLimitError(message)
}
