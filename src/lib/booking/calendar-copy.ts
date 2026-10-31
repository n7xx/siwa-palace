import { useI18n } from "@/lib/i18n";
import { localize, intlLocale, type SiteLang } from '@/lib/locales';
import type { Lang } from "@/lib/types";
import { enUS, enGB, ar, fr, de, it, es, ru, nl, pt, ptBR, nb, fi, sv, da, cs, hu, ro, ja, zhCN, zhTW, pl, el, tr, bg, ko, lv, uk, hi, id, ms, th, et, hr, lt, sk, srLatn, sl, vi, is } from "date-fns/locale";

export const calendarLocales: Record<SiteLang, typeof enUS> = { en: enUS, ar, fr, de, it, es, ru,
  "en-GB": enGB, nl, "es-AR": es, "es-MX": es, "pt-PT": pt, "pt-BR": ptBR, no: nb, fi, sv, da, cs, hu, ro, ja, "zh-CN": zhCN, "zh-TW": zhTW,
  pl, el, tr, bg, ko, lv, uk, hi, id, ms, th, et, hr, lt, sk, sr: srLatn, sl, vi, tl: enUS, is };
const order: Lang[] = ["en", "ar", "fr", "de", "it", "es", "ru"];
export const copy = {
  title: ["Availability calendar", "تقويم توافر الغرفة", "Calendrier des disponibilités", "Verfügbarkeitskalender", "Calendario disponibilità", "Calendario de disponibilidad", "Календарь доступности"],
  available: ["Available", "متاح", "Disponible", "Verfügbar", "Disponibile", "Disponible", "Доступно"],
  booked: ["Booked", "محجوز", "Réservé", "Gebucht", "Prenotato", "Reservado", "Забронировано"],
  remaining: ["Rooms still available", "غرف لسه متاحة", "Chambres encore disponibles", "Noch verfügbare Zimmer", "Camere ancora disponibili", "Habitaciones aún disponibles", "Осталось свободных номеров"],
  saveError: ["Could not save the booking. Check browser storage and try again.", "الحجز ما اتحفظش. راجع مساحة التخزين في المتصفح وجرب تاني.", "Réservation non enregistrée. Vérifiez le stockage du navigateur.", "Buchung nicht gespeichert. Prüfen Sie den Browserspeicher.", "Prenotazione non salvata. Controlla lo spazio del browser.", "No se guardó la reserva. Revisa el almacenamiento del navegador.", "Бронирование не сохранено. Проверьте хранилище браузера."],
  occupied: ["Occupied / unavailable", "مشغول / غير متاح", "Occupé / indisponible", "Belegt / nicht verfügbar", "Occupato / non disponibile", "Ocupado / no disponible", "Занято / недоступно"],
  selected: ["Your stay", "إقامتك", "Votre séjour", "Ihr Aufenthalt", "Il tuo soggiorno", "Tu estancia", "Ваше проживание"],
  arrival: ["Choose check-in", "اختار يوم الوصول", "Choisir l’arrivée", "Anreise wählen", "Scegli l’arrivo", "Elige la llegada", "Выберите заезд"],
  departure: ["Choose check-out", "اختار يوم المغادرة", "Choisir le départ", "Abreise wählen", "Scegli la partenza", "Elige la salida", "Выберите выезд"],
  reset: ["Clear dates", "مسح التواريخ", "Effacer les dates", "Daten löschen", "Cancella date", "Borrar fechas", "Сбросить даты"],
  continue: ["See rates & book", "شوف الأسعار واحجز", "Voir les tarifs et réserver", "Preise ansehen und buchen", "Vedi tariffe e prenota", "Ver tarifas y reservar", "Тарифы и бронирование"],
  invalid: ["This stay includes unavailable nights. Choose different dates.", "الإقامة دي فيها ليالي مش متاحة. اختار تواريخ تانية.", "Ce séjour comprend des nuits indisponibles. Choisissez d’autres dates.", "Dieser Aufenthalt enthält nicht verfügbare Nächte. Wählen Sie andere Daten.", "Il soggiorno include notti non disponibili. Scegli altre date.", "La estancia incluye noches no disponibles. Elige otras fechas.", "В этот период есть недоступные ночи. Выберите другие даты."],
  empty: ["No booking inventory is linked to this room yet.", "لسه مفيش غرف متاحة للحجز مرتبطة بالغرفة دي.", "Aucun inventaire de réservation associé.", "Noch kein Buchungsinventar verknüpft.", "Nessun inventario prenotabile collegato.", "No hay inventario de reserva vinculado.", "Номера для бронирования ещё не привязаны."],
  category: ["Availability for this room type, not a specific room.", "التوافر لنوع الغرفة، مش لأوضة بعينها.", "Disponibilité de cette catégorie, pas d’une chambre précise.", "Verfügbarkeit dieser Kategorie, nicht eines bestimmten Zimmers.", "Disponibilità della categoria, non di una camera specifica.", "Disponibilidad de esta categoría, no de una habitación específica.", "Доступность категории, не конкретного номера."],
} satisfies Record<string, readonly [string, string, string, string, string, string, string]>;
export function useCalendarCopy() {
  const { lang } = useI18n();
  return (key: keyof typeof copy) => localize(lang, (b) => copy[key][order.indexOf(b)] ?? "");
}