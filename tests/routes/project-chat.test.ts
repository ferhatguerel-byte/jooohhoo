import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Phase KI-Auftragsassistent 1.0/1.2 – deckt die in den Freigaben geforderten Testfälle ab:
 * Rate-Limits (Sitzungs-/Nachrichtenlimit pro IP), manipulierte/abgelaufene Sitzungen, das
 * serverseitig erzwungene 6-Nachrichten-Limit, sowie (Phase 1.2) die neue RESERVE-vor-KI-Aufruf-
 * Reihenfolge: eine ausgeschöpfte oder gerade von einer parallelen Anfrage gesperrte Sitzung darf
 * unter keinen Umständen einen (kostenpflichtigen) Anthropic-Aufruf auslösen.
 *
 * Die eigentliche Nebenläufigkeits-SICHERHEIT (atomares UPDATE mit Row-Lock) wurde während der
 * Umsetzung zusätzlich direkt gegen eine echte lokale Postgres-Instanz mit mehreren parallelen
 * Verbindungen verifiziert (siehe Abschlussbericht) - das ist mit gemocktem `db.query` hier nicht
 * wiederholbar. Die Tests unten decken stattdessen den Anwendungscode-Pfad ab, der eintritt, WENN
 * die DB eine solche Kollision meldet (`reserveChatTurn` liefert keine Zeile zurück) - das ist der
 * Teil, den eine echte Race Condition beim Verlierer-Request tatsächlich auslösen würde, UND dass
 * in diesem Fall der Anthropic-Aufruf (generateFollowUpQuestion) gar nicht erst stattfindet.
 */

const { generateFollowUpQuestionMock, generateLeistungsverzeichnisMock, queryMock, getCurrentUserMock } = vi.hoisted(() => ({
  generateFollowUpQuestionMock: vi.fn(),
  generateLeistungsverzeichnisMock: vi.fn(),
  queryMock: vi.fn(),
  getCurrentUserMock: vi.fn(),
}))
vi.mock('@/lib/ai-chat', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ai-chat')>()
  return { ...actual, generateFollowUpQuestion: generateFollowUpQuestionMock }
})
vi.mock('@/lib/ai', () => ({ generateLeistungsverzeichnis: generateLeistungsverzeichnisMock }))
vi.mock('@/lib/db', () => ({ getDb: () => ({ query: queryMock }) }))
vi.mock('@/lib/current-user', () => ({ getCurrentUser: getCurrentUserMock }))

import { POST } from '@/app/api/public/project-chat/route'
import { POST as createJob } from '@/app/api/jobs/route'

const SESSION_ID = '11111111-1111-1111-8111-111111111111'

function req(body: unknown) {
  return new NextRequest('http://localhost/api/public/project-chat', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
  })
}

/** Routet jeden db.query()-Aufruf anhand des enthaltenen SQL-Fragments - robuster gegenüber der
 * genauen Aufrufreihenfolge als eine starre mockResolvedValueOnce-Kette, da diese Route mehrere
 * voneinander unabhängige Rate-Limit-Buckets + die Sitzungstabelle anspricht.
 *
 * Phase 1.2: `reserveChatTurn` (bestehende Sitzung) und `createAndReserveChatSession` (neue
 * Sitzung) sind jetzt die EINZIGEN Stellen, die eine Zeile aus `project_chat_sessions` lesen - es
 * gibt kein separates SELECT mehr (anders als in Phase 1.0). `reserveReturnsRow: false` simuliert
 * exakt den Fall, den eine echte Race Condition / ein bereits gesperrter paralleler Request / eine
 * ausgeschöpfte Sitzung bei der DB auslösen würde: das UPDATE trifft keine Zeile, RETURNING liefert
 * also nichts zurück. */
