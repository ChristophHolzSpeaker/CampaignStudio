-- New grants only. Never promote inquiry-only permissions or create a general ad click.
CREATE TABLE booking_attribution_grants (
 form_event_id uuid PRIMARY KEY REFERENCES lead_events(id) ON DELETE CASCADE,
 campaign_visit_id integer NOT NULL UNIQUE REFERENCES campaign_visits(id) ON DELETE CASCADE,
 consent_text text NOT NULL,
 policy_version text NOT NULL,
 evidence_ref text,
 click_kind text NOT NULL CHECK (click_kind IN ('gclid','gbraid','wbraid')),
 click_id text NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL
);
ALTER TABLE booking_attribution_grants ENABLE ROW LEVEL SECURITY;
CREATE INDEX booking_grants_expiry_idx ON booking_attribution_grants(expires_at);
