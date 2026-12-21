-- Apply with search_path set to the private customer schema.
BEGIN;
SET LOCAL lock_timeout = '4s';
DO $$ BEGIN
  IF current_schema() = 'public' AND current_setting('application_name') <> 'oc-test' THEN
    RAISE EXCEPTION 'Select the customer schema';
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS oc_client_reminder_runs (
  local_day date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Santiago')::date,
  mode text NOT NULL CHECK (mode IN ('check','daily')),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(local_day,mode)
);
CREATE TABLE IF NOT EXISTS oc_client_reminders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id text NOT NULL REFERENCES oc_client_user(id),
  actor text NOT NULL,
  installments jsonb,
  kind text NOT NULL CHECK (kind IN ('reserve','sent','failed','other','promise','hold','resume')),
  created_at timestamptz NOT NULL DEFAULT now(),
  local_day date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Santiago')::date,
  promise_until date,
  CHECK ((kind = 'promise') = (promise_until IS NOT NULL)),
  CHECK (promise_until BETWEEN local_day AND local_day + 7)
);
CREATE INDEX IF NOT EXISTS oc_reminders_history ON oc_client_reminders(user_id,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS oc_reminders_day ON oc_client_reminders(user_id,local_day) WHERE kind='reserve';
COMMIT;
