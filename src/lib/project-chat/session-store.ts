import { getDb } from '@/lib/db'
import type { ChatMessage, KnownSlots } from '@/lib/ai-chat'

/**
 * Phase KI-Auftragsassistent 1.0/1.2 – serverautoritative Chat-Sitzungen (Tabelle
 * `project_chat_sessions`, siehe migrations/0016_project_chat_sessions.sql). Der Client schickt
 * NIEMALS den vollständigen Verlauf oder den Nachrichtenzähler mit – beides lebt ausschließlich
 * hier, der Client kennt nur die (kryptografisch zufällige, vom Server vergebene) `sessionId`.
 *
 * Freigabe-Vorgabe: "SessionId nicht als alleinigen Berechtigungsnachweis behandeln" – diese
 * SessionId trägt bewusst KEINE Berechtigung (kein Zugriff auf Nutzerdaten, keine Auth-Wirkung,
 * verknüpft mit keinem Konto). Sie ist ausschließlich ein Korrelations-Schlüssel für einen
 * kurzlebigen, anonymen Zähler + Zwischenstand – das Sicherheitsmerkmal, an das sie zusätzlich
 * gebunden ist, ist die anfragende IP (siehe `ip`-Spalte, zusätzlich zur ID in jeder WHERE-Klausel
 * unten verwendet) UND die 2-Stunden-Ablaufzeit (`created_at`-Check). Eine erratene/geleakte
 * sessionId von einer anderen IP ist damit wertlos.
 *
 * Phase 1.2 (Sicherheitskorrektur – siehe Phase-1.1-Prüfung Punkt 3/5): die Reihenfolge ist jetzt
 * REST-RESERVE-COMMIT statt CALL-THEN-WRITE:
 *   1. `reserveChatTurn()` – EIN atomares UPDATE, BEVOR der kostenpflichtige Anthropic-Aufruf
 *      überhaupt stattfindet. Prüft UND erhöht `message_count` UND setzt eine Verarbeitungssperre
 *      (`processing_started_at`), alles in einem Statement. Liefert keine Zeile zurück, wenn die
 *      Sitzung unbekannt/fremd/abgelaufen/am Limit ODER bereits von einer anderen (gerade
 *      laufenden) Anfrage gesperrt ist – in allen Fällen wird GAR KEIN Anthropic-Aufruf ausgelöst.
 *   2. Erst wenn Schritt 1 erfolgreich war, folgt der Anthropic-Aufruf (siehe route.ts).
 *   3. `commitChatTurn()` (Erfolg) schreibt den neuen Verlauf fest und löst die Sperre.
 *      `releaseChatTurnLock()` (Fehlschlag) löst NUR die Sperre, OHNE `message_count` zurückzusetzen
 *      – ein bereits an Anthropic gesendeter Request ist nicht rückgängig zu machen (Freigabe 1.2,
 *      Abschnitt B), der verbrauchte Platz bleibt daher auch bei einem Fehlschlag verbraucht.
 */

const TTL_INTERVAL = "interval '2 hours'"
const MAX_MESSAGES = 6
/** Etwas länger als das 30s-Timeout des Anthropic-Aufrufs (src/lib/ai-chat.ts) – eine abgebrochene
 * Anfrage blockiert eine folgende Anfrage derselben Sitzung dadurch nie länger als nötig. */
const PROCESSING_LEASE_SECONDS = 35

export interface ChatSession {
  id: string
  messageCount: number
  history: ChatMessage[]
  knownSlots: KnownSlots
}

const EMPTY_SLOTS: KnownSlots = { title: null, gewerk: null, plz: null, ort: null, deadline: null }

/**
 * Legt eine neue Sitzung an UND reserviert im selben Schritt direkt den ersten Nachrichtenplatz
 * (`message_count` startet bei 1, nicht 0, Sperre gesetzt) – ein frisch angelegter Datensatz hat
 * noch keine Nebenläufigkeits-Konkurrenz (seine ID ist niemandem sonst bekannt), eine zweite
 * Reservierungs-Anfrage dafür ist daher unnötig.
 */
export async function createAndReserveChatSession(ip: string): Promise<{ id: string; messageCount: number }> {
  const db = getDb()
  const result = await db.query(
    `INSERT INTO project_chat_sessions (ip, message_count, history, known_slots, processing_started_at)
     VALUES ($1, 1, '[]'::jsonb, $2::jsonb, now())
     RETURNING id, message_count`,
    [ip, JSON.stringify(EMPTY_SLOTS)]
  )
  return { id: result.rows[0].id, messageCount: result.rows[0].message_count }
}

export type ReserveResult =
  | { ok: true; messageCount: number; history: ChatMessage[]; knownSlots: KnownSlots }
  | { ok: false }

