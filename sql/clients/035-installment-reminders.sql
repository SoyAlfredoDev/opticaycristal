BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS oc_client_installment_reminders (
  customer_id text NOT NULL REFERENCES oc_client_user(id) ON DELETE CASCADE,
  due_date date NOT NULL,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending','processing','accepted','failed','skipped','review')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 2),
  first_attempt_at timestamptz,
  recipient_hash text,
  lease_token uuid,
  lease_until timestamptz,
  provider_id text,
  result_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, due_date)
);
CREATE INDEX IF NOT EXISTS oc_client_installment_reminders_pending_idx
  ON oc_client_installment_reminders(due_date, state)
  WHERE state IN ('pending','processing');
COMMIT;
