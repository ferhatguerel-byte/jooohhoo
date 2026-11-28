import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { generateLeistungsverzeichnis } from '@/lib/ai'

/**
 * Phase 5 – der Anthropic-Fetch-Aufruf hatte bislang kein explizites Timeout und keinen
 * try/catch um Netzwerk-/Abort-Fehler: ein hängender Request wäre ungefangen bis zum
 * Plattform-Timeout durchgelaufen statt mit einer verständlichen Fehlermeldung zurückzukehren.
 */
describe('generateLeistungsverzeichnis', () => {
  const originalApiKey = process.env.ANTHROPIC_API_KEY

  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key'
  })

  afterEach(() => {
    process.env.ANTHROPIC_API_KEY = originalApiKey
    vi.unstubAllGlobals()
  })

  it('parses a valid Anthropic response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          content: [{ text: '{"items": [{"gewerk": "Elektro", "title": "Elektroinstallation", "description": "Neuverkabelung"}], "estimatedCostMin": 1000, "estimatedCostMax": 2000}' }],
        }),
      })
    )

    const result = await generateLeistungsverzeichnis('Beschreibung meines Projekts')
    expect(result.items).toHaveLength(1)
    expect(result.items[0].title).toBe('Elektroinstallation')
    expect(result.estimatedCostMin).toBe(1000)
  })

  it('throws a generic error when the network request fails or times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation was aborted.', 'TimeoutError'))
    )

    await expect(generateLeistungsverzeichnis('Beschreibung meines Projekts')).rejects.toThrow(
      'Leistungsverzeichnis konnte nicht generiert werden'
    )
  })

  it('throws a generic error on a non-ok HTTP response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'internal error' })
    )

    await expect(generateLeistungsverzeichnis('Beschreibung meines Projekts')).rejects.toThrow(
      'Leistungsverzeichnis konnte nicht generiert werden'
    )
  })

  // Phase KI-Auftragsassistent 1.2 (Sicherheitskorrektur, Abschnitt C/E.8): die frühere
  // `console.error('Anthropic API Fehler:', res.status, errText)` wurde entfernt, weil der
  // Anthropic-Antworttext in seltenen Fällen (z.B. bestimmte Validierungsfehler) einen Ausschnitt
  // der übermittelten, potenziell personenbezogenen Nutzereingabe zitieren könnte. Dieser Test
  // stellt sicher, dass der Antworttext einer Fehlerantwort an KEINER Stelle mehr gelesen oder
  // protokolliert wird - nur der nackte HTTP-Status.
  it('E.8: liest/loggt bei einer Fehlerantwort NIEMALS den Anthropic-Antworttext (nur den HTTP-Status)', async () => {
    const textMock = vi.fn().mockResolvedValue('enthält evtl. einen Ausschnitt der Nutzereingabe: "Mein Name ist Max Mustermann"')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429, text: textMock }))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(generateLeistungsverzeichnis('Beschreibung meines Projekts')).rejects.toThrow(
      'Leistungsverzeichnis konnte nicht generiert werden'
    )

    expect(textMock).not.toHaveBeenCalled()
    for (const call of errorSpy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain('Max Mustermann')
    }
  })
})
