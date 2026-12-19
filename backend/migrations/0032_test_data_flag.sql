-- 0032: explicit test-data flag for room categories and rate plans
-- (Instinct #2).
--
-- Until now test/sample inventory was only hidden by a frontend name
-- heuristic, so a test row with an ordinary name still left through the
-- public API and could be held/booked by calling the API directly.
-- is_test is the authoritative marker: the dashboard toggles it, public
-- projections and availability exclude it, and public quote/hold/booking
-- refuse it on the server. Staff keep seeing (and can still book) test
-- rows in the dashboard so staging workflows keep working.
--
-- The backfill marks rows the old name heuristic already hid (whole-word
-- test/testing/sample/demo/synthetic/probe, the Arabic equivalents, or a
-- placeholder "x"/"xx"/"xxx" name) so nothing that was hidden becomes
-- public when the flag takes over. The dashboard toggle can unmark any
-- row the backfill caught by mistake.

ALTER TABLE room_categories
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;
ALTER TABLE rate_plans
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

UPDATE room_categories c
   SET is_test = true
 WHERE NOT c.is_test
   AND EXISTS (
     SELECT 1 FROM jsonb_each_text(c.name) AS entry(locale, value)
      WHERE btrim(entry.value) ~* '^x{1,3}$'
         OR btrim(entry.value) ~* '(^|[^A-Za-z])(test|testing|sample|demo|synthetic|probe)([^A-Za-z]|$)'
         OR entry.value LIKE '%تجريبي%'
         OR entry.value LIKE '%تجريبية%'
         OR entry.value LIKE '%اختبار%'
         OR entry.value LIKE '%امتحان%'
   );

UPDATE rate_plans p
   SET is_test = true
 WHERE NOT p.is_test
   AND EXISTS (
     SELECT 1 FROM jsonb_each_text(p.name) AS entry(locale, value)
      WHERE btrim(entry.value) ~* '^x{1,3}$'
         OR btrim(entry.value) ~* '(^|[^A-Za-z])(test|testing|sample|demo|synthetic|probe)([^A-Za-z]|$)'
         OR entry.value LIKE '%تجريبي%'
         OR entry.value LIKE '%تجريبية%'
         OR entry.value LIKE '%اختبار%'
         OR entry.value LIKE '%امتحان%'
   );
