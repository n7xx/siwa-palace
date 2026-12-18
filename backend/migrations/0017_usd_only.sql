-- 0017: USD-only operational money.
--
-- Prices, reservations, holds and payments were stored in EGP minor units
-- (payments could also be recorded in USD/EUR/GBP with a frozen EGP base).
-- The owner decision is USD only on the website and dashboard; other
-- currencies remain available only in the dashboard converter, which does
-- not write operational money.
--
-- Conversion rate: the owner-configured display rate (USD per 1 EGP) when
-- it is plausible, otherwise the legacy demonstration rate 0.02 that the
-- old frontend seed used. This is a one-time re-denomination of existing
-- rows; new rates are entered directly in USD cents after this migration.
-- Historical audit rows and already-sent emails are not rewritten. Queued
-- emails are converted so they cannot send another currency after deploy.

DO $$
DECLARE
  usd_per_egp numeric;
BEGIN
  SELECT CASE
           WHEN (display_rates ->> 'USD') ~ '^[0-9]+(\.[0-9]+)?$'
             AND (display_rates ->> 'USD')::numeric BETWEEN 0.001 AND 0.1
           THEN (display_rates ->> 'USD')::numeric
           ELSE 0.02
         END
    INTO usd_per_egp
    FROM site_settings
   WHERE id = true;
  usd_per_egp := COALESCE(usd_per_egp, 0.02);

  -- Temporary helpers are dropped at the end of the migration.
  EXECUTE format(
    'CREATE OR REPLACE FUNCTION pg_temp.usd_minor(egp_minor numeric) '
    'RETURNS bigint LANGUAGE sql IMMUTABLE AS $fn$ '
    'SELECT CASE WHEN egp_minor IS NULL THEN NULL '
    'WHEN egp_minor = 0 THEN 0 '
    'ELSE GREATEST(1, round(abs(egp_minor) * %L::numeric))::bigint '
    '* sign(egp_minor)::bigint END $fn$',
    usd_per_egp::text
  );

  CREATE OR REPLACE FUNCTION pg_temp.usd_price(price jsonb, rooms integer)
  RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $fn$
  DECLARE
    nightly jsonb;
    subtotal bigint;
    tax bigint;
    fees bigint;
    total bigint;
    deposit bigint;
    old_total numeric := COALESCE((price ->> 'totalMinor')::numeric, 0);
    old_deposit numeric := COALESCE((price ->> 'depositMinor')::numeric, 0);
    tax_percent numeric := COALESCE((price ->> 'taxPercent')::numeric, 0);
  BEGIN
    IF price ->> 'currency' = 'USD' THEN
      RETURN price;
    END IF;
    SELECT COALESCE(jsonb_agg(
             jsonb_set(item, '{rateMinor}',
                       to_jsonb(pg_temp.usd_minor((item ->> 'rateMinor')::numeric)))
             ORDER BY ordinality), '[]'::jsonb),
           COALESCE(sum(pg_temp.usd_minor((item ->> 'rateMinor')::numeric)), 0)
      INTO nightly, subtotal
      FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(price -> 'nightly') = 'array'
                  THEN price -> 'nightly' ELSE '[]'::jsonb END
           ) WITH ORDINALITY AS n(item, ordinality);
    IF jsonb_array_length(nightly) = 0 THEN
      subtotal := pg_temp.usd_minor(COALESCE((price ->> 'subtotalMinor')::numeric, 0));
    ELSE
      subtotal := subtotal * GREATEST(COALESCE(rooms, 1), 1);
    END IF;
    tax := round(subtotal * tax_percent / 100);
    fees := pg_temp.usd_minor(COALESCE((price ->> 'feesMinor')::numeric, 0));
    total := subtotal + tax + fees;
    IF old_deposit <= 0 OR old_total <= 0 THEN
      deposit := 0;
    ELSIF old_deposit >= old_total THEN
      deposit := total;
    ELSE
      deposit := LEAST(total, GREATEST(1, round(total * old_deposit / old_total)));
    END IF;
    RETURN price || jsonb_build_object(
      'currency', 'USD',
      'nightly', nightly,
      'subtotalMinor', subtotal,
      'taxMinor', tax,
      'feesMinor', fees,
      'totalMinor', total,
      'depositMinor', deposit,
      'balanceMinor', total - deposit
    );
  END
  $fn$;

  UPDATE rate_plans
     SET nightly_rate_minor = pg_temp.usd_minor(nightly_rate_minor),
         seasonal_rates = COALESCE((
           SELECT jsonb_agg(
                    jsonb_set(item, '{nightlyRateMinor}',
                              to_jsonb(pg_temp.usd_minor((item ->> 'nightlyRateMinor')::numeric)))
                    ORDER BY ordinality)
             FROM jsonb_array_elements(
                    CASE WHEN jsonb_typeof(seasonal_rates) = 'array'
                         THEN seasonal_rates ELSE '[]'::jsonb END
                  ) WITH ORDINALITY AS s(item, ordinality)
         ), '[]'::jsonb),
         updated_at = now();

  UPDATE booking_settings
     SET service_fee_minor = pg_temp.usd_minor(service_fee_minor),
         updated_at = now()
   WHERE id = true;

  UPDATE reservations
     SET price = pg_temp.usd_price(price, rooms),
         updated_at = now();

  UPDATE inventory_holds
     SET price = pg_temp.usd_price(price, rooms),
         updated_at = now();

  -- USD payments keep the exact amount charged. Every other payment is
  -- re-denominated from its frozen EGP base value, which is also how
  -- refunds were capped, so original/refund pairs stay consistent.
  UPDATE payments
     SET amount_minor = CASE WHEN currency = 'USD' THEN amount_minor
                             ELSE pg_temp.usd_minor(base_amount_minor) END,
         base_amount_minor = CASE WHEN currency = 'USD' THEN amount_minor
                                  ELSE pg_temp.usd_minor(base_amount_minor) END,
         currency = 'USD',
         exchange_rate = 1;

  -- Queued (not sent) reservation emails: convert known money fields and
  -- the nested price snapshot. Paid amounts that were already USD stay.
  UPDATE email_outbox
     SET payload = jsonb_strip_nulls(payload || jsonb_build_object(
           'currency', 'USD',
           'paid_currency', 'USD',
           'total_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                               THEN payload -> 'total_minor'
                               WHEN payload ? 'total_minor' AND payload -> 'total_minor' <> 'null'::jsonb
                               THEN to_jsonb(pg_temp.usd_minor((payload ->> 'total_minor')::numeric))
                               ELSE payload -> 'total_minor' END,
           'old_total_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                                   THEN payload -> 'old_total_minor'
                                   WHEN payload ? 'old_total_minor' AND payload -> 'old_total_minor' <> 'null'::jsonb
                                   THEN to_jsonb(pg_temp.usd_minor((payload ->> 'old_total_minor')::numeric))
                                   ELSE payload -> 'old_total_minor' END,
           'nightly_rate_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                                      THEN payload -> 'nightly_rate_minor'
                                      WHEN payload ? 'nightly_rate_minor' AND payload -> 'nightly_rate_minor' <> 'null'::jsonb
                                      THEN to_jsonb(pg_temp.usd_minor((payload ->> 'nightly_rate_minor')::numeric))
                                      ELSE payload -> 'nightly_rate_minor' END,
           'subtotal_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                                  THEN payload -> 'subtotal_minor'
                                  WHEN payload ? 'subtotal_minor' AND payload -> 'subtotal_minor' <> 'null'::jsonb
                                  THEN to_jsonb(pg_temp.usd_minor((payload ->> 'subtotal_minor')::numeric))
                                  ELSE payload -> 'subtotal_minor' END,
           'tax_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                             THEN payload -> 'tax_minor'
                             WHEN payload ? 'tax_minor' AND payload -> 'tax_minor' <> 'null'::jsonb
                             THEN to_jsonb(pg_temp.usd_minor((payload ->> 'tax_minor')::numeric))
                             ELSE payload -> 'tax_minor' END,
           'fees_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                              THEN payload -> 'fees_minor'
                              WHEN payload ? 'fees_minor' AND payload -> 'fees_minor' <> 'null'::jsonb
                              THEN to_jsonb(pg_temp.usd_minor((payload ->> 'fees_minor')::numeric))
                              ELSE payload -> 'fees_minor' END,
           'deposit_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                                 THEN payload -> 'deposit_minor'
                                 WHEN payload ? 'deposit_minor' AND payload -> 'deposit_minor' <> 'null'::jsonb
                                 THEN to_jsonb(pg_temp.usd_minor((payload ->> 'deposit_minor')::numeric))
                                 ELSE payload -> 'deposit_minor' END,
           'balance_minor', CASE WHEN COALESCE(payload ->> 'currency', 'EGP') = 'USD'
                                 THEN payload -> 'balance_minor'
                                 WHEN payload ? 'balance_minor' AND payload -> 'balance_minor' <> 'null'::jsonb
                                 THEN to_jsonb(pg_temp.usd_minor((payload ->> 'balance_minor')::numeric))
                                 ELSE payload -> 'balance_minor' END,
           'paid_minor', CASE WHEN COALESCE(payload ->> 'paid_currency', payload ->> 'currency', 'EGP') = 'USD'
                              THEN payload -> 'paid_minor'
                              WHEN payload ? 'paid_minor' AND payload -> 'paid_minor' <> 'null'::jsonb
                              THEN to_jsonb(pg_temp.usd_minor((payload ->> 'paid_minor')::numeric))
                              ELSE payload -> 'paid_minor' END,
           'price', CASE WHEN jsonb_typeof(payload -> 'price') = 'object'
                         THEN pg_temp.usd_price(payload -> 'price',
                                                COALESCE((payload ->> 'rooms')::integer, 1))
                         ELSE payload -> 'price' END
         ))
   WHERE status IN ('pending', 'sending', 'failed')
     AND (COALESCE(payload ->> 'currency', 'EGP') <> 'USD'
          OR COALESCE(payload ->> 'paid_currency', payload ->> 'currency', 'EGP') <> 'USD');

  DROP FUNCTION pg_temp.usd_price(jsonb, integer);
  DROP FUNCTION pg_temp.usd_minor(numeric);
END
$$;

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_currency_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_currency_usd_only CHECK (currency = 'USD'),
  ADD CONSTRAINT payments_usd_amounts_exact
    CHECK (base_amount_minor = amount_minor AND exchange_rate = 1);

ALTER TABLE reservations
  ADD CONSTRAINT reservations_price_currency_usd
  CHECK (price ->> 'currency' = 'USD');
ALTER TABLE inventory_holds
  ADD CONSTRAINT inventory_holds_price_currency_usd
  CHECK (price ->> 'currency' = 'USD');

-- Multi-currency display configuration is obsolete. The dashboard converter
-- uses live indicative rates and stores nothing.
ALTER TABLE site_settings DROP COLUMN IF EXISTS display_rates;
