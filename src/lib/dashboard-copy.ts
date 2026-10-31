import { useI18n } from './i18n';
import { localize, intlLocale, type SiteLang } from '@/lib/locales';
import type { Lang } from './types';
type Tuple = readonly [string, string, string, string, string, string, string];
const languages: Lang[] = ['en', 'ar', 'fr', 'de', 'it', 'es', 'ru'];
export const dashboardText = {
  workspace: ['Owner workspace','مساحة المالك','Espace propriétaire','Eigentümerbereich','Area proprietario','Área del propietario','Кабинет владельца'],
  operations: ['Operations','التشغيل','Opérations','Betrieb','Operazioni','Operaciones','Операции'],
  website: ['Website','الموقع','Site web','Website','Sito web','Sitio web','Сайт'],
  tools: ['Management','الإدارة','Gestion','Verwaltung','Gestione','Gestión','Управление'],
  local: ['Local demo · this browser only','تجربة محلية · المتصفح ده بس','Démo locale · ce navigateur','Lokale Demo · nur dieser Browser','Demo locale · solo questo browser','Demo local · solo este navegador','Локальная демо · этот браузер'],
  sample: ['Fictional sample data','بيانات تجريبية غير حقيقية','Données fictives','Fiktive Beispieldaten','Dati fittizi','Datos ficticios','Вымышленные данные'],
  today: ['Today at the lodge','النهارده في الفندق','Aujourd’hui au lodge','Heute in der Lodge','Oggi al lodge','Hoy en el lodge','Сегодня в лодже'],
  occupancy: ['Rooms occupied today','الغرف المشغولة النهارده','Chambres occupées','Belegte Zimmer heute','Camere occupate oggi','Habitaciones ocupadas hoy','Занятые номера сегодня'],
  net: ['Net simulated receipts','صافي المقبوضات التجريبية','Encaissements simulés nets','Netto-Demoeinnahmen','Incassi simulati netti','Cobros simulados netos','Чистые демо-поступления'],
  collected: ['Simulated collections','التحصيل التجريبي','Encaissements simulés','Demo-Zahlungseingänge','Incassi simulati','Cobros simulados','Демо-поступления'],
  refunds: ['Completed simulated refunds','استردادات تجريبية مكتملة','Remboursements simulés effectués','Abgeschlossene Demo-Erstattungen','Rimborsi simulati completati','Reembolsos simulados completados','Завершённые демо-возвраты'],
  pendingRefund: ['Refunds pending','استردادات قيد الانتظار','Remboursements en attente','Ausstehende Erstattungen','Rimborsi in attesa','Reembolsos pendientes','Ожидаемые возвраты'],
  finance: ['Financial snapshot','ملخص الحسابات','Aperçu financier','Finanzübersicht','Quadro finanziario','Resumen financiero','Финансовый обзор'],
  recent: ['Recent reservations','آخر الحجوزات','Réservations récentes','Letzte Buchungen','Prenotazioni recenti','Reservas recientes','Последние бронирования'],
  all: ['View all','عرض الكل','Tout voir','Alle anzeigen','Vedi tutto','Ver todo','Смотреть все'],
  activity: ['Activity log','سجل النشاط','Journal d’activité','Aktivitätsprotokoll','Registro attività','Registro de actividad','Журнал действий'],
  readiness: ['Website content','محتوى الموقع','Contenu du site','Website-Inhalte','Contenuti del sito','Contenido del sitio','Контент сайта'],
  theme: ['Change appearance','تغيير المظهر','Changer le thème','Darstellung ändern','Cambia tema','Cambiar apariencia','Изменить тему'],
  collapse: ['Collapse navigation','تصغير القائمة','Réduire le menu','Navigation einklappen','Riduci menu','Contraer menú','Свернуть меню'],
  expand: ['Expand navigation','توسيع القائمة','Développer le menu','Navigation öffnen','Espandi menu','Expandir menú','Развернуть меню'],
  ledger: ['Transaction ledger','سجل المعاملات','Journal des transactions','Transaktionsjournal','Registro transazioni','Registro de transacciones','Журнал транзакций'],
  search: ['Search guest or reference','ابحث بالاسم أو رقم الحجز','Rechercher client ou référence','Gast oder Referenz suchen','Cerca ospite o riferimento','Buscar huésped o referencia','Поиск гостя или номера'],
  export: ['Export','تصدير','Exporter','Exportieren','Esporta','Exportar','Экспорт'],
  demoLoad: ['Add complete sample dataset','إضافة بيانات تجريبية كاملة','Ajouter les données de démonstration','Vollständige Demodaten ergänzen','Aggiungi dati demo completi','Añadir datos de demostración','Добавить полный демо-набор'],
  demoConfirm: ['Add fictional rooms, content and reservations? Existing records will be kept.','نضيف غرف ومحتوى وحجوزات تجريبية؟ بياناتك الحالية هتفضل موجودة.','Ajouter chambres, contenus et réservations fictifs ? Les données existantes seront conservées.','Fiktive Zimmer, Inhalte und Buchungen ergänzen? Vorhandene Daten bleiben erhalten.','Aggiungere camere, contenuti e prenotazioni fittizi? I dati esistenti restano.','¿Añadir habitaciones, contenido y reservas ficticias? Se conservarán los datos existentes.','Добавить вымышленные номера, контент и бронирования? Существующие записи сохранятся.'],
  saved: ['Saved in this browser','اتحفظ في المتصفح','Enregistré dans ce navigateur','In diesem Browser gespeichert','Salvato in questo browser','Guardado en este navegador','Сохранено в этом браузере'],
  failed: ['Could not save. Check available browser storage.','الحفظ ما تمش؛ راجع مساحة تخزين المتصفح.','Échec de sauvegarde. Vérifiez le stockage du navigateur.','Speichern fehlgeschlagen. Browserspeicher prüfen.','Salvataggio non riuscito. Controlla lo spazio del browser.','No se pudo guardar. Revisa el espacio del navegador.','Не удалось сохранить. Проверьте хранилище браузера.'],
  balance: ['Outstanding balance','المبلغ المتبقي','Solde restant','Offener Betrag','Saldo residuo','Saldo pendiente','Остаток к оплате'],
  tax: ['Tax on active bookings','ضرائب الحجوزات النشطة','Taxes des réservations actives','Steuern aktiver Buchungen','Imposte prenotazioni attive','Impuestos de reservas activas','Налоги активных бронирований'],
  fees: ['Fees on active bookings','رسوم الحجوزات النشطة','Frais des réservations actives','Gebühren aktiver Buchungen','Commissioni prenotazioni attive','Cargos de reservas activas','Сборы активных бронирований'],
  payment: ['Payment','دفع','Paiement','Zahlung','Pagamento','Pago','Платёж'],
  refund: ['Refund','استرداد','Remboursement','Erstattung','Rimborso','Reembolso','Возврат'],
  simulated_success: ['Settled · simulated','مكتمل · تجريبي','Réglé · simulé','Gebucht · simuliert','Completato · simulato','Completado · simulado','Проведён · симуляция'],
  simulated_failed: ['Failed · simulated','فشل · تجريبي','Échec · simulé','Fehlgeschlagen · simuliert','Fallito · simulato','Fallido · simulado','Ошибка · симуляция'],
  simulated_pending: ['Pending · simulated','قيد الانتظار · تجريبي','En attente · simulé','Ausstehend · simuliert','In attesa · simulato','Pendiente · simulado','Ожидается · симуляция'],
  simulated_refund_pending: ['Refund pending · simulated','الاسترداد منتظر · تجريبي','Remboursement en attente · simulé','Erstattung ausstehend · simuliert','Rimborso in attesa · simulato','Reembolso pendiente · simulado','Возврат ожидается · симуляция'],
  simulated_refund_completed: ['Refunded · simulated','تم الاسترداد · تجريبي','Remboursé · simulé','Erstattet · simuliert','Rimborsato · simulato','Reembolsado · simulado','Возвращён · симуляция'],
} satisfies Record<string, Tuple>;
export type DashboardKey = keyof typeof dashboardText;
export function useDashboardCopy() {
  const { lang } = useI18n();
  return (key: DashboardKey): string => localize(lang, (b) => dashboardText[key][languages.indexOf(b)] ?? "");
}
export function demoL(en: string, ar: string, fr: string, de: string, it: string, es: string, ru: string): Record<Lang,string> {
  return { en, ar, fr, de, it, es, ru };
}