function setupDb(opts: {
  hasSessionId?: boolean
  sessionRateLimitCount?: number
  messageRateLimitCount?: number
  sessionInsertId?: string
  reserveReturnsRow?: boolean
  reserveMessageCount?: number
  reserveHistory?: unknown[]
}) {
  const {
    hasSessionId = false,
    sessionRateLimitCount = 0,
    messageRateLimitCount = 0,
    sessionInsertId = 'session-1',
    reserveReturnsRow = true,
    reserveMessageCount = 1,
    reserveHistory = [],
  } = opts

  // Die project-chat-session-Prüfung läuft NUR, wenn der Request keine sessionId mitschickt
  // (siehe route.ts) - mit sessionId ist der COUNT-Aufruf für rate_limit_hits also immer der für
  // project-chat-message, ohne sessionId ist der ERSTE COUNT-Aufruf der für project-chat-session.
  let countCallIndex = 0

  queryMock.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM rate_limit_hits') && sql.includes('COUNT')) {
      const isSessionCheck = !hasSessionId && countCallIndex === 0
      countCallIndex += 1
      return { rows: [{ count: isSessionCheck ? sessionRateLimitCount : messageRateLimitCount }] }
    }
    if (sql.includes('INSERT INTO rate_limit_hits')) {
      return {}
    }
    if (sql.includes('INSERT INTO project_chat_sessions')) {
      return { rows: [{ id: sessionInsertId, message_count: 1 }] }
    }
    // reserveChatTurn: atomares UPDATE ... RETURNING message_count, history, known_slots
    if (sql.includes('UPDATE project_chat_sessions') && sql.includes('message_count = message_count + 1')) {
      return reserveReturnsRow
        ? { rows: [{ message_count: reserveMessageCount, history: reserveHistory, known_slots: {} }] }
        : { rows: [] }
    }
    // commitChatTurn / releaseChatTurnLock: beide ohne RETURNING, Rückgabewert wird ignoriert.
    if (sql.includes('UPDATE project_chat_sessions')) {
      return { rows: [] }
    }
    if (sql.includes('DELETE FROM project_chat_sessions')) {
      return { rowCount: 1 }
    }
    return { rows: [] }
  })
}

