BEGIN;
CREATE TABLE IF NOT EXISTS oc_client_payment_receipts (
  payment_id text PRIMARY KEY REFERENCES oc_client_payments(id),
  method text CHECK (method IN ('cash','transfer')),
  initial_receipt_hash text,
  receipt_hash text,
  payload_enc text,
  uploaded_by text,
  uploaded_at timestamptz,
  CHECK ((receipt_hash IS NULL AND payload_enc IS NULL AND uploaded_by IS NULL AND uploaded_at IS NULL)
    OR (receipt_hash IS NOT NULL AND length(receipt_hash) = 64 AND payload_enc IS NOT NULL
      AND uploaded_by IS NOT NULL AND uploaded_at IS NOT NULL)),
  CHECK (initial_receipt_hash IS NULL OR (receipt_hash IS NOT NULL AND initial_receipt_hash = receipt_hash)),
  CHECK (method IS DISTINCT FROM 'transfer' OR initial_receipt_hash IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS oc_client_installments_open_due_idx
  ON oc_client_installments (due_date, sale_id) WHERE paid < amount;
CREATE INDEX IF NOT EXISTS oc_client_payments_active_date_idx
  ON oc_client_payments (paid_on, id) WHERE reversed_at IS NULL;
COMMIT;
