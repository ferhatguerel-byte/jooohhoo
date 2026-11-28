import { test, expect, type Page, type Route } from '@playwright/test'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { registerSubunternehmer, uniqueEmail, resetRateLimits, db } from './helpers'

/**
 * Phase KI-Auftragsassistent 1.0 – E2E-Abdeckung für den anonymen Chat-Assistenten.
 *
 * Diese Sandbox hat weder einen echten ANTHROPIC_API_KEY noch einen echten BLOB_READ_WRITE_TOKEN
 * (Vercel Blob) - beide sind bezahlte externe Dienste, die hier nicht real verfügbar sind. Damit
 * der Ablauf trotzdem ECHT gegen den Browser/Server getestet werden kann (nicht nur gemockt wie
 * in den Vitest-Routen-Tests), wird AUSSCHLIESSLICH der KI-Chat-Endpunkt
 * (`/api/public/project-chat`) über `page.route()` abgefangen - Registrierung, Login, Auftrags-
 * erstellung und Matching laufen danach unverändert gegen die echte lokale Test-Datenbank.
 * Der Foto-Upload-Test fängt zusätzlich `/api/upload` ab, um das Fehlschlagen/die Wiederaufnahme
 * zu simulieren, ohne einen echten Blob-Store zu benötigen.
 */

async function mockChatEndpoint(page: Page) {
  let callCount = 0
  await page.route('**/api/public/project-chat', async (route: Route) => {
    callCount += 1
    if (callCount === 1) {
      await route.fulfill({
        json: {
          sessionId: 'e2e-mock-session',
          done: false,
          message: 'In welcher Stadt und mit welcher Postleitzahl soll es stattfinden?',
          knownSlots: { title: 'Bad renovieren', gewerk: null, plz: null, ort: null, deadline: null },
        },
      })
      return
    }
    await route.fulfill({
      json: {
        done: true,
        message: 'Danke, das sollte erstmal reichen!',
        knownSlots: { title: 'Bad renovieren', gewerk: 'Sanitär & Heizung', plz: '10115', ort: 'Berlin', deadline: null },
        description: 'Ich möchte mein Bad komplett renovieren lassen, inklusive neuer Fliesen und Sanitär.',
        items: [],
        estimatedCostMin: null,
        estimatedCostMax: null,
      },
    })
  })
}

async function runChatToSummary(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /Projekt im Chat mit KI beschreiben/ }).click()
  await page.getByLabel('Ihre Nachricht').fill('Ich möchte mein Bad komplett renovieren lassen.')
  await page.getByLabel('Ihre Nachricht').press('Enter')
  await expect(page.getByText(/In welcher Stadt/)).toBeVisible()

  await page.getByLabel('Ihre Nachricht').fill('10115 Berlin, neue Fliesen und Sanitär.')
  await page.getByLabel('Ihre Nachricht').press('Enter')
  await expect(page.getByText('Ihr Auftrag – bitte prüfen')).toBeVisible()
}

