import { useI18n } from './i18n';
import { localize, intlLocale, type SiteLang } from '@/lib/locales';
import type { Lang } from './types';
const languages: Lang[] = ['en', 'ar', 'fr', 'de', 'it', 'es', 'ru'];
type Tuple = readonly [string, string, string, string, string, string, string];
export const copy = {
  selected: ['Approximate value in selected currency', 'القيمة التقريبية بالعملة المختارة', 'Valeur approximative dans la devise choisie', 'Ungefährer Wert in gewählter Währung', 'Valore approssimativo nella valuta scelta', 'Valor aproximado en la moneda elegida', 'Примерная стоимость в выбранной валюте'],
  selectedTotal: ['Approximate total in selected currency', 'الإجمالي التقريبي بالعملة المختارة', 'Total approximatif dans la devise choisie', 'Ungefähre Summe in gewählter Währung', 'Totale approssimativo nella valuta scelta', 'Total aproximado en la moneda elegida', 'Примерная сумма в выбранной валюте'],
  title: ['Currency converter', 'تحويل العملات', 'Convertisseur de devises', 'Währungsrechner', 'Convertitore di valuta', 'Conversor de divisas', 'Конвертер валют'],
  note: ['Indicative daily rates, not a bank buy/sell quote. Fees excluded. Saved payments keep their original rates.', 'أسعار استرشادية تتحدث يومياً، وليست سعر شراء أو بيع بنك بعينه، ولا تشمل الرسوم. المدفوعات السابقة تحتفظ بسعرها الأصلي.', 'Taux indicatifs quotidiens, pas un cours bancaire achat/vente. Hors frais. Les paiements gardent leur taux initial.', 'Tägliche Richtkurse, keine Bank-An-/Verkaufskurse. Ohne Gebühren. Zahlungen behalten ihren ursprünglichen Kurs.', 'Tassi indicativi giornalieri, non quotazioni bancarie di acquisto/vendita. Commissioni escluse. I pagamenti mantengono il tasso originale.', 'Tipos indicativos diarios, no cotizaciones bancarias de compra/venta. Sin comisiones. Los pagos conservan su tipo original.', 'Ежедневные ориентировочные курсы, не банковские курсы покупки/продажи. Без комиссий. Платежи сохраняют исходный курс.'],
  amount: ['Amount', 'المبلغ', 'Montant', 'Betrag', 'Importo', 'Importe', 'Сумма'],
  from: ['From', 'من', 'De', 'Von', 'Da', 'De', 'Из'],
  to: ['To', 'إلى', 'Vers', 'Nach', 'A', 'A', 'В'],
  swap: ['Swap currencies', 'عكس العملات', 'Inverser les devises', 'Währungen tauschen', 'Scambia valute', 'Intercambiar divisas', 'Поменять валюты'],
  refresh: ['Refresh rates', 'تحديث الأسعار', 'Actualiser les taux', 'Kurse aktualisieren', 'Aggiorna tassi', 'Actualizar tipos', 'Обновить курсы'],
  updated: ['Source updated', 'آخر تحديث من المصدر', 'Mise à jour de la source', 'Quelle aktualisiert', 'Aggiornamento fonte', 'Actualización de la fuente', 'Обновление источника'],
  loading: ['Loading rates…', 'جاري تحميل الأسعار…', 'Chargement des taux…', 'Kurse werden geladen…', 'Caricamento tassi…', 'Cargando tipos…', 'Загрузка курсов…'],
  unavailable: ['Rates unavailable. Try refreshing.', 'الأسعار غير متاحة حالياً. جرّب التحديث.', 'Taux indisponibles. Réessayez.', 'Kurse nicht verfügbar. Erneut laden.', 'Tassi non disponibili. Riprova.', 'Tipos no disponibles. Actualiza.', 'Курсы недоступны. Обновите.'],
  cached: ['Last known rates · refresh unavailable', 'آخر أسعار محفوظة · تعذر التحديث', 'Derniers taux connus · actualisation indisponible', 'Letzte Kurse · Aktualisierung nicht verfügbar', 'Ultimi tassi noti · aggiornamento non disponibile', 'Últimos tipos conocidos · actualización no disponible', 'Последние курсы · обновление недоступно'],
  stale: ['Outdated rates · estimate only', 'أسعار قديمة · تقدير فقط', 'Taux anciens · estimation uniquement', 'Veraltete Kurse · nur Schätzung', 'Tassi non aggiornati · solo stima', 'Tipos antiguos · solo estimación', 'Устаревшие курсы · только оценка'],
  equivalent: ['Approximate EGP value', 'القيمة التقريبية بالجنيه المصري', 'Valeur approximative en EGP', 'Ungefährer EGP-Wert', 'Valore approssimativo in EGP', 'Valor aproximado en EGP', 'Примерная стоимость в EGP'],
  total: ['Total approximate EGP value', 'إجمالي القيمة التقريبية بالجنيه', 'Valeur totale approximative en EGP', 'Ungefährer Gesamtwert in EGP', 'Valore totale approssimativo in EGP', 'Valor total aproximado en EGP', 'Примерная общая стоимость в EGP'],
  invalid: ['Enter a valid non-negative amount.', 'أدخل مبلغاً صحيحاً غير سالب.', 'Saisissez un montant positif ou nul.', 'Gültigen nicht negativen Betrag eingeben.', 'Inserisci un importo valido non negativo.', 'Introduce un importe válido no negativo.', 'Введите корректную неотрицательную сумму.'],
} satisfies Record<string, Tuple>;
export function useExchangeCopy() {
  const { lang } = useI18n();
  return (key: keyof typeof copy) => localize(lang, (b) => copy[key][languages.indexOf(b)] ?? "");
}