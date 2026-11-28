import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Phase KI-Auftragsassistent 1.2 (Sicherheitskorrektur, Abschnitt B/E) – unmittelbare Unit-Tests
 * für die neue RESERVE/COMMIT/RELEASE-API in session-store.ts. Die eigentliche, echte Nebenläufig-
 * keits-Sicherheit (Row-Lock gegen Postgres) wurde zusätzlich empirisch mit mehreren parallelen
 * psql-Verbindungen gegen eine lokale Postgres-Instanz verifiziert (siehe Abschlussbericht) - mit
 * gemocktem `db.query` lässt sich das nicht wiederholen. Diese Tests sichern stattdessen das SQL
 * selbst ab: die WHERE-Klausel MUSS Limit-Prüfung UND Sperr-Prüfung UND IP-Bindung UND
 * Ablauf-Prüfung in einem einzigen atomaren Statement kombinieren - eine versehentliche Aufteilung
 * in mehrere Statements würde die Atomaritätsgarantie wieder zerstören, ohne dass ein reiner
 * Verhaltenstest mit immer "erfolgreichem" Mock das bemerken würde.
 */

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }))
vi.mock('@/lib/db', () => ({ getDb: () => ({ query: queryMock }) }))

import {
  createAndReserveChatSession,
  reserveChatTurn,
  commitChatTurn,
  releaseChatTurnLock,
  deleteChatSession,
  deleteExpiredChatSessions,
} from '@/lib/project-chat/session-store'

describe('reserveChatTurn — Phase 1.2 Abschnitt B (RESERVE vor jedem Anthropic-Aufruf)', () => {
  beforeEach(() => {
    queryMock.mockReset()
  })

  it('ein einziges atomares UPDATE prüft/erhöht message_count UND prüft/setzt die Verarbeitungssperre gleichzeitig', async () => {
    queryMock.mockResolvedValue({ rows: [{ message_count: 2, history: [], known_slots: {} }] })
    await reserveChatTurn('session-1', '203.0.113.5')

    expect(queryMock).toHaveBeenCalledTimes(1)
    const [sql, params] = queryMock.mock.calls[0]
    expect(sql).toContain('message_count = message_count + 1')
    expect(sql).toContain('processing_started_at = now()')
    expect(sql).toContain('ip = $2')
    expect(sql).toContain('message_count < $3')
    expect(sql).toContain('processing_started_at IS NULL OR processing_started_at < now() - interval')
    expect(sql).toContain('RETURNING message_count, history, known_slots')
    expect(params).toEqual(['session-1', '203.0.113.5', 6])
  })

  it('liefert ok:false, wenn das UPDATE keine Zeile trifft (Limit erreicht, fremde IP, abgelaufen ODER aktuell gesperrt)', async () => {
    queryMock.mockResolvedValue({ rows: [] })
    const result = await reserveChatTurn('session-1', '203.0.113.5')
    expect(result).toEqual({ ok: false })
  })

  it('liefert bei Erfolg messageCount/history/knownSlots zurück', async () => {
    queryMock.mockResolvedValue({
      rows: [{ message_count: 4, history: [{ role: 'user', content: 'Bad renovieren' }], known_slots: { title: 'Bad renovieren' } }],
    })
    const result = await reserveChatTurn('session-1', '203.0.113.5')
    expect(result).toEqual({
      ok: true,
      messageCount: 4,
      history: [{ role: 'user', content: 'Bad renovieren' }],
      knownSlots: { title: 'Bad renovieren' },
    })
  })
})

describe('createAndReserveChatSession', () => {
  beforeEach(() => queryMock.mockReset())

  it('legt eine neue Sitzung an und reserviert im selben Schritt den ersten Platz (message_count=1, Sperre gesetzt)', async () => {
    queryMock.mockResolvedValue({ rows: [{ id: 'session-42', message_count: 1 }] })
    const result = await createAndReserveChatSession('203.0.113.5')

    expect(result).toEqual({ id: 'session-42', messageCount: 1 })
    const [sql, params] = queryMock.mock.calls[0]
    expect(sql).toContain('processing_started_at')
    expect(sql).toContain('VALUES ($1, 1,')
    expect(params[0]).toBe('203.0.113.5')
  })
})

describe('commitChatTurn / releaseChatTurnLock', () => {
  beforeEach(() => queryMock.mockReset())

  it('commitChatTurn schreibt Verlauf/Slots fest und löst die Sperre', async () => {
    await commitChatTurn('session-1', [{ role: 'user', content: 'Hallo' }], { title: null, gewerk: null, plz: null, ort: null, deadline: null })
    const [sql] = queryMock.mock.calls[0]
    expect(sql).toContain('history = $2')
    expect(sql).toContain('known_slots = $3')
    expect(sql).toContain('processing_started_at = NULL')
  })

  // E.5: releaseChatTurnLock verändert NIEMALS message_count - der verbrauchte Platz bleibt
  // verbraucht (ein bereits an Anthropic gesendeter Request lässt sich nicht rückgängig machen).
  it('E.5: releaseChatTurnLock löst NUR die Sperre, ohne message_count/history/known_slots anzufassen', async () => {
    await releaseChatTurnLock('session-1')
    const [sql, params] = queryMock.mock.calls[0]
    expect(sql).not.toContain('message_count')
    expect(sql).not.toContain('history')
    expect(sql).not.toContain('known_slots')
    expect(sql).toContain('processing_started_at = NULL')
    expect(params).toEqual(['session-1'])
  })
})

describe('deleteChatSession / deleteExpiredChatSessions', () => {
  beforeEach(() => queryMock.mockReset())

  it('deleteChatSession löscht sofort per id', async () => {
    await deleteChatSession('session-1')
    const [sql, params] = queryMock.mock.calls[0]
    expect(sql).toContain('DELETE FROM project_chat_sessions WHERE id = $1')
    expect(params).toEqual(['session-1'])
  })

  // E.1: abgelaufene Sitzungen werden gelöscht, die Rückgabe ist ausschließlich eine Zahl.
  it('E.1: deleteExpiredChatSessions löscht anhand des TTL-Ablaufs und gibt nur die Anzahl zurück', async () => {
    queryMock.mockResolvedValue({ rowCount: 7 })
    const count = await deleteExpiredChatSessions()
    expect(count).toBe(7)
    const [sql] = queryMock.mock.calls[0]
    expect(sql).toContain('DELETE FROM project_chat_sessions WHERE created_at < now()')
    expect(sql).not.toContain('RETURNING')
  })

  it('gibt 0 zurück, wenn rowCount null ist', async () => {
    queryMock.mockResolvedValue({ rowCount: null })
    const count = await deleteExpiredChatSessions()
    expect(count).toBe(0)
  })
})