test.describe('KI-Auftragsassistent (anonymer Chat)', () => {
  test.beforeAll(async () => {
    await resetRateLimits()
  })

  test('vollständiger Ablauf: Chat -> Zusammenfassung -> Registrierung -> Auftrag sichtbar im Dashboard', async ({ page }) => {
    await mockChatEndpoint(page)
    await runChatToSummary(page)

    await page.getByRole('button', { name: 'Weiter zur Registrierung' }).click()
    await expect(page.getByRole('button', { name: 'Neu registrieren' })).toBeVisible()

    const email = uniqueEmail('chat-ag')
    await page.getByLabel('Ihr Name').fill('Chat Test AG')
    await page.getByLabel('E-Mail-Adresse').fill(email)
    await page.getByLabel('Passwort').fill('sicheres-passwort-123')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Auftrag erstellen' }).click()

    await page.waitForURL('**/dashboard/auftraege**')
    await expect(page.getByText('Bad renovieren')).toBeVisible()
  })

  test('Foto-Upload schlägt einmal fehl - Wiederaufnahme ohne erneute Registrierung oder Datenverlust', async ({ page }) => {
    await mockChatEndpoint(page)
    const email = uniqueEmail('chat-ag-retry')

    // Der simulierte Upload muss - genau wie der echte /api/upload-Endpunkt - eine Zeile in
    // private_files anlegen, sonst lehnt das echte, unveränderte POST /api/jobs die Datei beim
    // Erstellungs-Besitzcheck zu Recht ab (siehe src/app/api/jobs/route.ts). Kein echter Vercel-
    // Blob-Store in dieser Sandbox verfügbar - nur der Blob-Upload selbst wird übersprungen, die
    // Datenbankseite bleibt real.
    let uploadAttempt = 0
    await page.route('**/api/upload', async (route: Route) => {
      uploadAttempt += 1
      if (uploadAttempt === 1) {
        await route.fulfill({ status: 500, json: { error: 'Simulierter Upload-Fehler.' } })
        return
      }
      const userResult = await db().query('SELECT id FROM users WHERE email = $1', [email])
      const userId = userResult.rows[0].id
      const inserted = await db().query(
        `INSERT INTO private_files (pathname, original_name, content_type, size_bytes, uploaded_by, purpose)
         VALUES ($1, $2, $3, $4, $5, 'job_attachment') RETURNING id`,
        [`private/job_attachment/${userId}/e2e-test.jpg`, 'e2e-upload-test.jpg', 'image/jpeg', 4, userId]
      )
      await route.fulfill({ json: { fileId: inserted.rows[0].id, name: 'e2e-upload-test.jpg' } })
    })

    await runChatToSummary(page)

    // Foto auswählen (nur lokal gehalten, noch kein Upload).
    const tmpFile = join(__dirname, 'fixtures', 'e2e-upload-test.jpg')
    writeFileSync(tmpFile, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
    await page.locator('input[type="file"]').setInputFiles(tmpFile)
    await expect(page.getByText('e2e-upload-test.jpg')).toBeVisible()

    await page.getByRole('button', { name: 'Weiter zur Registrierung' }).click()
    await page.getByLabel('Ihr Name').fill('Chat Retry AG')
    await page.getByLabel('E-Mail-Adresse').fill(email)
    await page.getByLabel('Passwort').fill('sicheres-passwort-123')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Auftrag erstellen' }).click()

    // Erster Versuch: Upload schlägt fehl (simuliert) - Konto ist zu diesem Zeitpunkt aber bereits
    // angelegt (Registrierung war der erste Schritt und ist bereits durchgelaufen).
    await expect(page.getByText(/Simulierter Upload-Fehler/)).toBeVisible()

    // Erneuter Versuch: KEINE erneute Registrierung nötig (E-Mail-Feld wird nicht erneut
    // validiert/abgelehnt als "bereits registriert"), Formulardaten sind unverändert vorhanden.
    await expect(page.getByLabel('E-Mail-Adresse')).toHaveValue(email)
    await page.getByRole('button', { name: 'Erneut versuchen' }).click()

    await page.waitForURL('**/dashboard/auftraege**')
    await expect(page.getByText('Bad renovieren')).toBeVisible()

    unlinkSync(tmpFile)
  })

  test('bestehendes Unternehmer-Konto erhält eine klare Fehlermeldung statt eines generischen Fehlers', async ({ page }) => {
    const unEmail = uniqueEmail('chat-un')
    const password = 'sicheres-passwort-123'
    await registerSubunternehmer(page, { email: unEmail, password, companyName: 'Chat UN GmbH', gewerk: 'Trockenbau' })
    await page.context().clearCookies()

    await mockChatEndpoint(page)
    await runChatToSummary(page)

    await page.getByRole('button', { name: 'Weiter zur Registrierung' }).click()
    await page.getByRole('button', { name: 'Bereits registriert' }).click()
    await page.getByLabel('E-Mail-Adresse').fill(unEmail)
    await page.getByLabel('Passwort').fill(password)
    await page.getByRole('button', { name: 'Auftrag erstellen' }).click()

    await expect(page.getByText('Dieser Assistent ist nur für Auftraggeber. Ihr Konto ist als Unternehmer registriert.')).toBeVisible()
  })
})