/**
 * Atomare Reservierung EINES Nachrichtenplatzes einer BESTEHENDEN Sitzung – läuft VOR jedem
 * Anthropic-Aufruf. Ein einziges UPDATE-Statement prüft und erhöht `message_count` UND prüft/setzt
 * die Verarbeitungssperre gleichzeitig; Postgres' Row-Lock macht das für echte Nebenläufigkeit
 * sicher (siehe Migrationskommentar + manueller Parallel-Test in der Umsetzung von Phase 1.0,
 * dasselbe Prinzip gilt hier zusätzlich für die neue Sperr-Bedingung).
 *
 * `ok:false` deckt vier Fälle ab, die bewusst NICHT unterschieden werden (kein Orakel für
 * Angreifer): unbekannt/fremde IP, abgelaufen, Nachrichtenlimit bereits erreicht, ODER eine andere
 * Anfrage derselben Sitzung ist gerade noch in Bearbeitung (Sperre jünger als
 * PROCESSING_LEASE_SECONDS) – das deckt sowohl echte Parallelität als auch schnell wiederholte/
 * doppelte Anfragen derselben Sitzung ab.
 */
export async function reserveChatTurn(id: string, ip: string): Promise<ReserveResult> {
  const db = getDb()
  const result = await db.query(
    `UPDATE project_chat_sessions
     SET message_count = message_count + 1,
         processing_started_at = now(),
         updated_at = now()
     WHERE id = $1
       AND ip = $2
       AND message_count < $3
       AND created_at > now() - ${TTL_INTERVAL}
       AND (processing_started_at IS NULL OR processing_started_at < now() - interval '${PROCESSING_LEASE_SECONDS} seconds')
     RETURNING message_count, history, known_slots`,
    [id, ip, MAX_MESSAGES]
  )
  const row = result.rows[0]
  if (!row) return { ok: false }
  return { ok: true, messageCount: row.message_count, history: row.history, knownSlots: row.known_slots }
}

/** Schreibt nach einem ERFOLGREICHEN Anthropic-Aufruf den neuen Verlauf fest und löst die
 * Verarbeitungssperre. Keine erneute message_count/Limit-Prüfung nötig - der Platz ist durch
 * `reserveChatTurn`/`createAndReserveChatSession` bereits reserviert. */
export async function commitChatTurn(id: string, history: ChatMessage[], knownSlots: KnownSlots): Promise<void> {
  const db = getDb()
  await db.query(
    `UPDATE project_chat_sessions
     SET history = $2::jsonb, known_slots = $3::jsonb, processing_started_at = NULL, updated_at = now()
     WHERE id = $1`,
    [id, JSON.stringify(history), JSON.stringify(knownSlots)]
  )
}

/** Löst die Verarbeitungssperre nach einem FEHLGESCHLAGENEN Anthropic-Aufruf, OHNE `message_count`
 * zurückzusetzen oder `history`/`known_slots` zu verändern - der reservierte Platz bleibt
 * verbraucht (ein bereits an Anthropic gesendeter Request lässt sich nicht rückgängig machen,
 * Freigabe 1.2 Abschnitt B), der vorherige Gesprächsstand bleibt unangetastet erhalten. */
export async function releaseChatTurnLock(id: string): Promise<void> {
  const db = getDb()
  await db.query(`UPDATE project_chat_sessions SET processing_started_at = NULL WHERE id = $1`, [id])
}

/** Wird aufgerufen, sobald die finale LV-Strukturierung gelaufen ist – die Sitzung wird dann
 * nicht mehr gebraucht (der Client hält den fertigen Entwurf jetzt selbst). Löscht sofort, statt
 * auf den TTL-Ablauf zu warten. */
export async function deleteChatSession(id: string): Promise<void> {
  const db = getDb()
  await db.query('DELETE FROM project_chat_sessions WHERE id = $1', [id])
}

/**
 * Löscht alle abgelaufenen Sitzungen (älter als die TTL) und gibt die Anzahl gelöschter Zeilen
 * zurück - die eigentliche, garantierte Löschung läuft über den geschützten Cron-Endpunkt
 * (src/app/api/internal/project-chat-cleanup/route.ts), NICHT mehr über Zufalls-Heuristik bei
 * eingehendem Chat-Traffic (Phase-1.1-Fund: das garantiert keine Löschfrist ohne weiteren
 * Traffic). Keine Chat-Inhalte im Rückgabewert - nur eine Zahl.
 */
export async function deleteExpiredChatSessions(): Promise<number> {
  const db = getDb()
  const result = await db.query(`DELETE FROM project_chat_sessions WHERE created_at < now() - ${TTL_INTERVAL}`)
  return result.rowCount ?? 0
}

/** Zusätzliches, beiläufiges Sicherheitsnetz bei eingehendem Chat-Traffic (ergänzt, ersetzt NICHT
 * den garantierten Cron-Cleanup oben) - rein defensiv, falls der Cron einmal ausfällt/nicht
 * konfiguriert ist. */
export function cleanupExpiredChatSessionsBestEffort(): void {
  if (Math.random() < 0.05) {
    deleteExpiredChatSessions().catch(() => {})
  }
}
