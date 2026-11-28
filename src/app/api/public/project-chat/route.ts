import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { generateFollowUpQuestion, type ChatMessage } from '@/lib/ai-chat'
import { generateLeistungsverzeichnis } from '@/lib/ai'
import {
  createAndReserveChatSession,
  reserveChatTurn,
  commitChatTurn,
  releaseChatTurnLock,
  deleteChatSession,
  cleanupExpiredChatSessionsBestEffort,
} from '@/lib/project-chat/session-store'
import { rateLimit, getClientIp } from '@/lib/security/rate-limit'
import { readJsonBody } from '@/lib/security/request-limits'
import { handleApiError } from '@/lib/api-error'
import { logEvent } from '@/lib/observability/logger'

// Freigabe Punkt 6/7: einzelne Nachricht max. 500 Zeichen, Request-Payload max. 2 KB (readJsonBody).
const bodySchema = z.object({
  sessionId: z.string().uuid().optional(),
  message: z.string().min(1).max(500),
})

const MAX_REQUEST_BYTES = 2_000

/**
 * Anonymer (nicht eingeloggter) Chat-Endpunkt – siehe Freigabe "KI-Auftragsassistent 1.0/1.2". Der
 * Client schickt NUR die neue Nachricht + optional seine sessionId, niemals den Verlauf selbst
 * (serverautoritativ, siehe src/lib/project-chat/session-store.ts). Keine Chat-Inhalte werden
 * geloggt – console/log-Aufrufe unten enthalten ausschließlich IDs, Zähler und Fehlercodes.
 *
 * Phase 1.2 (Sicherheitskorrektur): Reihenfolge ist jetzt RESERVE -> KI-Aufruf -> COMMIT/RELEASE.
 * Der Nachrichtenplatz wird atomar reserviert, BEVOR überhaupt ein kostenpflichtiger
 * Anthropic-Aufruf stattfindet - eine bereits ausgeschöpfte oder gerade von einer parallelen
 * Anfrage bearbeitete Sitzung löst dadurch GAR KEINEN Anthropic-Aufruf mehr aus (vorher: der
 * Aufruf lief vor der Limit-Prüfung, siehe Phase-1.1-Sicherheitsprüfung Punkt 3).
 */
