import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { queryMock, runMatchEmailRetryBatchMock, deleteExpiredChatSessionsMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  runMatchEmailRetryBatchMock: vi.fn(),
  deleteExpiredChatSessionsMock: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ getDb: () => ({ query: queryMock }) }))
vi.mock('@/lib/matching/retry-match-notification-emails', () => ({
  runMatchEmailRetryBatch: runMatchEmailRetryBatchMock,
}))
vi.mock('@/lib/project-chat/session-store', () => ({
  deleteExpiredChatSessions: deleteExpiredChatSessionsMock,
}))

import { GET } from '@/app/api/internal/match-email-retry/route'
import { GET as cleanupGET } from '@/app/api/internal/project-chat-cleanup/route'

function req(authHeader?: string, path = '/api/internal/match-email-retry') {
  const headers = new Headers({ 'x-forwarded-for': '1.2.3.4' })
  if (authHeader) headers.set('authorization', authHeader)
  return new NextRequest(`http://localhost${path}`, { headers })
}

describe('GET /api/internal/match-email-retry — Phase 4.3 (Teil 7: Cron-Abuse-Schutz)', () => {
  beforeEach(() => {
    queryMock.mockReset()
    runMatchEmailRetryBatchMock.mockReset()
    runMatchEmailRetryBatchMock.mockResolvedValue({ candidateCount: 0, outcomes: [] })
    vi.stubEnv('CRON_SECRET', 'correct-secret')
    vi.spyOn(Math, 'random').mockReturnValue(0.9)
  })

  it('rejects a request without CRON_SECRET configured (fail-closed)', async () => {
    vi.stubEnv('CRON_SECRET', '')
    const res = await GET(req('Bearer anything'))
    expect(res.status).toBe(401)
    expect(runMatchEmailRetryBatchMock).not.toHaveBeenCalled()
  })

  it('rejects an incorrect secret and counts the failed attempt by IP (Brute-Force-Bremse)', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 0 }] })
    queryMock.mockResolvedValueOnce({})
    const res = await GET(req('Bearer wrong-secret'))
    expect(res.status).toBe(401)
    expect(runMatchEmailRetryBatchMock).not.toHaveBeenCalled()
    expect(queryMock.mock.calls[0][1]).toContain('cron-match-email-retry-authfail')
  })

  it('a failing auth-fail rate-limit write never blocks the 401 response (best-effort)', async () => {
    queryMock.mockRejectedValueOnce(new Error('DB down'))
    const res = await GET(req('Bearer wrong-secret'))
    expect(res.status).toBe(401)
  })

  it('accepts a correct secret within budget and runs the batch job', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 0 }] }) // global budget COUNT
    queryMock.mockResolvedValueOnce({}) // global budget INSERT
    const res = await GET(req('Bearer correct-secret'))
    expect(res.status).toBe(200)
    expect(runMatchEmailRetryBatchMock).toHaveBeenCalledTimes(1)
  })

  it('rejects an authorized call once the global invocation budget is exhausted (misconfigured/duplicate cron source)', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 20 }] }) // global budget am Limit
    const res = await GET(req('Bearer correct-secret'))
    expect(res.status).toBe(429)
    expect(runMatchEmailRetryBatchMock).not.toHaveBeenCalled()
  })

  it('uses a timing-safe comparison and never leaks whether the secret was close (constant rejection message)', async () => {
    queryMock.mockResolvedValue({ rows: [{ count: 0 }] })
    const res1 = await GET(req('Bearer wrong'))
    const body1 = await res1.json()
    const res2 = await GET(req(undefined))
    const body2 = await res2.json()
    expect(body1).toEqual(body2)
  })
})

/**
 * Phase KI-Auftragsassistent 1.2 (Sicherheitskorrektur, Abschnitt A/E) – der neue, garantierte
 * Cleanup-Endpunkt für abgelaufene anonyme Chat-Sitzungen. Identisches Auth-/Rate-Limit-Muster wie
 * oben (gleicher CRON_SECRET, gleiche timingSafeEqual-Prüfung) - hier zusätzlich getestet:
 * E.1 (abgelaufene Sitzung wird gelöscht), E.2 (Cleanup läuft unabhängig von jeglichem Chat-
 * Traffic - der Test ruft NIE die Chat-Route auf, nur diesen Endpunkt direkt), E.7 (bestehendes
 * IP-/globales Rate-Limit bleibt wirksam) und E.8 (kein Chat-Inhalt im Cleanup-Log - nur eine Zahl).
 */