describe('POST /api/public/project-chat', () => {
  beforeEach(() => {
    queryMock.mockReset()
    generateFollowUpQuestionMock.mockReset()
    generateLeistungsverzeichnisMock.mockReset()
    vi.spyOn(Math, 'random').mockReturnValue(0.9) // kein beiläufiges Cleanup während der Tests
  })

  it('erstellt eine neue Sitzung und gibt die Rückfrage der KI zurück', async () => {
    setupDb({})
    generateFollowUpQuestionMock.mockResolvedValue({
      done: false,
      message: 'In welcher Stadt?',
      knownSlots: { title: 'Bad renovieren', gewerk: null, plz: null, ort: null, deadline: null },
    })

    const res = await POST(req({ message: 'Ich möchte mein Bad renovieren.' }))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.done).toBe(false)
    expect(json.sessionId).toBe('session-1')
    expect(generateLeistungsverzeichnisMock).not.toHaveBeenCalled()
  })

  it('lehnt eine neue Sitzung ab, sobald das Sitzungslimit pro IP erreicht ist (429)', async () => {
    setupDb({ sessionRateLimitCount: 3 })
    const res = await POST(req({ message: 'Hallo' }))
    expect(res.status).toBe(429)
    expect(generateFollowUpQuestionMock).not.toHaveBeenCalled()
  })

  it('lehnt eine Nachricht ab, sobald das Nachrichtenlimit pro IP erreicht ist (429), auch mit gültiger sessionId', async () => {
    setupDb({ hasSessionId: true, messageRateLimitCount: 20 })
    const res = await POST(req({ sessionId: SESSION_ID, message: 'Hallo' }))
    expect(res.status).toBe(429)
    expect(generateFollowUpQuestionMock).not.toHaveBeenCalled()
  })

  it('behandelt eine unbekannte/manipulierte sessionId als abgelaufen (410), ohne die Ursache preiszugeben, und ruft keine KI auf', async () => {
    setupDb({ hasSessionId: true, reserveReturnsRow: false })

    const res = await POST(req({ sessionId: '99999999-9999-4999-8999-999999999999', message: 'Hallo' }))
    const json = await res.json()
    expect(res.status).toBe(410)
    expect(json.expired).toBe(true)
    expect(generateFollowUpQuestionMock).not.toHaveBeenCalled()
  })

  // Test E.3: "Erschöpfte Sitzung verursacht keinen Anthropic-Aufruf" - aus Anwendungssicht
  // identisch zum vorigen Fall: eine Sitzung am Nachrichtenlimit erfüllt die WHERE-Klausel von
  // reserveChatTurn (message_count < 6) nicht mehr, das UPDATE liefert also ebenfalls keine Zeile.
  it('E.3: eine ausgeschöpfte Sitzung (Limit erreicht) löst KEINEN Anthropic-Aufruf aus', async () => {
    setupDb({ hasSessionId: true, reserveReturnsRow: false })

    const res = await POST(req({ sessionId: SESSION_ID, message: 'Noch eine Nachricht' }))
    expect(res.status).toBe(410)
    expect(generateFollowUpQuestionMock).not.toHaveBeenCalled()
    expect(generateLeistungsverzeichnisMock).not.toHaveBeenCalled()
  })

  // Test E.4/E.6: zwei (simulierte) parallele/doppelte Requests derselben Sitzung - der erste
  // reserviert erfolgreich (gewinnt den Row-Lock), der zweite trifft auf die bereits gesetzte
  // Verarbeitungssperre und bekommt KEINE Zeile zurück (siehe reserveChatTurn-SQL: `WHERE ...
  // processing_started_at IS NULL OR ... < now() - interval '35 seconds'`). In einer echten
  // Postgres-Instanz entscheidet die Reihenfolge, WER das ist - für den Verlierer-Pfad (hier
  // deterministisch nachgestellt) darf in jedem Fall höchstens EIN Anthropic-Aufruf insgesamt
  // stattfinden.
  it('E.4/E.6: zwei parallele Requests auf dieselbe Sitzung verursachen höchstens einen KI-Aufruf', async () => {
    let reserveCallCount = 0
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM rate_limit_hits') && sql.includes('COUNT')) return { rows: [{ count: 0 }] }
      if (sql.includes('INSERT INTO rate_limit_hits')) return {}
      if (sql.includes('UPDATE project_chat_sessions') && sql.includes('message_count = message_count + 1')) {
        reserveCallCount += 1
        // Nur der ERSTE Aufruf gewinnt den Lock - der zweite (parallele/doppelte) bekommt keine Zeile.
        if (reserveCallCount === 1) {
          return { rows: [{ message_count: 2, history: [], known_slots: {} }] }
        }
        return { rows: [] }
      }
      if (sql.includes('UPDATE project_chat_sessions')) return { rows: [] }
      return { rows: [] }
    })
    generateFollowUpQuestionMock.mockResolvedValue({
      done: false,
      message: 'Weiter...',
      knownSlots: { title: null, gewerk: null, plz: null, ort: null, deadline: null },
    })

    const [res1, res2] = await Promise.all([
      POST(req({ sessionId: SESSION_ID, message: 'Erste Nachricht' })),
      POST(req({ sessionId: SESSION_ID, message: 'Zweite (parallele) Nachricht' })),
    ])

    const statuses = [res1.status, res2.status].sort()
    expect(statuses).toEqual([200, 410])
    expect(generateFollowUpQuestionMock).toHaveBeenCalledTimes(1)
  })

  // Test E.5: ein fehlgeschlagener Anthropic-Aufruf löst die Verarbeitungssperre (releaseChatTurnLock),
  // behält aber den bereits verbrauchten Nachrichtenplatz (keine message_count-Rücksetzung, keine
  // automatische/unkontrollierte Wiederholung durch die Route selbst).
  it('E.5: ein fehlgeschlagener KI-Aufruf löst die Sperre, ohne message_count zurückzusetzen oder automatisch zu wiederholen', async () => {
    setupDb({ hasSessionId: true, reserveReturnsRow: true, reserveMessageCount: 3 })
    generateFollowUpQuestionMock.mockRejectedValue(new Error('Anthropic down'))

    const res = await POST(req({ sessionId: SESSION_ID, message: 'Hallo' }))
    expect(res.status).toBe(500)
    expect(generateFollowUpQuestionMock).toHaveBeenCalledTimes(1)

    // releaseChatTurnLock: UPDATE ... SET processing_started_at = NULL WHERE id = $1 - OHNE
    // Veränderung von message_count/history/known_slots.
    const releaseCall = queryMock.mock.calls.find(
      ([sql]) => sql.includes('UPDATE project_chat_sessions') && sql.includes('processing_started_at = NULL') && !sql.includes('message_count')
    )
    expect(releaseCall).toBeDefined()
  })

  it('erzwingt den Abschluss, sobald 6 Nachrichten erreicht sind - auch wenn die KI selbst "done: false" meldet', async () => {
    setupDb({ hasSessionId: true, reserveMessageCount: 6 })
    generateFollowUpQuestionMock.mockResolvedValue({
      done: false,
      message: 'Noch eine Frage...',
      knownSlots: { title: 'Bad renovieren', gewerk: 'Sanitär & Heizung', plz: '10115', ort: 'Berlin', deadline: null },
    })
    generateLeistungsverzeichnisMock.mockResolvedValue({ items: [], estimatedCostMin: null, estimatedCostMax: null })

    const res = await POST(req({ sessionId: SESSION_ID, message: 'Noch eine Antwort' }))
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.done).toBe(true)
  })

  it('ruft nach Abschluss die bestehende, unveränderte generateLeistungsverzeichnis() auf und löscht danach die Sitzung', async () => {
    setupDb({})
    generateFollowUpQuestionMock.mockResolvedValue({
      done: true,
      message: 'Fertig!',
      knownSlots: { title: 'Bad renovieren', gewerk: 'Sanitär & Heizung', plz: '10115', ort: 'Berlin', deadline: null },
    })
    generateLeistungsverzeichnisMock.mockResolvedValue({
      items: [{ gewerk: 'Sanitär & Heizung', title: 'Bad komplett', description: 'Fliesen, Sanitär' }],
      estimatedCostMin: 5000,
      estimatedCostMax: 8000,
    })

    const res = await POST(req({ message: 'Bad in Berlin 10115 renovieren, Sanitär und Heizung.' }))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.done).toBe(true)
    expect(json.items).toHaveLength(1)
    expect(generateLeistungsverzeichnisMock).toHaveBeenCalledOnce()
    expect(queryMock.mock.calls.some(([sql]) => sql.includes('DELETE FROM project_chat_sessions'))).toBe(true)
  })

  it('lehnt eine Nachricht über 500 Zeichen ab (400), ohne die DB anzufragen', async () => {
    const res = await POST(req({ message: 'A'.repeat(501) }))
    expect(res.status).toBe(400)
    expect(queryMock).not.toHaveBeenCalled()
  })

  // Test E.8 (Teilaspekt route.ts): ein fehlgeschlagener KI-Aufruf loggt ausschließlich sessionId +
  // Vorgangsname - KEINEN Chat-Inhalt (Nachrichtentext/Verlauf landet nirgends im Log-Aufruf).
  it('E.8: ein fehlgeschlagener KI-Aufruf loggt keine Chat-Inhalte (nur sessionId/Vorgangsname)', async () => {
    setupDb({ hasSessionId: true })
    generateFollowUpQuestionMock.mockRejectedValue(new Error('Anthropic down'))

    const loggerModule = await import('@/lib/observability/logger')
    const logSpy = vi.spyOn(loggerModule, 'logEvent')

    await POST(req({ sessionId: SESSION_ID, message: 'Mein Name ist Max Mustermann, Tel. 0151-23456789' }))

    const chatFailLog = logSpy.mock.calls.find(([event]) => event === 'project_chat_followup_failed')
    expect(chatFailLog).toBeDefined()
    const fields = chatFailLog![2] as Record<string, unknown>
    expect(fields).toEqual({ operation: 'project_chat', sessionId: SESSION_ID })
    expect(JSON.stringify(fields)).not.toContain('Max Mustermann')
    expect(JSON.stringify(fields)).not.toContain('0151')
  })
})

describe('Rollen-Rückfallebene: POST /api/jobs lehnt Nicht-Auftraggeber unabhängig vom Chat-Flow ab', () => {
  beforeEach(() => {
    queryMock.mockReset()
    getCurrentUserMock.mockReset()
  })

  it('gibt 403 zurück, wenn ein über den Chat eingeloggtes Unternehmer-Konto einen Auftrag anlegen will', async () => {
    getCurrentUserMock.mockResolvedValue({ id: 'u1', role: 'subunternehmer', accountStatus: 'active' })
    const res = await createJob(
      new NextRequest('http://localhost/api/jobs', {
        method: 'POST',
        body: JSON.stringify({ title: 'Bad renovieren', gewerk: 'Sanitär & Heizung', plz: '10115', ort: 'Berlin', description: 'Ausreichend lange Beschreibung.' }),
        headers: { 'content-type': 'application/json' },
      })
    )
    expect(res.status).toBe(403)
  })
})
