'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Sparkles, X, Send, Loader2, Paperclip, Trash2 } from 'lucide-react'
import { GEWERKE } from '@/lib/gewerke'

type Phase = 'closed' | 'chat' | 'summary' | 'auth' | 'error'

interface DisplayMessage {
  role: 'user' | 'assistant'
  content: string
}

interface DraftLineItem {
  gewerk: string
  title: string
  description: string
}

interface KnownSlots {
  title: string | null
  gewerk: string | null
  plz: string | null
  ort: string | null
  deadline: string | null
}

interface StagedFile {
  localId: string
  file: File
}

type AuthMode = 'register' | 'login'
type SubmitStep = 'idle' | 'auth' | 'upload' | 'job' | 'done'

const INTRO_MESSAGE =
  'Hallo! Beschreiben Sie kurz Ihr Bauprojekt – zum Beispiel: "Ich möchte mein Badezimmer renovieren." Ich stelle bei Bedarf ein paar kurze Rückfragen.'

/**
 * Phase KI-Auftragsassistent 1.0 – anonymer Chat vor Registrierung (nur für Auftraggeber).
 *
 * Sicherheits-/Datenschutzhinweise (siehe Freigabe):
 * - Der Chat-Verlauf hier ist NUR für die Anzeige, NICHT die Quelle der Wahrheit für das
 *   6-Nachrichten-Limit – das setzt ausschließlich der Server durch (siehe
 *   src/app/api/public/project-chat/route.ts + src/lib/project-chat/session-store.ts).
 * - Keine Speicherung in localStorage/sessionStorage – reiner React-State, verschwindet beim
 *   Schließen/Neuladen des Tabs.
 * - Fotos werden hier nur als native File-Objekte gehalten (noch kein Upload) – der tatsächliche
 *   Upload über das bestehende, unveränderte /api/upload läuft erst NACH erfolgreicher
 *   Registrierung/Anmeldung (siehe handleFinalSubmit).
 */