export async function POST(req: NextRequest) {
  let reservedSessionId: string | null = null

  try {
    cleanupExpiredChatSessionsBestEffort()

    const ip = getClientIp(req)
    const body = bodySchema.parse(await readJsonBody(req, MAX_REQUEST_BYTES))

    // Freigabe Punkt 12: KEINE kostenpflichtigen KI-Aufrufe mehr nach Überschreitung der Limits -
    // beide Prüfungen laufen VOR jedem Anthropic-Aufruf UND vor jeder Reservierung.
    if (!body.sessionId) {
      await rateLimit({
        key: `project-chat-session:${ip}`,
        limit: 3,
        windowSeconds: 3600,
        message: 'Zu viele neue Chat-Sitzungen von dieser Verbindung. Bitte versuchen Sie es in Kürze erneut.',
      })
    }
    await rateLimit({
      key: `project-chat-message:${ip}`,
      limit: 20,
      windowSeconds: 3600,
      message: 'Zu viele Chat-Nachrichten von dieser Verbindung. Bitte versuchen Sie es in Kürze erneut.',
    })

    // RESERVE: atomar, inkl. Sperre gegen eine zweite gleichzeitige/doppelte Anfrage derselben
    // Sitzung - erst DANACH darf überhaupt ein Anthropic-Aufruf stattfinden.
    let sessionId: string
    let messageCount: number
    let priorHistory: ChatMessage[]

    if (!body.sessionId) {
      const reserved = await createAndReserveChatSession(ip)
      sessionId = reserved.id
      messageCount = reserved.messageCount
      priorHistory = []
    } else {
      const reserved = await reserveChatTurn(body.sessionId, ip)
      if (!reserved.ok) {
        // Unbekannt, fremde IP, abgelaufen, Limit erreicht ODER gerade von einer anderen Anfrage
        // derselben Sitzung in Bearbeitung - bewusst eine einzige, nichtssagende Fehlermeldung.
        return NextResponse.json(
          { error: 'Diese Chat-Sitzung ist nicht mehr gültig. Bitte beginnen Sie neu.', expired: true },
          { status: 410 }
        )
      }
      sessionId = body.sessionId
      messageCount = reserved.messageCount
      priorHistory = reserved.history
    }
    reservedSessionId = sessionId

    const newHistory: ChatMessage[] = [...priorHistory, { role: 'user', content: body.message }]

    let followUp
    try {
      followUp = await generateFollowUpQuestion(newHistory)
    } catch (err) {
      // Der reservierte Platz bleibt verbraucht (ein bereits an Anthropic gesendeter Request ist
      // nicht rückgängig zu machen) - nur die Verarbeitungssperre wird gelöst, damit eine
      // etwaige nächste Anfrage derselben Sitzung (falls noch Plätze übrig sind) nicht unnötig
      // bis zum Ablauf der Sperre warten muss.
      await releaseChatTurnLock(sessionId)
      logEvent('project_chat_followup_failed', 'error', { operation: 'project_chat', sessionId }, err)
      throw err
    }

    // Harte Obergrenze gilt UNABHÄNGIG davon, was die KI selbst meldet (Freigabe Punkt 4: "maximal
    // 6 Nutzernachrichten" ist eine serverseitig erzwungene Grenze, keine Empfehlung an die KI).
    const forcedDone = messageCount >= 6
    const done = followUp.done || forcedDone

    if (!done) {
      await commitChatTurn(sessionId, newHistory, followUp.knownSlots)
      return NextResponse.json({
        sessionId,
        done: false,
        message: followUp.message,
        knownSlots: followUp.knownSlots,
      })
    }

    // Fertig (von der KI erkannt oder durch die harte Obergrenze erzwungen): finale
    // Leistungsverzeichnis-Strukturierung über die BESTEHENDE, unveränderte Funktion - nur die
    // frei getippten Nutzer-Nachrichten werden als Projektbeschreibung zusammengeführt (nicht die
    // Rückfragen des Assistenten selbst). Kein commitChatTurn mehr nötig - die Sitzung wird gleich
    // vollständig gelöscht.
    const userDescription = newHistory
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join('\n')
      .trim()

    let lv: Awaited<ReturnType<typeof generateLeistungsverzeichnis>> | null = null
    if (userDescription.length >= 20) {
      try {
        lv = await generateLeistungsverzeichnis(userDescription)
      } catch (err) {
        // Die Slot-Erfassung ist bereits abgeschlossen - ein Fehlschlag der (optionalen)
        // Leistungsverzeichnis-Strukturierung darf den Abschluss des Chats nicht verhindern,
        // der Nutzer kann ohne Leistungspositionen fortfahren (wie im bestehenden
        // NewJobForm-Flow: "Ohne Leistungsverzeichnis veröffentlichen").
        logEvent('project_chat_lv_generation_failed', 'warn', { operation: 'project_chat', sessionId }, err)
      }
    }

    await deleteChatSession(sessionId)
    reservedSessionId = null

    return NextResponse.json({
      done: true,
      message: followUp.message,
      knownSlots: followUp.knownSlots,
      description: userDescription,
      items: lv?.items || [],
      estimatedCostMin: lv?.estimatedCostMin ?? null,
      estimatedCostMax: lv?.estimatedCostMax ?? null,
    })
  } catch (err: unknown) {
    // Verteidigung in der Tiefe: jeder sonstige unerwartete Fehler nach einer erfolgreichen
    // Reservierung (z.B. ein DB-Fehler beim Commit) löst trotzdem die Sperre, statt die Sitzung
    // bis zum Ablauf der Sperrfrist unbenutzbar zu lassen.
    if (reservedSessionId) {
      await releaseChatTurnLock(reservedSessionId).catch(() => {})
    }
    return handleApiError(err, 'Der Chat-Assistent konnte Ihre Nachricht nicht verarbeiten.', req)
  }
}
