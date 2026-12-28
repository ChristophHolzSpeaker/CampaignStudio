ALTER TABLE inquiry_opt_ins
 ADD COLUMN delivery_status text NOT NULL DEFAULT 'pending',
 ADD COLUMN request_id text,
 ADD COLUMN attempts integer NOT NULL DEFAULT 0,
 ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX inquiry_delivery_idx ON inquiry_opt_ins(delivery_status, next_attempt_at);
