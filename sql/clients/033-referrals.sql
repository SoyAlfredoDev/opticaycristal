BEGIN;

ALTER TABLE oc_client_user ADD COLUMN IF NOT EXISTS referral_code text;
ALTER TABLE oc_client_user ALTER COLUMN referral_code SET DEFAULT upper(left(replace(gen_random_uuid()::text, '-', ''), 12));
UPDATE oc_client_user SET referral_code = DEFAULT WHERE referral_code IS NULL;
ALTER TABLE oc_client_user ALTER COLUMN referral_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS oc_client_user_referral_code_idx ON oc_client_user(referral_code);
ALTER TABLE oc_client_user ADD COLUMN IF NOT EXISTS "referredBy" text REFERENCES oc_client_user(id) ON DELETE SET NULL CHECK("referredBy" <> id);
CREATE INDEX IF NOT EXISTS oc_client_user_referrer_idx ON oc_client_user("referredBy") WHERE "referredBy" IS NOT NULL;

-- A sale fully covered by referral balance still has a folio and no cash or credit to collect.
ALTER TABLE oc_client_sales DROP CONSTRAINT IF EXISTS oc_client_sales_total_check;
ALTER TABLE oc_client_sales DROP CONSTRAINT IF EXISTS oc_client_sales_net_check;
ALTER TABLE oc_client_sales DROP CONSTRAINT IF EXISTS oc_client_sales_deposit_check;
ALTER TABLE oc_client_sales ADD CONSTRAINT oc_client_sales_total_check CHECK(total >= 0);
ALTER TABLE oc_client_sales ADD CONSTRAINT oc_client_sales_net_check CHECK(net >= 0);
ALTER TABLE oc_client_sales ADD CONSTRAINT oc_client_sales_deposit_check CHECK(deposit >= 0 AND (total = 0 OR deposit > 0));
CREATE INDEX IF NOT EXISTS oc_client_sales_first_valid_idx ON oc_client_sales(user_id, created_at, id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS oc_client_referral_wallets (
 user_id text PRIMARY KEY REFERENCES oc_client_user(id),
 balance bigint NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS oc_client_referral_rewards (
 sale_id text PRIMARY KEY REFERENCES oc_client_sales(id),
 referred_id text NOT NULL REFERENCES oc_client_user(id),
 referrer_id text NOT NULL REFERENCES oc_client_user(id),
 amount integer NOT NULL CHECK(amount > 0),
 state text NOT NULL CHECK(state IN ('pending','available','reversed')),
 CHECK(referred_id <> referrer_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS oc_client_referral_first_reward_idx
 ON oc_client_referral_rewards(referred_id) WHERE state <> 'reversed';
CREATE INDEX IF NOT EXISTS oc_client_referral_rewards_owner_idx ON oc_client_referral_rewards(referrer_id, state);
CREATE TABLE IF NOT EXISTS oc_client_referral_redemptions (
 sale_id text PRIMARY KEY REFERENCES oc_client_sales(id),
 user_id text NOT NULL REFERENCES oc_client_user(id),
 amount integer NOT NULL CHECK(amount > 0),
 reversed_at timestamptz
);
CREATE TABLE IF NOT EXISTS oc_client_referral_movements (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id text NOT NULL REFERENCES oc_client_user(id),
 sale_id text NOT NULL REFERENCES oc_client_sales(id),
 kind text NOT NULL CHECK(kind IN ('pending','available','reopened','reversed','spent','restored')),
 amount integer NOT NULL CHECK(amount > 0),
 balance_delta integer NOT NULL,
 actor text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oc_client_referral_movements_owner_idx ON oc_client_referral_movements(user_id, id DESC);

CREATE OR REPLACE FUNCTION oc_record_referral_movement() RETURNS trigger
 LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 IF NEW.kind = 'spent' THEN
  UPDATE oc_client_referral_wallets
   SET balance = balance + NEW.balance_delta
   WHERE user_id = NEW.user_id AND balance >= NEW.amount;
  IF NOT FOUND THEN
   RAISE EXCEPTION 'Saldo de referidos insuficiente.' USING ERRCODE = '23514', CONSTRAINT = 'oc_client_referral_available';
  END IF;
 ELSIF NEW.balance_delta <> 0 THEN
  INSERT INTO oc_client_referral_wallets AS wallet(user_id, balance) VALUES(NEW.user_id, NEW.balance_delta)
   ON CONFLICT(user_id) DO UPDATE SET balance = wallet.balance + EXCLUDED.balance;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS oc_client_referral_movement_insert ON oc_client_referral_movements;
CREATE TRIGGER oc_client_referral_movement_insert BEFORE INSERT ON oc_client_referral_movements
 FOR EACH ROW EXECUTE FUNCTION oc_record_referral_movement();

CREATE OR REPLACE FUNCTION oc_reconcile_referral_sale() RETURNS trigger
 LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
 owner_id text;
 first_sale record;
 prior oc_client_referral_rewards%ROWTYPE;
 redemption oc_client_referral_redemptions%ROWTYPE;
 reward_amount integer;
 reward_state text;
 staff_actor text := COALESCE(NEW.cancelled_by, NEW.created_by);
BEGIN
 IF TG_OP = 'UPDATE' THEN
  IF NEW.status = OLD.status AND NEW.remaining = OLD.remaining AND NEW.total = OLD.total THEN
   RETURN NEW;
  END IF;
  IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN
   UPDATE oc_client_referral_redemptions SET reversed_at = now()
    WHERE sale_id = NEW.id AND reversed_at IS NULL RETURNING * INTO redemption;
   IF FOUND THEN
    INSERT INTO oc_client_referral_movements(user_id,sale_id,kind,amount,balance_delta,actor)
     VALUES(redemption.user_id,NEW.id,'restored',redemption.amount,redemption.amount,staff_actor);
   END IF;
  ELSIF NEW.remaining < OLD.remaining THEN
   SELECT COALESCE((SELECT created_by FROM oc_client_payments WHERE sale_id = NEW.id AND reversed_at IS NULL
    ORDER BY created_at DESC, id DESC LIMIT 1), staff_actor) INTO staff_actor;
  ELSIF NEW.remaining > OLD.remaining THEN
   SELECT COALESCE((SELECT reversed_by FROM oc_client_payments WHERE sale_id = NEW.id AND reversed_at IS NOT NULL
    ORDER BY reversed_at DESC, id DESC LIMIT 1), staff_actor) INTO staff_actor;
  END IF;
 END IF;

 -- Sale operations lock the buyer before modifying any of their sales.
 SELECT "referredBy" INTO owner_id FROM oc_client_user WHERE id = NEW.user_id;
 IF owner_id IS NULL THEN RETURN NEW; END IF;
 SELECT id, total, remaining INTO first_sale FROM oc_client_sales
  WHERE user_id = NEW.user_id AND status = 'active' ORDER BY created_at, id LIMIT 1;
 reward_amount := round(first_sale.total::numeric * 0.15)::integer;
 SELECT * INTO prior FROM oc_client_referral_rewards WHERE referred_id = NEW.user_id AND state <> 'reversed';

 IF prior.sale_id IS NOT NULL AND (prior.sale_id IS DISTINCT FROM first_sale.id OR reward_amount = 0) THEN
  UPDATE oc_client_referral_rewards SET state = 'reversed' WHERE sale_id = prior.sale_id;
  INSERT INTO oc_client_referral_movements(user_id,sale_id,kind,amount,balance_delta,actor)
   VALUES(owner_id,prior.sale_id,'reversed',prior.amount,CASE WHEN prior.state = 'available' THEN -prior.amount ELSE 0 END,staff_actor);
  prior := NULL;
 END IF;
 IF COALESCE(reward_amount, 0) = 0 THEN RETURN NEW; END IF;
 reward_state := CASE WHEN first_sale.remaining = 0 THEN 'available' ELSE 'pending' END;
 IF prior.state = reward_state AND prior.amount = reward_amount THEN RETURN NEW; END IF;

 INSERT INTO oc_client_referral_rewards(sale_id,referred_id,referrer_id,amount,state)
  VALUES(first_sale.id,NEW.user_id,owner_id,reward_amount,reward_state)
  ON CONFLICT(sale_id) DO UPDATE SET amount = EXCLUDED.amount, state = EXCLUDED.state;
 INSERT INTO oc_client_referral_movements(user_id,sale_id,kind,amount,balance_delta,actor)
  VALUES(owner_id,first_sale.id,CASE WHEN reward_state = 'pending' AND prior.state = 'available' THEN 'reopened' ELSE reward_state END,
   reward_amount,(CASE WHEN reward_state = 'available' THEN reward_amount ELSE 0 END) -
   (CASE WHEN prior.state = 'available' THEN prior.amount ELSE 0 END),staff_actor);
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS oc_client_referral_sale_changed ON oc_client_sales;
CREATE TRIGGER oc_client_referral_sale_changed
 AFTER INSERT OR UPDATE OF status, remaining, total ON oc_client_sales
 FOR EACH ROW EXECUTE FUNCTION oc_reconcile_referral_sale();

COMMIT;
