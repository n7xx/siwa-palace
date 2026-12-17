import { useI18n } from "./i18n";
import { localize } from "@/lib/locales";
import { englishOpsData, tupleCopyFor } from "./tuple-copy";

/** Dashboard wording for bookings by staff, date changes, messages, emails and room status. English here; other locales load per language via tuple-copy. */
export const OPS_COPY = englishOpsData;
export type OpsKey = keyof typeof OPS_COPY;

export function useOpsCopy() {
  const { lang } = useI18n();
  return (key: OpsKey) => localize(lang, (base) => tupleCopyFor(base, "opsData", key));
}
