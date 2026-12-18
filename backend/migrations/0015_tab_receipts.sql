-- 0015: money actually received from Tab (payouts/settlements), kept
-- separate from guest payment records so a Tab payout is never counted as
-- a second guest payment. Receipts are USD-only, matching the website
-- payment currency. A receipt can be allocated to verified Tab guest
-- payments for reconciliation; voiding preserves the financial history.
CREATE TABLE tab_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  received_on date NOT NULL,
  gross_amount_minor bigint NOT NULL CHECK (gross_amount_minor > 0),
  fee_amount_minor bigint NOT NULL DEFAULT 0
    CHECK (fee_amount_minor >= 0 AND fee_amount_minor <= gross_amount_minor),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  external_reference text NOT NULL
    CHECK (char_length(external_reference) BETWEEN 1 AND 128),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  recorded_by text REFERENCES "user"(id) ON DELETE SET NULL,
  voided_at timestamptz,
  voided_by text REFERENCES "user"(id) ON DELETE SET NULL,
  void_reason text NOT NULL DEFAULT '' CHECK (char_length(void_reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((voided_at IS NULL) = (void_reason = ''))
);
CREATE UNIQUE INDEX tab_receipts_external_reference_unique_idx
  ON tab_receipts (external_reference);
CREATE INDEX tab_receipts_received_on_idx
  ON tab_receipts (received_on DESC, created_at DESC);

CREATE TABLE tab_receipt_allocations (
  receipt_id uuid NOT NULL REFERENCES tab_receipts(id) ON DELETE RESTRICT,
  payment_id text NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (receipt_id, payment_id)
);
CREATE INDEX tab_receipt_allocations_payment_idx
  ON tab_receipt_allocations (payment_id);

-- Live dashboard invalidation and notification sound for new Tab money.
DROP TRIGGER IF EXISTS tab_receipts_domain_event ON tab_receipts;
CREATE TRIGGER tab_receipts_domain_event
  AFTER INSERT OR UPDATE ON tab_receipts
  FOR EACH ROW EXECUTE FUNCTION emit_domain_event('admin', 'tab_receipts');
