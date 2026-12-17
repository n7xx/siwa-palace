import { useI18n } from "../i18n";
import { localize } from "@/lib/locales";
import { currencyText } from "./copy-loader";

export type CurrencyCopyKey = "choose" | "accounts" | "base" | "rate" | "receipt" | "invalid";

export function useCurrencyCopy() {
  const { lang } = useI18n();
  return (key: CurrencyCopyKey) => localize(lang, (base) => currencyText(base, key));
}
