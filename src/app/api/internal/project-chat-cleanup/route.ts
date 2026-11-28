import { timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { deleteExpiredChatSessions } from '@/lib/project-chat/session-store'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import { logEvent } from '@/lib/observability/logger'
import { getRequestId } from '@/lib/observability/request-id'

/**
 * Phase KI-Auftragsassistent 1.2 (Sicherheitskorrektur) – garantierter Cleanup abgelaufener
 * anonymer Chat-Sitzungen (Tabelle `project_chat_sessions`). Struktur 1:1 identisch zu den
 * bestehenden internen Retry-Endpunkten (`/api/internal/match-email-retry`,
 * `/api/internal/billing-notification-retry`) - gleiches CRON_SECRET-Muster, gleiches
 * Rate-Limit-Schema, eigener Endpunkt statt einen bestehenden zu erweitern.
 *
 * WICHTIG zur tatsächlichen Lauffrequenz (ehrlich dokumentiert, siehe auch
 * docs/cron-external-scheduler.md): Vercel Cron erlaubt auf dem Hobby-Plan nur einen Aufruf pro
 * Tag und Eintrag - deshalb wurde der Vercel-Cron-Eintrag für die bestehenden Retry-Endpunkte
 * bereits aus vercel.json entfernt und durch einen externen Scheduler ersetzt (siehe dort). Dieses
 * Projekt verspricht daher an KEINER Stelle eine Mindestfrequenz wie "einmal pro Minute" als
 * Garantie - das wäre technisch nicht einlösbar, ohne zu wissen, auf welchem Vercel-Plan dieses
 * Projekt tatsächlich läuft und ob/welcher externe Scheduler eingerichtet ist. Dieser Endpunkt ist
 * bewusst genauso aufgebaut wie die bestehenden zwei - er muss identisch von einem externen
 * Scheduler (oder einem Vercel-Cron-Eintrag auf einem Plan, der häufigere Intervalle erlaubt)
 * periodisch aufgerufen werden, um überhaupt zu wirken. Ohne das bleibt die Löschung auf das
 * beiläufige 5%-Zufalls-Cleanup bei eingehendem Chat-Traffic beschränkt (siehe
 * cleanupExpiredChatSessionsBestEffort in session-store.ts) - siehe Abschlussbericht für die
 * daraus resultierende, ehrlich formulierte Löschfrist.
 *
 * GET (nicht POST): identisch zum bestehenden Muster - sowohl Vercel Cron als auch die
 * dokumentierten externen Scheduler senden GET.
 */
function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false

  const header = req.headers.get('authorization') || ''
  const expected = `Bearer ${secret}`
  const headerBuf = Buffer.from(header)
  const expectedBuf = Buffer.from(expected)
  if (headerBuf.length !== expectedBuf.length) return false
  return timingSafeEqual(headerBuf, expectedBuf)
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    await checkRateLimit('cron-project-chat-cleanup-authfail', getClientIp(req), 20, 10).catch(() => {})
    return NextResponse.json({ error: 'Nicht autorisiert.' }, { status: 401 })
  }

  // Deutlich großzügigeres Lauf-Rate-Limit als bei den bestehenden Retry-Endpunkten (die mit
  // 5-Minuten-Kadenz geplant sind): dieser Cleanup ist eine reine DELETE-Query ohne Seiteneffekte
  // (kein E-Mail-/Stripe-Versand), ein versehentlich im Kurztakt (z.B. jede Minute) laufender
  // externer Scheduler soll nicht fälschlich blockiert werden.
  const withinBudget = await checkRateLimit('cron-project-chat-cleanup', 'global', 120, 60)
  if (!withinBudget) {
    return NextResponse.json({ error: 'Rate-Limit für diesen internen Endpunkt erreicht.' }, { status: 429 })
  }

  const requestId = getRequestId(req)

  try {
    const deletedCount = await deleteExpiredChatSessions()

    // Keine Chat-Inhalte im Log (Freigabe 1.2, Abschnitt A) - ausschließlich eine Zahl.
    logEvent('project_chat_cleanup_completed', 'info', {
      requestId,
      operation: 'project_chat_cleanup',
      deletedCount,
    })

    return NextResponse.json({ ok: true, deletedCount })
  } catch (err) {
    logEvent('project_chat_cleanup_failed', 'error', { requestId, operation: 'project_chat_cleanup' }, err)
    return NextResponse.json({ error: 'Bereinigung fehlgeschlagen.' }, { status: 500 })
  }
}
