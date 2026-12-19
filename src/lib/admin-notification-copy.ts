import type { Lang } from "./types";

export type NotificationCopyKey =
  | "title"
  | "empty"
  | "markAllRead"
  | "clear"
  | "enableSound"
  | "soundOn"
  | "soundOff"
  | "testSound"
  | "browser"
  | "bookings"
  | "money"
  | "messages"
  | "website"
  | "newBooking"
  | "bookingUpdated"
  | "newMoney"
  | "moneyUpdated"
  | "newMessage"
  | "messageUpdated"
  | "websiteUpdated"
  | "open"
  | "settings"
  | "unread"
  | "close"
  | "dismiss"
  | "today"
  | "yesterday"
  | "updates"
  | "reservations"
  | "payments"
  | "tabReceipts"
  | "contactMessages"
  | "supportChat"
  | "emailOutbox"
  | "tabPaymentLink"
  | "tabLinkEmailDelivered"
  | "tabLinkAccountSeen"
  | "tabLinkEmailFailed"
  | "rooms"
  | "rates"
  | "inventory"
  | "gallery"
  | "content"
  | "users"
  | "storage"
  | "holds"
  | "system";

const en: Record<NotificationCopyKey, string> = {
  title: "Notifications",
  empty: "No new notifications yet.",
  markAllRead: "Mark all read",
  clear: "Clear",
  enableSound: "Enable sound",
  soundOn: "Sound on",
  soundOff: "Sound off",
  testSound: "Test sound",
  browser: "Browser alerts",
  bookings: "Bookings",
  money: "Money",
  messages: "Messages and email",
  website: "Website and system",
  newBooking: "New booking received",
  bookingUpdated: "Booking updated",
  newMoney: "New money recorded",
  moneyUpdated: "Money record updated",
  newMessage: "New message received",
  messageUpdated: "Message or email updated",
  websiteUpdated: "Website or system updated",
  open: "Open",
  settings: "Notification settings",
  unread: "unread notifications",
  close: "Close notifications",
  dismiss: "Dismiss notification",
  today: "Today",
  yesterday: "Yesterday",
  updates: "updates",
  reservations: "Reservations",
  payments: "Payments",
  tabReceipts: "Tab receipts",
  contactMessages: "Contact messages",
  supportChat: "Support chat",
  emailOutbox: "Email delivery",
  tabPaymentLink: "Tab payment link",
  tabLinkEmailDelivered: "Tab link delivered to customer email",
  tabLinkAccountSeen: "Customer saw the Tab link in their account",
  tabLinkEmailFailed: "Tab link email could not be delivered",
  rooms: "Rooms",
  rates: "Rates and policies",
  inventory: "Inventory",
  gallery: "Gallery",
  content: "Website content",
  users: "Team and users",
  storage: "Media files",
  holds: "Booking holds",
  system: "System",
};

const ar: Record<NotificationCopyKey, string> = {
  title: "الإشعارات",
  empty: "لا توجد إشعارات جديدة بعد.",
  markAllRead: "تعليم الكل كمقروء",
  clear: "مسح",
  enableSound: "تفعيل الصوت",
  soundOn: "الصوت يعمل",
  soundOff: "الصوت متوقف",
  testSound: "تجربة الصوت",
  browser: "تنبيهات المتصفح",
  bookings: "الحجوزات",
  money: "الفلوس",
  messages: "الرسائل والإيميل",
  website: "الويبسايت والنظام",
  newBooking: "وصل حجز جديد",
  bookingUpdated: "تم تحديث حجز",
  newMoney: "تم تسجيل فلوس جديدة",
  moneyUpdated: "تم تحديث سجل فلوس",
  newMessage: "وصلت رسالة جديدة",
  messageUpdated: "تم تحديث رسالة أو إيميل",
  websiteUpdated: "تم تحديث الويبسايت أو النظام",
  open: "فتح",
  settings: "إعدادات الإشعارات",
  unread: "إشعارات غير مقروءة",
  close: "إغلاق الإشعارات",
  dismiss: "إخفاء الإشعار",
  today: "النهارده",
  yesterday: "امبارح",
  updates: "تحديثات",
  reservations: "الحجوزات",
  payments: "المدفوعات",
  tabReceipts: "إيصالات Tab",
  contactMessages: "رسائل التواصل",
  supportChat: "شات الدعم",
  emailOutbox: "تسليم الإيميلات",
  tabPaymentLink: "رابط دفع Tab",
  tabLinkEmailDelivered: "وصل لينك Tab لإيميل العميل",
  tabLinkAccountSeen: "العميل شاف لينك Tab في حسابه",
  tabLinkEmailFailed: "إيميل لينك Tab ما وصلش للعميل",
  rooms: "الغرف",
  rates: "الأسعار والسياسات",
  inventory: "المخزون والتوفر",
  gallery: "الجاليري",
  content: "محتوى الويبسايت",
  users: "الفريق والمستخدمين",
  storage: "ملفات الميديا",
  holds: "حجوزات مؤقتة",
  system: "النظام",
};

