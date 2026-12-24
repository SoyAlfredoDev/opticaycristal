BEGIN;
CREATE TABLE IF NOT EXISTS oc_client_journey (
  user_id text PRIMARY KEY REFERENCES oc_client_user(id) ON DELETE CASCADE,
  registered_at timestamptz NOT NULL DEFAULT now(),
  campaign_id text CHECK (campaign_id ~ '^[0-9]{5,22}$'),
  verified_at timestamptz,
  first_login_at timestamptz,
  benefits_at timestamptz
);
CREATE TABLE IF NOT EXISTS oc_client_benefit_views (
  day date PRIMARY KEY,
  views bigint NOT NULL DEFAULT 0
);
COMMIT;
