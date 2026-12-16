import { useI18n } from "../i18n";
import { localize, intlLocale, type SiteLang } from "@/lib/locales";
import type { Lang } from "../types";

type Tuple = readonly [string, string, string, string, string, string, string];
const languages: Lang[] = ["en", "ar", "fr", "de", "it", "es", "ru"];
export const copy = {
  choose: [
    "Payment currency",
    "عملة الدفع",
    "Devise de paiement",
    "Zahlungswährung",
    "Valuta di pagamento",
    "Moneda de pago",
    "Валюта платежа",
  ],
  accounts: [
    "Currency accounts",
    "الحسابات حسب العملة",
    "Comptes par devise",
    "Währungskonten",
    "Conti per valuta",
    "Cuentas por moneda",
    "Счета по валютам",
  ],
  base: [
    "EGP equivalent · frozen payment rates",
    "المعادل بالجنيه المصري · بسعر التحويل وقت الدفع",
    "Équivalent EGP · taux figés au paiement",
    "EGP-Gegenwert · Kurs bei Zahlung",
    "Equivalente EGP · tassi fissati al pagamento",
    "Equivalente EGP · tasas fijadas al pagar",
    "Эквивалент EGP · курс на момент платежа",
  ],
  rate: [
    "Demo exchange rate",
    "سعر التحويل التجريبي",
    "Taux de change démo",
    "Demo-Wechselkurs",
    "Tasso di cambio demo",
    "Tipo de cambio demo",
    "Демонстрационный курс",
  ],
  receipt: [
    "Payment receipts",
    "إيصالات الدفع",
    "Reçus de paiement",
    "Zahlungsbelege",
    "Ricevute di pagamento",
    "Recibos de pago",
    "Платёжные квитанции",
  ],
  invalid: [
    "Payment could not be saved. Please try again.",
    "تعذر حفظ الدفع. حاول مرة أخرى.",
    "Le paiement n’a pas pu être enregistré. Réessayez.",
    "Zahlung nicht gespeichert. Bitte erneut versuchen.",
    "Pagamento non salvato. Riprova.",
    "No se pudo guardar el pago. Inténtalo de nuevo.",
    "Не удалось сохранить платёж. Попробуйте снова.",
  ],
} satisfies Record<string, Tuple>;
export function useCurrencyCopy() {
  const { lang } = useI18n();
  return (key: keyof typeof copy) => localize(lang, (b) => copy[key][languages.indexOf(b)] ?? "");
}