const fr = {
  ...en,
  title: "Notifications",
  empty: "Aucune nouvelle notification.",
  markAllRead: "Tout marquer comme lu",
  clear: "Effacer",
  enableSound: "Activer le son",
  soundOn: "Son activé",
  soundOff: "Son désactivé",
  testSound: "Tester le son",
  browser: "Alertes du navigateur",
  bookings: "Réservations",
  money: "Argent",
  messages: "Messages et e-mails",
  website: "Site et système",
  newBooking: "Nouvelle réservation reçue",
  bookingUpdated: "Réservation mise à jour",
  newMoney: "Nouvel argent enregistré",
  moneyUpdated: "Enregistrement financier mis à jour",
  newMessage: "Nouveau message reçu",
  messageUpdated: "Message ou e-mail mis à jour",
  websiteUpdated: "Site ou système mis à jour",
  open: "Ouvrir",
  settings: "Paramètres de notification",
  unread: "notifications non lues",
  close: "Fermer les notifications",
  dismiss: "Masquer la notification",
  today: "Aujourd’hui",
  yesterday: "Hier",
  updates: "mises à jour",
};
const de = {
  ...en,
  title: "Benachrichtigungen",
  empty: "Noch keine neuen Benachrichtigungen.",
  markAllRead: "Alle als gelesen markieren",
  clear: "Leeren",
  enableSound: "Ton aktivieren",
  soundOn: "Ton an",
  soundOff: "Ton aus",
  testSound: "Ton testen",
  browser: "Browserhinweise",
  bookings: "Buchungen",
  money: "Geld",
  messages: "Nachrichten und E-Mail",
  website: "Website und System",
  newBooking: "Neue Buchung erhalten",
  bookingUpdated: "Buchung aktualisiert",
  newMoney: "Neues Geld erfasst",
  moneyUpdated: "Geldeintrag aktualisiert",
  newMessage: "Neue Nachricht erhalten",
  messageUpdated: "Nachricht oder E-Mail aktualisiert",
  websiteUpdated: "Website oder System aktualisiert",
  open: "Öffnen",
  settings: "Benachrichtigungseinstellungen",
  unread: "ungelesene Benachrichtigungen",
  close: "Benachrichtigungen schließen",
  dismiss: "Benachrichtigung ausblenden",
  today: "Heute",
  yesterday: "Gestern",
  updates: "Aktualisierungen",
};
const it = {
  ...en,
  title: "Notifiche",
  empty: "Nessuna nuova notifica.",
  markAllRead: "Segna tutte come lette",
  clear: "Cancella",
  enableSound: "Attiva audio",
  soundOn: "Audio attivo",
  soundOff: "Audio disattivo",
  testSound: "Prova audio",
  browser: "Avvisi browser",
  bookings: "Prenotazioni",
  money: "Denaro",
  messages: "Messaggi ed email",
  website: "Sito e sistema",
  newBooking: "Nuova prenotazione ricevuta",
  bookingUpdated: "Prenotazione aggiornata",
  newMoney: "Nuovo denaro registrato",
  moneyUpdated: "Registro denaro aggiornato",
  newMessage: "Nuovo messaggio ricevuto",
  messageUpdated: "Messaggio o email aggiornati",
  websiteUpdated: "Sito o sistema aggiornati",
  open: "Apri",
  settings: "Impostazioni notifiche",
  unread: "notifiche non lette",
  close: "Chiudi notifiche",
  dismiss: "Nascondi notifica",
  today: "Oggi",
  yesterday: "Ieri",
  updates: "aggiornamenti",
};
const es = {
  ...en,
  title: "Notificaciones",
  empty: "Aún no hay notificaciones nuevas.",
  markAllRead: "Marcar todo como leído",
  clear: "Borrar",
  enableSound: "Activar sonido",
  soundOn: "Sonido activado",
  soundOff: "Sonido desactivado",
  testSound: "Probar sonido",
  browser: "Alertas del navegador",
  bookings: "Reservas",
  money: "Dinero",
  messages: "Mensajes y correo",
  website: "Sitio web y sistema",
  newBooking: "Nueva reserva recibida",
  bookingUpdated: "Reserva actualizada",
  newMoney: "Nuevo dinero registrado",
  moneyUpdated: "Registro de dinero actualizado",
  newMessage: "Nuevo mensaje recibido",
  messageUpdated: "Mensaje o correo actualizado",
  websiteUpdated: "Sitio web o sistema actualizado",
  open: "Abrir",
  settings: "Ajustes de notificaciones",
  unread: "notificaciones no leídas",
  close: "Cerrar notificaciones",
  dismiss: "Ocultar notificación",
  today: "Hoy",
  yesterday: "Ayer",
  updates: "actualizaciones",
};
const ru = {
  ...en,
  title: "Уведомления",
  empty: "Новых уведомлений пока нет.",
  markAllRead: "Отметить все как прочитанные",
  clear: "Очистить",
  enableSound: "Включить звук",
  soundOn: "Звук включён",
  soundOff: "Звук выключен",
  testSound: "Проверить звук",
  browser: "Уведомления браузера",
  bookings: "Бронирования",
  money: "Деньги",
  messages: "Сообщения и почта",
  website: "Сайт и система",
  newBooking: "Получено новое бронирование",
  bookingUpdated: "Бронирование обновлено",
  newMoney: "Записаны новые деньги",
  moneyUpdated: "Запись о деньгах обновлена",
  newMessage: "Получено новое сообщение",
  messageUpdated: "Сообщение или письмо обновлено",
  websiteUpdated: "Сайт или система обновлены",
  open: "Открыть",
  settings: "Настройки уведомлений",
  unread: "непрочитанных уведомлений",
  close: "Закрыть уведомления",
  dismiss: "Скрыть уведомление",
  today: "Сегодня",
  yesterday: "Вчера",
  updates: "обновлений",
};

const COPY: Record<Lang, Record<NotificationCopyKey, string>> = { en, ar, fr, de, it, es, ru };
export function notificationCopy(lang: string, key: NotificationCopyKey): string {
  return (COPY[lang as Lang] ?? en)[key];
}
