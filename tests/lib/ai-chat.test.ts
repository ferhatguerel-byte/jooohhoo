import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { generateFollowUpQuestion } from '@/lib/ai-chat'

/**
 * Phase KI-Auftragsassistent 1.0 – analog zu tests/lib/ai-generate-lv.test.ts, aber für die neue,
 * kleinere Dialog-Entscheidungsfunktion (Rückfrage vs. fertig + bekannte Slots).
 */
describe('generateFollowUpQuestion', () => {
  const originalApiKey = process.env.ANTHROPIC_API_KEY

  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key'
  })

  afterEach(() => {
    process.env.ANTHROPIC_API_KEY = originalApiKey
    vi.unstubAllGlobals()
  })

  it('parst eine Rückfrage (done: false) korrekt', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          content: [{ text: '{"done": false, "message": "In welcher Stadt soll es stattfinden?", "knownSlots": {"title": "Bad renovieren", "gewerk": null, "plz": null, "ort": null, "deadline": null}}' }],
        }),
      })
    )

    const result = await generateFollowUpQuestion([{ role: 'user', content: 'Ich möchte mein Bad renovieren.' }])
    expect(result.done).toBe(false)
    expect(result.message).toBe('In welcher Stadt soll es stattfinden?')
    expect(result.knownSlots.title).toBe('Bad renovieren')
    expect(result.knownSlots.gewerk).toBeNull()
  })

  it('parst ein fertiges Ergebnis (done: true) mit allen Slots', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          content: [{
            text: '{"done": true, "message": "Danke, das reicht erstmal!", "knownSlots": {"title": "Bad renovieren", "gewerk": "Sanitär & Heizung", "plz": "10115", "ort": "Berlin", "deadline": null}}',
          }],
        }),
      })
    )

    const result = await generateFollowUpQuestion([{ role: 'user', content: 'Bad in Berlin 10115 renovieren, Sanitär.' }])
    expect(result.done).toBe(true)
    expect(result.knownSlots).toEqual({ title: 'Bad renovieren', gewerk: 'Sanitär & Heizung', plz: '10115', ort: 'Berlin', deadline: null })
  })

  it('verwirft ein nicht erlaubtes Gewerk (setzt es auf null statt es zu übernehmen)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          content: [{ text: '{"done": true, "message": "Fertig.", "knownSlots": {"title": "X", "gewerk": "Erfundenes Gewerk", "plz": "10115", "ort": "Berlin", "deadline": null}}' }],
        }),
      })
    )

    const result = await generateFollowUpQuestion([{ role: 'user', content: 'X' }])
    expect(result.knownSlots.gewerk).toBeNull()
  })

  it('wirft einen klaren Fehler, wenn "message" fehlt oder leer ist', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ content: [{ text: '{"done": false, "message": "", "knownSlots": {}}' }] }),
      })
    )

    await expect(generateFollowUpQuestion([{ role: 'user', content: 'X' }])).rejects.toThrow(
      'Unerwartetes Antwortformat'
    )
  })

  it('wirft einen generischen Fehler bei Netzwerk-/Timeout-Problemen', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'TimeoutError')))

    await expect(generateFollowUpQuestion([{ role: 'user', content: 'X' }])).rejects.toThrow(
      'Der Chat-Assistent antwortet gerade nicht'
    )
  })

  it('wirft einen generischen Fehler bei einer nicht-ok HTTP-Antwort', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }))

    await expect(generateFollowUpQuestion([{ role: 'user', content: 'X' }])).rejects.toThrow(
      'Der Chat-Assistent antwortet gerade nicht'
    )
  })

  it('wirft einen Fehler ohne ANTHROPIC_API_KEY', async () => {
    delete process.env.ANTHROPIC_API_KEY
    await expect(generateFollowUpQuestion([{ role: 'user', content: 'X' }])).rejects.toThrow(
      'ANTHROPIC_API_KEY fehlt'
    )
  })
})