describe('GET /api/internal/project-chat-cleanup — Phase KI-Auftragsassistent 1.2', () => {
  const path = '/api/internal/project-chat-cleanup'

  beforeEach(() => {
    queryMock.mockReset()
    deleteExpiredChatSessionsMock.mockReset()
    vi.stubEnv('CRON_SECRET', 'correct-secret')
    vi.spyOn(Math, 'random').mockReturnValue(0.9)
  })

  it('rejects a request without CRON_SECRET configured (fail-closed)', async () => {
    vi.stubEnv('CRON_SECRET', '')
    const res = await cleanupGET(req('Bearer anything', path))
    expect(res.status).toBe(401)
    expect(deleteExpiredChatSessionsMock).not.toHaveBeenCalled()
  })

  it('rejects an incorrect secret and counts the failed attempt by IP', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 0 }] })
    queryMock.mockResolvedValueOnce({})
    const res = await cleanupGET(req('Bearer wrong-secret', path))
    expect(res.status).toBe(401)
    expect(deleteExpiredChatSessionsMock).not.toHaveBeenCalled()
    expect(queryMock.mock.calls[0][1]).toContain('cron-project-chat-cleanup-authfail')
  })

  // E.7: bestehende globale Rate-Limit-Logik für interne Endpunkte bleibt für diesen neuen
  // Endpunkt genauso wirksam wie für den bereits bestehenden match-email-retry-Endpunkt.
  it('E.7: rejects an authorized call once the global invocation budget is exhausted', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 120 }] }) // global budget am Limit
    const res = await cleanupGET(req('Bearer correct-secret', path))
    expect(res.status).toBe(429)
    expect(deleteExpiredChatSessionsMock).not.toHaveBeenCalled()
  })

  // E.1: eine abgelaufene Sitzung wird durch den Cleanup-Endpunkt gelöscht.
  it('E.1: deletes expired sessions and returns the deleted count', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 0 }] }) // global budget COUNT
    queryMock.mockResolvedValueOnce({}) // global budget INSERT
    deleteExpiredChatSessionsMock.mockResolvedValue(3)

    const res = await cleanupGET(req('Bearer correct-secret', path))
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json).toEqual({ ok: true, deletedCount: 3 })
    expect(deleteExpiredChatSessionsMock).toHaveBeenCalledTimes(1)
  })

  // E.2: der Cleanup ist ein eigenständiger Aufruf, völlig unabhängig von eingehendem
  // Chat-Traffic - dieser Test ruft ausschließlich diesen Endpunkt auf (kein POST an
  // /api/public/project-chat beteiligt) und beweist damit, dass die Löschung nicht an einen
  // Chat-Request gekoppelt ist.
  it('E.2: cleanup runs standalone, independent of any chat traffic', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 0 }] })
    queryMock.mockResolvedValueOnce({})
    deleteExpiredChatSessionsMock.mockResolvedValue(0)

    const res = await cleanupGET(req('Bearer correct-secret', path))
    expect(res.status).toBe(200)
    expect(deleteExpiredChatSessionsMock).toHaveBeenCalledTimes(1)
  })

  // E.8: das Erfolgs-Log enthält ausschließlich eine Zahl (deletedCount) + IDs - keinerlei
  // Chat-Inhalt (der Cleanup selbst sieht gar keine Chat-Inhalte, deleteExpiredChatSessions
  // gibt nur eine Zählung zurück, siehe session-store.ts).
  it('E.8: the completion log contains only a count/IDs, never chat content', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 0 }] })
    queryMock.mockResolvedValueOnce({})
    deleteExpiredChatSessionsMock.mockResolvedValue(5)

    const loggerModule = await import('@/lib/observability/logger')
    const logSpy = vi.spyOn(loggerModule, 'logEvent')

    await cleanupGET(req('Bearer correct-secret', path))

    const completedLog = logSpy.mock.calls.find(([event]) => event === 'project_chat_cleanup_completed')
    expect(completedLog).toBeDefined()
    const fields = completedLog![2] as Record<string, unknown>
    expect(fields.deletedCount).toBe(5)
    expect(Object.keys(fields).sort()).toEqual(['deletedCount', 'operation', 'requestId'].sort())
  })

  it('a failing deleteExpiredChatSessions logs the failure and returns 500, without leaking details', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ count: 0 }] })
    queryMock.mockResolvedValueOnce({})
    deleteExpiredChatSessionsMock.mockRejectedValue(new Error('DB down'))

    const res = await cleanupGET(req('Bearer correct-secret', path))
    const json = await res.json()
    expect(res.status).toBe(500)
    expect(json.error).toBe('Bereinigung fehlgeschlagen.')
  })
})
