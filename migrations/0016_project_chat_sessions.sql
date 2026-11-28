-- Migration 0016: Phase KI-Auftragsassistent 1.0 – kurzlebige, serverautoritative Sitzungen
-- für den anonymen KI-Chat (vor Registrierung), siehe src/app/api/public/project-chat/route.ts.
--
-- Zweck: Der Chat-Verlauf und der Nachrichtenzähler dürfen NICHT vom Client kommen (manipulierbar,
-- siehe Freigabe Punkt 2/3) – diese Tabelle ist die alleinige, serverseitige Quelle der Wahrheit
-- für eine laufende Chat-Sitzung. Bewusst GETRENNT von der bestehenden `rate_limit_hits`-Tabelle:
-- `rate_limit_hits` zählt nur Ereignisse (keine Nutzdaten), diese Tabelle hält zusätzlich den
-- eigentlichen (kurzlebigen) Chat-Inhalt, braucht daher ein eigenes, strengeres Aufräum-Regime.
--
-- Lebenszyklus:
--   1. Erste Chat-Nachricht ohne sessionId -> INSERT (message_count=0, history=[]).
--   2. Jede weitere Nachricht -> EIN atomares UPDATE (siehe Routen-Code), das gleichzeitig
--      message_count erhöht, history/known_slots aktualisiert UND per WHERE-Klausel
--      (message_count < 6 AND created_at > now() - 2h) das Limit sowie die Ablaufzeit
--      durchsetzt. Liefert die UPDATE-Anweisung keine Zeile zurück, ist die Sitzung entweder
--      am Limit, abgelaufen oder unbekannt – in allen drei Fällen identisch zu behandeln
--      (kein Unterschied in der Fehlermeldung, der keine Information über den genauen Grund
--      preisgibt).
--   3. Sobald die KI "fertig" meldet (oder das Limit erreicht ist) und die finale
--      Leistungsverzeichnis-Strukturierung gelaufen ist, wird die Zeile SOFORT gelöscht –
--      nicht erst nach Ablauf der TTL. Die TTL unten ist nur das Sicherheitsnetz für
--      abgebrochene/nie beendete Sitzungen.
--
-- `history`/`known_slots` enthalten ausschließlich die während der aktiven Sitzung nötigen
-- Chat-Inhalte – keine Zuordnung zu einem Nutzerkonto (zu diesem Zeitpunkt existiert noch keines),
-- keine IP-übergreifende Historie.
--
-- Phase KI-Auftragsassistent 1.2 (Sicherheitskorrektur): `processing_started_at` ist ein
-- Lease-Timeout nach exakt demselben, bereits etablierten Muster wie
-- `match_notifications.processing_started_at` (siehe migrations/0009_match_notification_retry.sql,
-- src/lib/matching/email-retry-config.ts). Zweck hier: BEVOR der kostenpflichtige Anthropic-Aufruf
-- startet, wird der Nachrichtenplatz atomar reserviert UND die Sitzung für die Dauer des Aufrufs
-- gegen eine zweite, gleichzeitige Anfrage gesperrt (siehe appendChatTurn/commitChatTurn in
-- src/lib/project-chat/session-store.ts). Eine hängende Sperre (abgebrochene Verbindung während
-- des Anthropic-Aufrufs) läuft nach PROCESSING_LEASE_SECONDS automatisch ab und blockiert keine
-- künftige Anfrage dauerhaft.

CREATE TABLE IF NOT EXISTS project_chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip TEXT NOT NULL,
  message_count INT NOT NULL DEFAULT 0,
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  known_slots JSONB NOT NULL DEFAULT '{}'::jsonb,
  processing_started_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Additiv nachgezogen, falls diese Migration in einer Umgebung bereits ohne die Spalte gelaufen
-- war (lokales Testen in Phase 1.0/1.1) - idempotent, ändert an einer frischen Installation nichts.
ALTER TABLE project_chat_sessions ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ NULL;

-- Für die Bereinigungs-Query (siehe Routen-Code, analog zum bestehenden beiläufigen Cleanup in
-- src/lib/rate-limit.ts) sowie für die Ablauf-Prüfung in der atomaren UPDATE-WHERE-Klausel.
CREATE INDEX IF NOT EXISTS idx_project_chat_sessions_created_at ON project_chat_sessions (created_at);

INSERT INTO schema_migrations (filename) VALUES ('0016_project_chat_sessions.sql')
ON CONFLICT (filename) DO NOTHING;
