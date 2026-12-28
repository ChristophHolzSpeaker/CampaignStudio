CREATE TABLE inquiry_opt_ins (
 form_event_id uuid PRIMARY KEY REFERENCES lead_events(id) ON DELETE CASCADE,
 consent_text text NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT now(),
 click_kind text NOT NULL,
 click_id text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX inquiry_opt_ins_expiry_idx ON inquiry_opt_ins(expires_at);
ALTER TABLE inquiry_opt_ins ENABLE ROW LEVEL SECURITY;