export default function ProjectChatAssistant() {
  const router = useRouter()
  const [phase, setPhase] = useState<Phase>('closed')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Chat
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<DisplayMessage[]>([{ role: 'assistant', content: INTRO_MESSAGE }])
  const [input, setInput] = useState('')
  const [knownSlots, setKnownSlots] = useState<KnownSlots>({ title: null, gewerk: null, plz: null, ort: null, deadline: null })

  // Zusammenfassung (editierbar)
  const [title, setTitle] = useState('')
  const [gewerk, setGewerk] = useState('')
  const [plz, setPlz] = useState('')
  const [ort, setOrt] = useState('')
  const [deadline, setDeadline] = useState('')
  const [description, setDescription] = useState('')
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([])
  const [estimatedCostMin, setEstimatedCostMin] = useState<number | null>(null)
  const [estimatedCostMax, setEstimatedCostMax] = useState<number | null>(null)
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([])

  // Registrierung/Login
  const [authMode, setAuthMode] = useState<AuthMode>('register')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)

  // Teilausfall-Wiederaufnahme: merkt sich, welcher Schritt zuletzt erfolgreich war, damit ein
  // erneuter Versuch nicht wieder von vorne beginnt (keine erneute Registrierung, keine
  // erneut hochgeladenen Dateien).
  const [submitStep, setSubmitStep] = useState<SubmitStep>('idle')
  const [uploadedFiles, setUploadedFiles] = useState<{ fileId: string; name: string }[]>([])

  function open() {
    setPhase('chat')
  }

  function closeAndReset() {
    setPhase('closed')
    setSessionId(null)
    setMessages([{ role: 'assistant', content: INTRO_MESSAGE }])
    setInput('')
    setError('')
    setSubmitStep('idle')
  }

  async function handleSend() {
    const text = input.trim()
    if (!text || loading) return
    setError('')
    setLoading(true)
    setMessages((prev) => [...prev, { role: 'user', content: text }])
    setInput('')

    try {
      const res = await fetch('/api/public/project-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sessionId || undefined, message: text }),
      })
      const json = await res.json()
      if (!res.ok) {
        if (json.expired) {
          setError('Diese Sitzung ist abgelaufen. Bitte beginnen Sie den Chat neu.')
          setPhase('error')
          return
        }
        throw new Error(json.error || 'Nachricht konnte nicht gesendet werden.')
      }

      setMessages((prev) => [...prev, { role: 'assistant', content: json.message }])
      setKnownSlots(json.knownSlots)

      if (json.done) {
        setTitle(json.knownSlots.title || '')
        setGewerk(json.knownSlots.gewerk || '')
        setPlz(json.knownSlots.plz || '')
        setOrt(json.knownSlots.ort || '')
        setDeadline(json.knownSlots.deadline || '')
        setDescription(json.description || '')
        setLineItems((json.items || []).map((i: DraftLineItem) => ({ ...i })))
        setEstimatedCostMin(json.estimatedCostMin ?? null)
        setEstimatedCostMax(json.estimatedCostMax ?? null)
        setSessionId(null)
        setPhase('summary')
      } else {
        setSessionId(json.sessionId)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unbekannter Fehler')
    } finally {
      setLoading(false)
    }
  }

  function updateLineItem(index: number, patch: Partial<DraftLineItem>) {
    setLineItems((prev) => prev.map((li, i) => (i === index ? { ...li, ...patch } : li)))
  }

  function removeLineItem(index: number) {
    setLineItems((prev) => prev.filter((_, i) => i !== index))
  }

  function handleFileSelect(fileList: FileList | null) {
    if (!fileList) return
    const next = Array.from(fileList).map((file) => ({ localId: crypto.randomUUID(), file }))
    setStagedFiles((prev) => [...prev, ...next])
  }

  function removeStagedFile(localId: string) {
    setStagedFiles((prev) => prev.filter((f) => f.localId !== localId))
  }

  function validateSummary(): string | null {
    if (!title.trim() || title.trim().length < 5) return 'Bitte geben Sie einen Titel mit mindestens 5 Zeichen an.'
    if (!gewerk) return 'Bitte wählen Sie ein Gewerk aus.'
    if (!plz.trim()) return 'Bitte geben Sie Ihre Postleitzahl an.'
    if (!ort.trim()) return 'Bitte geben Sie Ihren Ort an.'
    if (description.trim().length < 20) return 'Bitte beschreiben Sie Ihr Projekt etwas ausführlicher.'
    return null
  }

  async function handleFinalSubmit() {
    const validationError = validateSummary()
    if (validationError) {
      setError(validationError)
      return
    }
    if (authMode === 'register' && !acceptTerms) {
      setError('Bitte bestätigen Sie, dass Sie die AGB und die Datenschutzerklärung akzeptieren.')
      return
    }

    setError('')
    setLoading(true)
    try {
      // Schritt 1: Registrierung/Login - wird bei einem Retry übersprungen (submitStep bereits
      // vorangeschritten), damit kein zweites Konto angelegt bzw. keine erneute Eingabe nötig wird.
      if (submitStep === 'idle') {
        setSubmitStep('auth')
        if (authMode === 'register') {
          const res = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // role ist hier bewusst eine feste Konstante, nie aus dem Chat-Inhalt abgeleitet
            // (Freigabe: "ausschließlich Auftraggeber").
            body: JSON.stringify({ role: 'auftraggeber', companyName: name, email, password, plz, ort, acceptTerms: true }),
          })
          const json = await res.json()
          if (!res.ok) throw new Error(json.error || 'Registrierung fehlgeschlagen.')
        } else {
          const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password }),
          })
          const json = await res.json()
          if (!res.ok) throw new Error(json.error || 'Anmeldung fehlgeschlagen.')
        }
      }

      // Schritt 2: Fotos hochladen (bestehendes /api/upload) - bereits hochgeladene Dateien aus
      // einem vorherigen, teilweise fehlgeschlagenen Versuch werden nicht erneut gesendet.
      setSubmitStep('upload')
      const remaining = stagedFiles.filter((sf) => !uploadedFiles.some((u) => u.name === sf.file.name))
      const newlyUploaded: { fileId: string; name: string }[] = []
      for (const sf of remaining) {
        const formData = new FormData()
        formData.append('file', sf.file)
        formData.append('purpose', 'job_attachment')
        const res = await fetch('/api/upload', { method: 'POST', body: formData })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'Foto-Upload fehlgeschlagen.')
        newlyUploaded.push({ fileId: json.fileId, name: json.name })
      }
      const allUploaded = [...uploadedFiles, ...newlyUploaded]
      setUploadedFiles(allUploaded)

      // Schritt 3: Auftrag erstellen (bestehendes /api/jobs, unverändert) - löst dort automatisch
      // das bestehende Matching aus.
      setSubmitStep('job')
      const jobRes = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          gewerk,
          plz,
          ort,
          description,
          deadline: deadline || undefined,
          lineItems: lineItems.filter((li) => li.title.trim().length > 0),
          attachments: allUploaded,
          estimatedCostMin: estimatedCostMin ?? undefined,
          estimatedCostMax: estimatedCostMax ?? undefined,
        }),
      })
      const jobJson = await jobRes.json()
      if (!jobRes.ok) {
        if (jobRes.status === 403) {
          throw new Error('Dieser Assistent ist nur für Auftraggeber. Ihr Konto ist als Unternehmer registriert.')
        }
        throw new Error(jobJson.error || 'Auftrag konnte nicht erstellt werden.')
      }

      setSubmitStep('done')
      router.push('/dashboard/auftraege')
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unbekannter Fehler')
    } finally {
      setLoading(false)
    }
  }

  if (phase === 'closed') {
    return (
      <button
        onClick={open}
        className="inline-flex items-center gap-2 text-sm font-semibold text-white/90 hover:text-white underline underline-offset-4 decoration-white/40"
      >
        <Sparkles size={16} /> Oder: Projekt im Chat mit KI beschreiben
      </button>
    )
  }

  return (
    <div className="fixed inset-0 z-[100] bg-navy/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6">
      <div className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <div className="flex items-center gap-2 font-bold text-navy">
            <Sparkles size={18} className="text-orange" /> KI-Auftragsassistent
          </div>
          <button onClick={closeAndReset} aria-label="Schließen" className="text-slate-400 hover:text-navy">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {phase === 'chat' && (
            <>
              <p className="text-xs text-slate-400 bg-surface border border-line rounded-lg px-3 py-2">
                Ihre Eingaben werden zur automatischen Auswertung an Anthropic (USA) übermittelt. Näheres in der{' '}
                <Link href="/datenschutz" target="_blank" className="underline">Datenschutzerklärung</Link>.
              </p>
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`rounded-xl px-4 py-2.5 text-sm max-w-[85%] ${
                      m.role === 'user' ? 'bg-navy text-white' : 'bg-surface text-slate-700'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {(knownSlots.plz || knownSlots.gewerk || knownSlots.deadline) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {knownSlots.plz && knownSlots.ort && (
                    <span className="text-xs bg-surface border border-line rounded-full px-2.5 py-1 text-slate-600">
                      {knownSlots.plz} {knownSlots.ort}
                    </span>
                  )}
                  {knownSlots.gewerk && (
                    <span className="text-xs bg-surface border border-line rounded-full px-2.5 py-1 text-slate-600">
                      {knownSlots.gewerk}
                    </span>
                  )}
                  {knownSlots.deadline && (
                    <span className="text-xs bg-surface border border-line rounded-full px-2.5 py-1 text-slate-600">
                      {knownSlots.deadline}
                    </span>
                  )}
                </div>
              )}
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            </>
          )}

          {phase === 'summary' && (
            <div className="space-y-4">
              <h3 className="font-bold text-navy">Ihr Auftrag – bitte prüfen</h3>
              <div>
                <label htmlFor="pca-title" className="block text-sm font-semibold text-slate-700 mb-1">Titel *</label>
                <input id="pca-title" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-line rounded-lg px-4 py-2.5 text-sm" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="pca-gewerk" className="block text-sm font-semibold text-slate-700 mb-1">Gewerk *</label>
                  <select id="pca-gewerk" value={gewerk} onChange={(e) => setGewerk(e.target.value)} className="w-full border border-line rounded-lg px-3 py-2.5 text-sm bg-white">
                    <option value="" disabled>Bitte wählen</option>
                    {GEWERKE.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="pca-plz" className="block text-sm font-semibold text-slate-700 mb-1">PLZ *</label>
                  <input id="pca-plz" value={plz} onChange={(e) => setPlz(e.target.value)} className="w-full border border-line rounded-lg px-3 py-2.5 text-sm" />
                </div>
                <div>
                  <label htmlFor="pca-ort" className="block text-sm font-semibold text-slate-700 mb-1">Ort *</label>
                  <input id="pca-ort" value={ort} onChange={(e) => setOrt(e.target.value)} className="w-full border border-line rounded-lg px-3 py-2.5 text-sm" />
                </div>
              </div>
              <div>
                <label htmlFor="pca-deadline" className="block text-sm font-semibold text-slate-700 mb-1">Wunschtermin</label>
                <input id="pca-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-full sm:w-48 border border-line rounded-lg px-3 py-2.5 text-sm" />
              </div>
              <div>
                <label htmlFor="pca-description" className="block text-sm font-semibold text-slate-700 mb-1">Beschreibung *</label>
                <textarea id="pca-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="w-full border border-line rounded-lg px-4 py-2.5 text-sm" />
              </div>

              {(estimatedCostMin || estimatedCostMax) && (
                <div className="bg-surface border border-line rounded-lg p-3 text-sm">
                  <span className="font-semibold text-navy">Geschätzte Kosten (unverbindlich): </span>
                  {estimatedCostMin ? `€${estimatedCostMin.toLocaleString('de-DE')}` : '?'}
                  {estimatedCostMax ? ` – €${estimatedCostMax.toLocaleString('de-DE')}` : ''}
                </div>
              )}

              {lineItems.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-slate-700">Leistungspositionen</p>
                  {lineItems.map((li, i) => (
                    <div key={i} className="border border-line rounded-lg p-3 flex items-start gap-2">
                      <div className="flex-1 space-y-1">
                        <input value={li.title} onChange={(e) => updateLineItem(i, { title: e.target.value })} className="w-full border border-line rounded px-2 py-1.5 text-sm" />
                        <input value={li.description} onChange={(e) => updateLineItem(i, { description: e.target.value })} className="w-full border border-line rounded px-2 py-1.5 text-xs text-slate-500" />
                      </div>
                      <button onClick={() => removeLineItem(i)} aria-label="Position entfernen" className="text-slate-400 hover:text-red-600 shrink-0 mt-1.5">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <p className="text-sm font-semibold text-slate-700 mb-1">Fotos hinzufügen (optional)</p>
                <div className="space-y-1.5 mb-2">
                  {stagedFiles.map((sf) => (
                    <div key={sf.localId} className="flex items-center justify-between border border-line rounded-lg px-3 py-1.5 text-sm">
                      <span className="truncate flex items-center gap-1.5"><Paperclip size={12} /> {sf.file.name}</span>
                      <button onClick={() => removeStagedFile(sf.localId)} aria-label="Entfernen" className="text-slate-400 hover:text-red-600"><X size={14} /></button>
                    </div>
                  ))}
                </div>
                <label className="border border-dashed border-line rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 inline-flex items-center gap-2 cursor-pointer">
                  <Paperclip size={14} /> Fotos auswählen
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => handleFileSelect(e.target.files)} />
                </label>
              </div>

              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            </div>
          )}

          {phase === 'error' && (
            <div className="text-center py-6">
              <p className="text-sm text-red-600 mb-4">{error}</p>
              <button onClick={closeAndReset} className="bg-navy hover:bg-navy-hover text-white font-semibold py-2.5 px-6 rounded-lg">
                Neu starten
              </button>
            </div>
          )}
        </div>

        <div className="border-t border-line p-4">
          {phase === 'chat' && (
            <div className="flex gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Ihre Nachricht…"
                aria-label="Ihre Nachricht"
                maxLength={500}
                disabled={loading}
                className="flex-1 border border-line rounded-lg px-4 py-2.5 text-sm"
              />
              <button
                onClick={handleSend}
                disabled={loading || !input.trim()}
                className="bg-orange hover:bg-orange-hover disabled:opacity-50 text-white font-semibold rounded-lg px-4 flex items-center justify-center"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </div>
          )}

          {phase === 'summary' && (
            <button
              onClick={() => setPhase('auth')}
              className="w-full bg-navy hover:bg-navy-hover text-white font-semibold py-3 rounded-lg"
            >
              Weiter zur Registrierung
            </button>
          )}

          {phase === 'auth' && (
            <div className="space-y-3">
              <div className="flex gap-2 text-sm">
                <button onClick={() => setAuthMode('register')} className={`flex-1 py-2 rounded-lg font-semibold ${authMode === 'register' ? 'bg-navy text-white' : 'bg-surface text-slate-600'}`}>
                  Neu registrieren
                </button>
                <button onClick={() => setAuthMode('login')} className={`flex-1 py-2 rounded-lg font-semibold ${authMode === 'login' ? 'bg-navy text-white' : 'bg-surface text-slate-600'}`}>
                  Bereits registriert
                </button>
              </div>
              {authMode === 'register' && (
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ihr Name" aria-label="Ihr Name" className="w-full border border-line rounded-lg px-4 py-2.5 text-sm" />
              )}
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse" className="w-full border border-line rounded-lg px-4 py-2.5 text-sm" />
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Passwort" aria-label="Passwort" className="w-full border border-line rounded-lg px-4 py-2.5 text-sm" />
              {authMode === 'register' && (
                <label className="flex items-start gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} className="mt-0.5 shrink-0" />
                  <span>
                    Ich akzeptiere die <Link href="/agb" target="_blank" className="underline">AGB</Link> und habe die{' '}
                    <Link href="/datenschutz" target="_blank" className="underline">Datenschutzerklärung</Link> zur Kenntnis genommen.
                  </span>
                </label>
              )}
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <button
                onClick={handleFinalSubmit}
                disabled={loading || !email || !password}
                className="w-full bg-orange hover:bg-orange-hover disabled:opacity-50 text-white font-semibold py-3 rounded-lg"
              >
                {loading
                  ? submitStep === 'auth' ? 'Konto wird erstellt…' : submitStep === 'upload' ? 'Fotos werden hochgeladen…' : 'Auftrag wird erstellt…'
                  : submitStep === 'idle' ? 'Auftrag erstellen' : 'Erneut versuchen'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
