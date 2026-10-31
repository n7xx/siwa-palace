import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Currency, Lang } from "./types";
import { EXTRA_LANGUAGES, isExtraLang, loadExtraLang, localize, type SiteLang } from "./locales";
export type { SiteLang } from "./locales";

export const LANGUAGES: { code: Lang; label: string; dir: "ltr" | "rtl" }[] = [
  { code: "ar", label: "العربية", dir: "rtl" },
  { code: "en", label: "English", dir: "ltr" },
  { code: "fr", label: "Français", dir: "ltr" },
  { code: "de", label: "Deutsch", dir: "ltr" },
  { code: "it", label: "Italiano", dir: "ltr" },
  { code: "es", label: "Español", dir: "ltr" },
  { code: "ru", label: "Русский", dir: "ltr" },
];

type Dict = Record<string, string>;

export const en: Dict = {
  "nav.home": "Home",
  "nav.rooms": "Rooms",
  "nav.gallery": "Gallery",
  "nav.about": "About",
  "nav.contact": "Contact",
  "nav.bookingLookup": "Find booking",
  "nav.admin": "Owner dashboard",
  "nav.bookNow": "Book now",
  "common.language": "Language",
  "common.currency": "Currency",
  "common.demoBadge": "Demo data",
  "common.demoRatesNote":
    "Converted prices use configurable demonstration rates — not live exchange quotes.",
  "common.checkIn": "Arrival",
  "common.checkOut": "Departure",
  "common.adults": "Adults",
  "common.children": "Children",
  "common.rooms": "Rooms",
  "common.guests": "Guests",
  "common.search": "Search availability",
  "common.perNight": "per night",
  "common.nights": "nights",
  "common.total": "Total",
  "common.status": "Status",
  "common.actions": "Actions",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.delete": "Delete",
  "common.edit": "Edit",
  "common.create": "Create",
  "common.confirm": "Confirm",
  "common.back": "Back",
  "common.close": "Close",
  "common.required": "Required",
  "common.placeholderPhoto": "Placeholder image — awaiting hotel photography",
  "common.viewDetails": "View details",
  "common.from": "From",
  "common.all": "All",
  "home.heroTitle": "An eco-lodge in the heart of Siwa Oasis",
  "home.heroSubtitle":
    "Earthen architecture, palm groves and desert stillness — a calm retreat shaped by its surroundings.",
  "home.introTitle": "Welcome to Siwa Palace",
  "home.roomsTitle": "Rooms & suites",
  "home.roomsSubtitle": "Simple, comfortable rooms built with natural local materials.",
  "home.experienceTitle": "The Siwa experience",
  "home.galleryTitle": "Gallery",
  "home.practicalTitle": "Practical information",
  "home.viewAllRooms": "View all rooms",
  "home.viewGallery": "View gallery",
  "rooms.title": "Accommodation",
  "rooms.subtitle": "Browse our demo room inventory. All records are editable by the owner.",
  "rooms.filterCategory": "Category",
  "rooms.filterGuests": "Guests",
  "rooms.filterMaxPrice": "Max price / night",
  "rooms.sortPriceAsc": "Price: low to high",
  "rooms.sortPriceDesc": "Price: high to low",
  "rooms.sortCapacity": "Capacity",
  "rooms.available": "Available for your dates",
  "rooms.unavailable": "Not available for your dates",
  "rooms.empty": "No rooms match your filters.",
  "rooms.single": "Single",
  "rooms.double": "Double",
  "rooms.triple": "Triple",
  "rooms.sleeps": "Sleeps",
  "room.amenities": "Amenities",
  "room.bookThis": "Book this room",
  "room.priceBreakdown": "Price breakdown",
  "room.baseRate": "Base rate",
  "room.selectDates": "Select dates to see availability and pricing.",
  "booking.title": "Your booking",
  "booking.stepDates": "Dates",
  "booking.stepRoom": "Room",
  "booking.stepGuests": "Guest details",
  "booking.stepPayment": "Payment",
  "booking.stepConfirm": "Confirmation",
  "booking.guestName": "Full name",
  "booking.guestEmail": "Email",
  "booking.guestPhone": "Phone",
  "booking.notes": "Notes (optional)",
  "booking.paymentMethod": "Payment method",
  "booking.cardDemo": "Card payment (simulation only)",
  "booking.payAtProperty": "Pay at property (demo selection)",
  "booking.demoNotice":
    "This checkout is a prototype. No real payment is processed and no card details are collected or stored.",
  "booking.complete": "Complete simulated booking",
  "booking.confirmed": "Demo booking created",
  "booking.confirmedNote":
    "This is a simulated reservation stored locally in your browser. It is not a reservation accepted by the hotel.",
  "booking.reference": "Booking reference",
  "booking.invalidDates": "Please choose a departure date after your arrival date.",
  "booking.invalidGuests": "Guest count exceeds the room capacity.",
  "booking.requiredFields": "Please fill in all required fields.",
  "booking.noAvailability": "Not enough availability for the selected dates.",
  "booking.subtotal": "Room subtotal",
  "booking.taxes": "Taxes & fees",
  "booking.deposit": "Deposit due",
  "booking.lookupTitle": "Find your booking",
  "booking.lookupNote": "Enter your booking reference and the email used at booking.",
  "booking.lookup": "Look up",
  "booking.notFound": "No booking found with those details.",
  "booking.status.pending": "Pending",
  "booking.status.confirmed": "Confirmed",
  "booking.status.cancelled": "Cancelled",
  "booking.pay.not_paid": "Not paid",
  "booking.pay.simulated_paid": "Simulated payment completed",
  "booking.pay.demo_failed": "Payment failed in demo mode",
  "booking.pay.pay_at_property": "Pay at property selected (demo)",
  "gallery.title": "Gallery",
  "gallery.empty": "No media in this category yet.",
  "about.title": "About Siwa Palace",
  "about.faq": "Frequently asked questions",
  "contact.title": "Contact",
  "contact.phone": "Phone",
  "contact.email": "Email",
  "contact.address": "Address",
  "contact.map": "Map",
  "contact.unconfigured": "To be configured by the owner",
  "contact.followUs": "Follow us",
  "footer.tagline": "Eco-lodges & houses — Siwa Oasis, Egypt",
  "footer.rights": "All rights reserved.",
  "admin.title": "Owner dashboard",
  "admin.demoNotice":
    "Local demo environment — data lives in this browser only and is not shared with the hotel.",
  "admin.overview": "Overview",
  "admin.rooms": "Rooms",
  "admin.bookings": "Bookings",
  "admin.content": "Content",
  "admin.gallery": "Gallery",
  "admin.settings": "Settings",
  "admin.integrations": "Integrations",
  "admin.backToSite": "Back to website",
  "admin.metric.totalRooms": "Configured rooms",
  "admin.metric.available": "Available (next 7 nights)",
  "admin.metric.active": "Active reservations",
  "admin.metric.pending": "Pending",
  "admin.metric.confirmed": "Confirmed",
  "admin.metric.cancelled": "Cancelled",
  "admin.metric.revenue": "Demo revenue (confirmed)",
  "admin.metric.occupancy": "Occupancy (next 7 nights)",
  "admin.newRoom": "New room",
  "admin.newBooking": "New demo booking",
  "admin.roomName": "Room name",
  "admin.category": "Category",
  "admin.capacity": "Capacity",
  "admin.inventory": "Inventory (units)",
  "admin.baseRate": "Base rate (EGP / night)",
  "admin.active": "Active",
  "admin.deleteBlocked":
    "This room has booking history. Deactivate it instead, or delete its bookings first.",
  "admin.deleteConfirm": "Are you sure? This cannot be undone.",
  "admin.resetDemo": "Reset demo data",
  "admin.resetConfirm":
    "This restores the initial sample dataset and discards all local edits. Continue?",
  "admin.export": "Export demo data (JSON)",
  "admin.missingTranslation": "Missing translation",
  "admin.editLanguage": "Editing language",
  "admin.published": "Published",
  "admin.unpublished": "Unpublished",
  "admin.newFaq": "New FAQ",
  "admin.newBlock": "New content block",
  "admin.newGalleryItem": "New gallery item",
  "admin.settingsSaved": "Settings saved.",
  "admin.demoRates": "Demo exchange rates (per 1 EGP)",
  "admin.taxPercent": "Tax / fee % (0 = not configured)",
  "admin.depositPercent": "Deposit % (0 = not configured)",
  "admin.contactDetails": "Contact details",
  "admin.checkInTime": "Check-in time",
  "admin.checkOutTime": "Check-out time",
  "admin.cancellationPolicy": "Cancellation policy",
  "admin.integration.notConnected": "Not connected",
  "admin.integration.lastSync": "Last synchronization: not available",
  "admin.integration.note":
    "No external provider is connected. These entries describe what a future, verified integration would synchronize.",
  "admin.integration.rooms": "Room inventory, rates and availability",
  "admin.integration.bookings": "Reservations and guest details",
  "admin.imageUrl": "Image URL (leave empty for placeholder)",
  "admin.caption": "Caption",
  "admin.visible": "Visible",
  "admin.order": "Order",
  "admin.bookingHistory": "Price breakdown & details",
  "admin.changeStatus": "Change status",
  "admin.filters": "Filters",
  "admin.reference": "Reference",
  "admin.guest": "Guest",
  "admin.room": "Room",
  "admin.dates": "Dates",
  "admin.contentBlocks": "Content blocks",
  "admin.faqs": "FAQs",
  "admin.missing": "missing",
  "error.generic": "Something went wrong. Please try again.",
  "admin.publish": "Publish", "admin.unpublish": "Unpublish",
  "home.heroEyebrow": "Siwa Oasis · Egypt",
  "home.scroll": "Scroll",
  "home.awaitingContent": "This section is awaiting owner-verified content. Nothing unverified is shown here.",
  "about.awaitingStory": "The verified story of the property will appear here once supplied by the owner.",
  "admin.contentStatus": "Content status",
  "admin.status.draft": "Draft",
  "admin.status.needs_verification": "Needs verification",
  "admin.status.approved": "Approved",
  "admin.status.published": "Published",
  "admin.needsAttention": "content item(s) need verification before they can be published",
};

const ar: Dict = {
  "nav.home": "الرئيسية",
  "nav.rooms": "الغرف",
  "nav.gallery": "المعرض",
  "nav.about": "عن الفندق",
  "nav.contact": "اتصل بنا",
  "nav.bookingLookup": "البحث عن حجز",
  "nav.admin": "لوحة المالك",
  "nav.bookNow": "احجز الآن",
  "common.language": "اللغة",
  "common.currency": "العملة",
  "common.demoBadge": "بيانات تجريبية",
  "common.demoRatesNote": "الأسعار المحوّلة تستخدم أسعار صرف تجريبية قابلة للإعداد — وليست أسعاراً حية.",
  "common.checkIn": "الوصول",
  "common.checkOut": "المغادرة",
  "common.adults": "البالغون",
  "common.children": "الأطفال",
  "common.rooms": "الغرف",
  "common.guests": "الضيوف",
  "common.search": "ابحث عن التوفر",
  "common.perNight": "لليلة",
  "common.nights": "ليالٍ",
  "common.total": "الإجمالي",
  "common.status": "الحالة",
  "common.actions": "إجراءات",
  "common.save": "حفظ",
  "common.cancel": "إلغاء",
  "common.delete": "حذف",
  "common.edit": "تعديل",
  "common.create": "إنشاء",
  "common.confirm": "تأكيد",
  "common.back": "رجوع",
  "common.close": "إغلاق",
  "common.required": "مطلوب",
  "common.placeholderPhoto": "صورة مؤقتة — بانتظار صور الفندق",
  "common.viewDetails": "عرض التفاصيل",
  "common.from": "ابتداءً من",
  "common.all": "الكل",
  "home.heroTitle": "فندق بيئي في قلب واحة سيوة",
  "home.heroSubtitle": "عمارة طينية وبساتين نخيل وسكون الصحراء — ملاذ هادئ تشكّله طبيعة المكان.",
  "home.introTitle": "مرحباً بكم في قصر سيوة",
  "home.roomsTitle": "الغرف والأجنحة",
  "home.roomsSubtitle": "غرف بسيطة ومريحة مبنية بمواد محلية طبيعية.",
  "home.experienceTitle": "تجربة سيوة",
  "home.galleryTitle": "المعرض",
  "home.practicalTitle": "معلومات عملية",
  "home.viewAllRooms": "عرض جميع الغرف",
  "home.viewGallery": "عرض المعرض",
  "rooms.title": "الإقامة",
  "rooms.subtitle": "تصفح بيانات الغرف التجريبية. جميع السجلات قابلة للتعديل من قبل المالك.",
  "rooms.filterCategory": "الفئة",
  "rooms.filterGuests": "الضيوف",
  "rooms.filterMaxPrice": "أقصى سعر / ليلة",
  "rooms.sortPriceAsc": "السعر: من الأقل إلى الأعلى",
  "rooms.sortPriceDesc": "السعر: من الأعلى إلى الأقل",
  "rooms.sortCapacity": "السعة",
  "rooms.available": "متاحة لتواريخك",
  "rooms.unavailable": "غير متاحة لتواريخك",
  "rooms.empty": "لا توجد غرف تطابق عوامل التصفية.",
  "rooms.single": "مفردة",
  "rooms.double": "مزدوجة",
  "rooms.triple": "ثلاثية",
  "rooms.sleeps": "تتسع لـ",
  "room.amenities": "وسائل الراحة",
  "room.bookThis": "احجز هذه الغرفة",
  "room.priceBreakdown": "تفاصيل السعر",
  "room.baseRate": "السعر الأساسي",
  "room.selectDates": "اختر التواريخ لعرض التوفر والأسعار.",
  "booking.title": "حجزك",
  "booking.stepDates": "التواريخ",
  "booking.stepRoom": "الغرفة",
  "booking.stepGuests": "بيانات الضيف",
  "booking.stepPayment": "الدفع",
  "booking.stepConfirm": "التأكيد",
  "booking.guestName": "الاسم الكامل",
  "booking.guestEmail": "البريد الإلكتروني",
  "booking.guestPhone": "الهاتف",
  "booking.notes": "ملاحظات (اختياري)",
  "booking.paymentMethod": "طريقة الدفع",
  "booking.cardDemo": "دفع بالبطاقة (محاكاة فقط)",
  "booking.payAtProperty": "الدفع في العقار (اختيار تجريبي)",
  "booking.demoNotice": "هذه عملية دفع تجريبية. لا يتم معالجة أي دفع حقيقي ولا يتم جمع أو تخزين بيانات البطاقات.",
  "booking.complete": "إتمام الحجز التجريبي",
  "booking.confirmed": "تم إنشاء الحجز التجريبي",
  "booking.confirmedNote": "هذا حجز محاكى يُخزن محلياً في متصفحك. ليس حجزاً مقبولاً من الفندق.",
  "booking.reference": "رقم الحجز",
  "booking.invalidDates": "يرجى اختيار تاريخ مغادرة بعد تاريخ الوصول.",
  "booking.invalidGuests": "عدد الضيوف يتجاوز سعة الغرفة.",
  "booking.requiredFields": "يرجى ملء جميع الحقول المطلوبة.",
  "booking.noAvailability": "لا يوجد توفر كافٍ للتواريخ المحددة.",
  "booking.subtotal": "المجموع الفرعي للغرفة",
  "booking.taxes": "الضرائب والرسوم",
  "booking.deposit": "العربون المستحق",
  "booking.lookupTitle": "البحث عن حجزك",
  "booking.lookupNote": "أدخل رقم الحجز والبريد الإلكتروني المستخدم عند الحجز.",
  "booking.lookup": "بحث",
  "booking.notFound": "لم يتم العثور على حجز بهذه البيانات.",
  "booking.status.pending": "قيد الانتظار",
  "booking.status.confirmed": "مؤكد",
  "booking.status.cancelled": "ملغى",
  "booking.pay.not_paid": "غير مدفوع",
  "booking.pay.simulated_paid": "تم الدفع (محاكاة)",
  "booking.pay.demo_failed": "فشل الدفع في الوضع التجريبي",
  "booking.pay.pay_at_property": "تم اختيار الدفع في العقار (تجريبي)",
  "gallery.title": "المعرض",
  "gallery.empty": "لا توجد وسائط في هذه الفئة بعد.",
  "about.title": "عن قصر سيوة",
  "about.faq": "الأسئلة الشائعة",
  "contact.title": "اتصل بنا",
  "contact.phone": "الهاتف",
  "contact.email": "البريد الإلكتروني",
  "contact.address": "العنوان",
  "contact.map": "الخريطة",
  "contact.unconfigured": "سيتم إعداده من قبل المالك",
  "contact.followUs": "تابعنا",
  "footer.tagline": "إقامة وبيوت صديقة للبيئة — واحة سيوة، مصر",
  "footer.rights": "جميع الحقوق محفوظة.",
  "admin.title": "لوحة تحكم المالك",
  "admin.demoNotice": "بيئة تجريبية محلية — البيانات موجودة في هذا المتصفح فقط ولا تُشارك مع الفندق.",
  "admin.overview": "نظرة عامة",
  "admin.rooms": "الغرف",
  "admin.bookings": "الحجوزات",
  "admin.content": "المحتوى",
  "admin.gallery": "المعرض",
  "admin.settings": "الإعدادات",
  "admin.integrations": "التكاملات",
  "admin.backToSite": "العودة إلى الموقع",
  "admin.metric.totalRooms": "الغرف المعدّة",
  "admin.metric.available": "المتاح (٧ ليالٍ قادمة)",
  "admin.metric.active": "الحجوزات النشطة",
  "admin.metric.pending": "قيد الانتظار",
  "admin.metric.confirmed": "مؤكد",
  "admin.metric.cancelled": "ملغى",
  "admin.metric.revenue": "إيرادات تجريبية (مؤكدة)",
  "admin.metric.occupancy": "الإشغال (٧ ليالٍ قادمة)",
  "admin.newRoom": "غرفة جديدة",
  "admin.newBooking": "حجز تجريبي جديد",
  "admin.roomName": "اسم الغرفة",
  "admin.category": "الفئة",
  "admin.capacity": "السعة",
  "admin.inventory": "المخزون (الوحدات)",
  "admin.baseRate": "السعر الأساسي (جنيه / ليلة)",
  "admin.active": "نشط",
  "admin.deleteBlocked": "هذه الغرفة لها سجل حجوزات. عطّلها بدلاً من ذلك أو احذف حجوزاتها أولاً.",
  "admin.deleteConfirm": "هل أنت متأكد؟ لا يمكن التراجع عن هذا.",
  "admin.resetDemo": "إعادة تعيين البيانات التجريبية",
  "admin.resetConfirm": "سيؤدي هذا إلى استعادة مجموعة البيانات الأولية وتجاهل جميع التعديلات المحلية. متابعة؟",
  "admin.export": "تصدير البيانات التجريبية (JSON)",
  "admin.missingTranslation": "ترجمة مفقودة",
  "admin.editLanguage": "لغة التحرير",
  "admin.published": "منشور",
  "admin.unpublished": "غير منشور",
  "admin.newFaq": "سؤال جديد",
  "admin.newBlock": "كتلة محتوى جديدة",
  "admin.newGalleryItem": "عنصر معرض جديد",
  "admin.settingsSaved": "تم حفظ الإعدادات.",
  "admin.demoRates": "أسعار الصرف التجريبية (لكل جنيه)",
  "admin.taxPercent": "نسبة الضريبة / الرسوم (0 = غير معدّة)",
  "admin.depositPercent": "نسبة العربون (0 = غير معدّة)",
  "admin.contactDetails": "بيانات الاتصال",
  "admin.checkInTime": "وقت تسجيل الوصول",
  "admin.checkOutTime": "وقت تسجيل المغادرة",
  "admin.cancellationPolicy": "سياسة الإلغاء",
  "admin.integration.notConnected": "غير متصل",
  "admin.integration.lastSync": "آخر مزامنة: غير متاحة",
  "admin.integration.note": "لا يوجد أي مزود خارجي متصل. تصف هذه الإدخالات ما ستزامنه التكاملات المستقبلية الموثقة.",
  "admin.integration.rooms": "مخزون الغرف والأسعار والتوفر",
  "admin.integration.bookings": "الحجوزات وبيانات الضيوف",
  "admin.imageUrl": "رابط الصورة (اتركه فارغاً لصورة مؤقتة)",
  "admin.caption": "التعليق",
  "admin.visible": "مرئي",
  "admin.order": "الترتيب",
  "admin.bookingHistory": "تفاصيل السعر والحجز",
  "admin.changeStatus": "تغيير الحالة",
  "admin.filters": "عوامل التصفية",
  "admin.reference": "الرقم المرجعي",
  "admin.guest": "الضيف",
  "admin.room": "الغرفة",
  "admin.dates": "التواريخ",
  "admin.contentBlocks": "كتل المحتوى",
  "admin.faqs": "الأسئلة الشائعة",
  "admin.missing": "مفقود",
  "error.generic": "حدث خطأ ما. حاول مرة أخرى.",
  "home.heroEyebrow": "واحة سيوة · مصر",
  "home.scroll": "مرر للأسفل",
  "home.awaitingContent": "هذا القسم بانتظار محتوى موثّق من المالك. لا يُعرض هنا أي محتوى غير موثّق.",
  "about.awaitingStory": "ستظهر هنا قصة العقار الموثّقة فور تقديمها من المالك.",
  "admin.contentStatus": "حالة المحتوى",
  "admin.status.draft": "مسودة",
  "admin.status.needs_verification": "يحتاج إلى توثيق",
  "admin.status.approved": "معتمد",
  "admin.status.published": "منشور",
  "admin.needsAttention": "عنصر محتوى يحتاج إلى توثيق قبل النشر",
  "admin.publish": "نشر", "admin.unpublish": "إلغاء النشر",
};

const fr: Dict = {
  "nav.home": "Accueil", "nav.rooms": "Chambres", "nav.gallery": "Galerie", "nav.about": "À propos", "nav.contact": "Contact", "nav.bookingLookup": "Retrouver une réservation", "nav.admin": "Tableau de bord", "nav.bookNow": "Réserver",
  "common.language": "Langue", "common.currency": "Devise", "common.demoBadge": "Données démo", "common.demoRatesNote": "Les prix convertis utilisent des taux de démonstration configurables — pas des taux réels.", "common.checkIn": "Arrivée", "common.checkOut": "Départ", "common.adults": "Adultes", "common.children": "Enfants", "common.rooms": "Chambres", "common.guests": "Voyageurs", "common.search": "Rechercher", "common.perNight": "par nuit", "common.nights": "nuits", "common.total": "Total", "common.status": "Statut", "common.actions": "Actions", "common.save": "Enregistrer", "common.cancel": "Annuler", "common.delete": "Supprimer", "common.edit": "Modifier", "common.create": "Créer", "common.confirm": "Confirmer", "common.back": "Retour", "common.close": "Fermer", "common.required": "Obligatoire", "common.placeholderPhoto": "Image provisoire — en attente des photos de l'hôtel", "common.viewDetails": "Voir les détails", "common.from": "À partir de", "common.all": "Tous",
  "home.heroTitle": "Un éco-lodge au cœur de l'oasis de Siwa", "home.heroSubtitle": "Architecture de terre, palmeraies et silence du désert — un refuge paisible façonné par son environnement.", "home.introTitle": "Bienvenue à Siwa Palace", "home.roomsTitle": "Chambres & suites", "home.roomsSubtitle": "Des chambres simples et confortables, construites avec des matériaux naturels locaux.", "home.experienceTitle": "L'expérience Siwa", "home.galleryTitle": "Galerie", "home.practicalTitle": "Informations pratiques", "home.viewAllRooms": "Voir toutes les chambres", "home.viewGallery": "Voir la galerie",
  "rooms.title": "Hébergement", "rooms.subtitle": "Parcourez l'inventaire démo. Toutes les fiches sont modifiables par le propriétaire.", "rooms.filterCategory": "Catégorie", "rooms.filterGuests": "Voyageurs", "rooms.filterMaxPrice": "Prix max / nuit", "rooms.sortPriceAsc": "Prix croissant", "rooms.sortPriceDesc": "Prix décroissant", "rooms.sortCapacity": "Capacité", "rooms.available": "Disponible à vos dates", "rooms.unavailable": "Indisponible à vos dates", "rooms.empty": "Aucune chambre ne correspond à vos filtres.", "rooms.single": "Simple", "rooms.double": "Double", "rooms.triple": "Triple", "rooms.sleeps": "Capacité",
  "room.amenities": "Équipements", "room.bookThis": "Réserver cette chambre", "room.priceBreakdown": "Détail du prix", "room.baseRate": "Tarif de base", "room.selectDates": "Sélectionnez des dates pour voir la disponibilité et les prix.",
  "booking.title": "Votre réservation", "booking.stepDates": "Dates", "booking.stepRoom": "Chambre", "booking.stepGuests": "Coordonnées", "booking.stepPayment": "Paiement", "booking.stepConfirm": "Confirmation", "booking.guestName": "Nom complet", "booking.guestEmail": "E-mail", "booking.guestPhone": "Téléphone", "booking.notes": "Remarques (facultatif)", "booking.paymentMethod": "Mode de paiement", "booking.cardDemo": "Carte bancaire (simulation uniquement)", "booking.payAtProperty": "Paiement sur place (choix démo)", "booking.demoNotice": "Ce paiement est un prototype. Aucun paiement réel n'est traité et aucune donnée bancaire n'est collectée ni stockée.", "booking.complete": "Finaliser la réservation simulée", "booking.confirmed": "Réservation démo créée", "booking.confirmedNote": "Ceci est une réservation simulée, stockée localement dans votre navigateur. Elle n'est pas acceptée par l'hôtel.", "booking.reference": "Référence de réservation", "booking.invalidDates": "Veuillez choisir une date de départ postérieure à l'arrivée.", "booking.invalidGuests": "Le nombre de voyageurs dépasse la capacité de la chambre.", "booking.requiredFields": "Veuillez remplir tous les champs obligatoires.", "booking.noAvailability": "Disponibilité insuffisante pour les dates choisies.", "booking.subtotal": "Sous-total chambre", "booking.taxes": "Taxes et frais", "booking.deposit": "Acompte dû", "booking.lookupTitle": "Retrouver votre réservation", "booking.lookupNote": "Saisissez votre référence et l'e-mail utilisé lors de la réservation.", "booking.lookup": "Rechercher", "booking.notFound": "Aucune réservation trouvée avec ces informations.",
  "booking.status.pending": "En attente", "booking.status.confirmed": "Confirmée", "booking.status.cancelled": "Annulée", "booking.pay.not_paid": "Non payé", "booking.pay.simulated_paid": "Paiement simulé effectué", "booking.pay.demo_failed": "Échec du paiement en mode démo", "booking.pay.pay_at_property": "Paiement sur place choisi (démo)",
  "gallery.title": "Galerie", "gallery.empty": "Aucun média dans cette catégorie pour le moment.", "about.title": "À propos de Siwa Palace", "about.faq": "Questions fréquentes",
  "contact.title": "Contact", "contact.phone": "Téléphone", "contact.email": "E-mail", "contact.address": "Adresse", "contact.map": "Carte", "contact.unconfigured": "À configurer par le propriétaire", "contact.followUs": "Suivez-nous",
  "footer.tagline": "Éco-lodges & maisons — Oasis de Siwa, Égypte", "footer.rights": "Tous droits réservés.",
  "admin.title": "Tableau de bord propriétaire", "admin.demoNotice": "Environnement démo local — les données restent dans ce navigateur et ne sont pas partagées avec l'hôtel.", "admin.overview": "Vue d'ensemble", "admin.rooms": "Chambres", "admin.bookings": "Réservations", "admin.content": "Contenu", "admin.gallery": "Galerie", "admin.settings": "Paramètres", "admin.integrations": "Intégrations", "admin.backToSite": "Retour au site", "admin.metric.totalRooms": "Chambres configurées", "admin.metric.available": "Disponibles (7 prochaines nuits)", "admin.metric.active": "Réservations actives", "admin.metric.pending": "En attente", "admin.metric.confirmed": "Confirmées", "admin.metric.cancelled": "Annulées", "admin.metric.revenue": "Revenus démo (confirmés)", "admin.metric.occupancy": "Occupation (7 prochaines nuits)", "admin.newRoom": "Nouvelle chambre", "admin.newBooking": "Nouvelle réservation démo", "admin.roomName": "Nom de la chambre", "admin.category": "Catégorie", "admin.capacity": "Capacité", "admin.inventory": "Inventaire (unités)", "admin.baseRate": "Tarif de base (EGP / nuit)", "admin.active": "Active", "admin.deleteBlocked": "Cette chambre a un historique de réservations. Désactivez-la ou supprimez d'abord ses réservations.", "admin.deleteConfirm": "Êtes-vous sûr ? Cette action est irréversible.", "admin.resetDemo": "Réinitialiser les données démo", "admin.resetConfirm": "Cela restaure le jeu de données initial et efface toutes les modifications locales. Continuer ?", "admin.export": "Exporter les données démo (JSON)", "admin.missingTranslation": "Traduction manquante", "admin.editLanguage": "Langue d'édition", "admin.published": "Publié", "admin.unpublished": "Non publié", "admin.newFaq": "Nouvelle FAQ", "admin.newBlock": "Nouveau bloc de contenu", "admin.newGalleryItem": "Nouvel élément de galerie", "admin.settingsSaved": "Paramètres enregistrés.", "admin.demoRates": "Taux de change démo (pour 1 EGP)", "admin.taxPercent": "Taxes / frais % (0 = non configuré)", "admin.depositPercent": "Acompte % (0 = non configuré)", "admin.contactDetails": "Coordonnées", "admin.checkInTime": "Heure d'arrivée", "admin.checkOutTime": "Heure de départ", "admin.cancellationPolicy": "Politique d'annulation", "admin.integration.notConnected": "Non connecté", "admin.integration.lastSync": "Dernière synchronisation : non disponible", "admin.integration.note": "Aucun fournisseur externe n'est connecté. Ces entrées décrivent ce qu'une future intégration vérifiée synchroniserait.", "admin.integration.rooms": "Inventaire, tarifs et disponibilités", "admin.integration.bookings": "Réservations et coordonnées des clients", "admin.imageUrl": "URL de l'image (vide = image provisoire)", "admin.caption": "Légende", "admin.visible": "Visible", "admin.order": "Ordre", "admin.bookingHistory": "Détail du prix et de la réservation", "admin.changeStatus": "Changer le statut", "admin.filters": "Filtres", "admin.reference": "Référence", "admin.guest": "Client", "admin.room": "Chambre", "admin.dates": "Dates", "admin.contentBlocks": "Blocs de contenu", "admin.faqs": "FAQ", "admin.missing": "manquant", "error.generic": "Une erreur est survenue. Veuillez réessayer.",
  "home.heroEyebrow": "Oasis de Siwa · Égypte", "home.scroll": "Défiler", "home.awaitingContent": "Cette section attend un contenu vérifié par le propriétaire. Rien de non vérifié n'est affiché ici.", "about.awaitingStory": "L'histoire vérifiée de l'établissement apparaîtra ici dès qu'elle sera fournie par le propriétaire.", "admin.contentStatus": "Statut du contenu", "admin.status.draft": "Brouillon", "admin.status.needs_verification": "À vérifier", "admin.status.approved": "Approuvé", "admin.status.published": "Publié", "admin.needsAttention": "élément(s) de contenu à vérifier avant publication",
  "admin.publish": "Publier", "admin.unpublish": "Dépublier",
};

const de: Dict = {
  "nav.home": "Start", "nav.rooms": "Zimmer", "nav.gallery": "Galerie", "nav.about": "Über uns", "nav.contact": "Kontakt", "nav.bookingLookup": "Buchung finden", "nav.admin": "Eigentümer-Bereich", "nav.bookNow": "Jetzt buchen",
  "common.language": "Sprache", "common.currency": "Währung", "common.demoBadge": "Demo-Daten", "common.demoRatesNote": "Umgerechnete Preise verwenden konfigurierbare Demo-Kurse — keine Live-Kurse.", "common.checkIn": "Anreise", "common.checkOut": "Abreise", "common.adults": "Erwachsene", "common.children": "Kinder", "common.rooms": "Zimmer", "common.guests": "Gäste", "common.search": "Verfügbarkeit suchen", "common.perNight": "pro Nacht", "common.nights": "Nächte", "common.total": "Gesamt", "common.status": "Status", "common.actions": "Aktionen", "common.save": "Speichern", "common.cancel": "Abbrechen", "common.delete": "Löschen", "common.edit": "Bearbeiten", "common.create": "Erstellen", "common.confirm": "Bestätigen", "common.back": "Zurück", "common.close": "Schließen", "common.required": "Pflichtfeld", "common.placeholderPhoto": "Platzhalterbild — Hotelfotos folgen", "common.viewDetails": "Details ansehen", "common.from": "Ab", "common.all": "Alle",
  "home.heroTitle": "Ein Öko-Lodge im Herzen der Oase Siwa", "home.heroSubtitle": "Lehmarchitektur, Palmenhaine und Wüstenstille — ein ruhiger Rückzugsort, geformt von seiner Umgebung.", "home.introTitle": "Willkommen im Siwa Palace", "home.roomsTitle": "Zimmer & Suiten", "home.roomsSubtitle": "Einfache, komfortable Zimmer aus natürlichen lokalen Materialien.", "home.experienceTitle": "Das Siwa-Erlebnis", "home.galleryTitle": "Galerie", "home.practicalTitle": "Praktische Informationen", "home.viewAllRooms": "Alle Zimmer ansehen", "home.viewGallery": "Galerie ansehen",
  "rooms.title": "Unterkunft", "rooms.subtitle": "Durchsuchen Sie den Demo-Zimmerbestand. Alle Einträge sind vom Eigentümer bearbeitbar.", "rooms.filterCategory": "Kategorie", "rooms.filterGuests": "Gäste", "rooms.filterMaxPrice": "Max. Preis / Nacht", "rooms.sortPriceAsc": "Preis: aufsteigend", "rooms.sortPriceDesc": "Preis: absteigend", "rooms.sortCapacity": "Kapazität", "rooms.available": "Verfügbar für Ihre Daten", "rooms.unavailable": "Nicht verfügbar für Ihre Daten", "rooms.empty": "Keine Zimmer entsprechen Ihren Filtern.", "rooms.single": "Einzelzimmer", "rooms.double": "Doppelzimmer", "rooms.triple": "Dreibettzimmer", "rooms.sleeps": "Schläft",
  "room.amenities": "Ausstattung", "room.bookThis": "Dieses Zimmer buchen", "room.priceBreakdown": "Preisaufschlüsselung", "room.baseRate": "Basispreis", "room.selectDates": "Wählen Sie Daten, um Verfügbarkeit und Preise zu sehen.",
  "booking.title": "Ihre Buchung", "booking.stepDates": "Daten", "booking.stepRoom": "Zimmer", "booking.stepGuests": "Gästedaten", "booking.stepPayment": "Zahlung", "booking.stepConfirm": "Bestätigung", "booking.guestName": "Vollständiger Name", "booking.guestEmail": "E-Mail", "booking.guestPhone": "Telefon", "booking.notes": "Anmerkungen (optional)", "booking.paymentMethod": "Zahlungsmethode", "booking.cardDemo": "Kartenzahlung (nur Simulation)", "booking.payAtProperty": "Zahlung vor Ort (Demo-Auswahl)", "booking.demoNotice": "Dieser Checkout ist ein Prototyp. Es wird keine echte Zahlung verarbeitet und es werden keine Kartendaten erfasst oder gespeichert.", "booking.complete": "Simulierte Buchung abschließen", "booking.confirmed": "Demo-Buchung erstellt", "booking.confirmedNote": "Dies ist eine simulierte Buchung, die lokal in Ihrem Browser gespeichert wird. Sie ist keine vom Hotel bestätigte Reservierung.", "booking.reference": "Buchungsreferenz", "booking.invalidDates": "Bitte wählen Sie ein Abreisedatum nach dem Anreisedatum.", "booking.invalidGuests": "Die Gästezahl überschreitet die Zimmerkapazität.", "booking.requiredFields": "Bitte füllen Sie alle Pflichtfelder aus.", "booking.noAvailability": "Nicht genügend Verfügbarkeit für die gewählten Daten.", "booking.subtotal": "Zwischensumme Zimmer", "booking.taxes": "Steuern & Gebühren", "booking.deposit": "Fällige Anzahlung", "booking.lookupTitle": "Buchung finden", "booking.lookupNote": "Geben Sie Ihre Buchungsreferenz und die bei der Buchung verwendete E-Mail ein.", "booking.lookup": "Suchen", "booking.notFound": "Keine Buchung mit diesen Angaben gefunden.",
  "booking.status.pending": "Ausstehend", "booking.status.confirmed": "Bestätigt", "booking.status.cancelled": "Storniert", "booking.pay.not_paid": "Nicht bezahlt", "booking.pay.simulated_paid": "Simulierte Zahlung abgeschlossen", "booking.pay.demo_failed": "Zahlung im Demo-Modus fehlgeschlagen", "booking.pay.pay_at_property": "Zahlung vor Ort gewählt (Demo)",
  "gallery.title": "Galerie", "gallery.empty": "Noch keine Medien in dieser Kategorie.", "about.title": "Über Siwa Palace", "about.faq": "Häufige Fragen",
  "contact.title": "Kontakt", "contact.phone": "Telefon", "contact.email": "E-Mail", "contact.address": "Adresse", "contact.map": "Karte", "contact.unconfigured": "Wird vom Eigentümer konfiguriert", "contact.followUs": "Folgen Sie uns",
  "footer.tagline": "Öko-Lodges & Häuser — Oase Siwa, Ägypten", "footer.rights": "Alle Rechte vorbehalten.",
  "admin.title": "Eigentümer-Dashboard", "admin.demoNotice": "Lokale Demo-Umgebung — Daten bleiben nur in diesem Browser und werden nicht mit dem Hotel geteilt.", "admin.overview": "Übersicht", "admin.rooms": "Zimmer", "admin.bookings": "Buchungen", "admin.content": "Inhalte", "admin.gallery": "Galerie", "admin.settings": "Einstellungen", "admin.integrations": "Integrationen", "admin.backToSite": "Zurück zur Website", "admin.metric.totalRooms": "Konfigurierte Zimmer", "admin.metric.available": "Verfügbar (nächste 7 Nächte)", "admin.metric.active": "Aktive Reservierungen", "admin.metric.pending": "Ausstehend", "admin.metric.confirmed": "Bestätigt", "admin.metric.cancelled": "Storniert", "admin.metric.revenue": "Demo-Umsatz (bestätigt)", "admin.metric.occupancy": "Belegung (nächste 7 Nächte)", "admin.newRoom": "Neues Zimmer", "admin.newBooking": "Neue Demo-Buchung", "admin.roomName": "Zimmername", "admin.category": "Kategorie", "admin.capacity": "Kapazität", "admin.inventory": "Bestand (Einheiten)", "admin.baseRate": "Basispreis (EGP / Nacht)", "admin.active": "Aktiv", "admin.deleteBlocked": "Dieses Zimmer hat Buchungshistorie. Deaktivieren Sie es oder löschen Sie zuerst seine Buchungen.", "admin.deleteConfirm": "Sind Sie sicher? Dies kann nicht rückgängig gemacht werden.", "admin.resetDemo": "Demo-Daten zurücksetzen", "admin.resetConfirm": "Dadurch wird der ursprüngliche Datensatz wiederhergestellt und alle lokalen Änderungen verworfen. Fortfahren?", "admin.export": "Demo-Daten exportieren (JSON)", "admin.missingTranslation": "Übersetzung fehlt", "admin.editLanguage": "Bearbeitungssprache", "admin.published": "Veröffentlicht", "admin.unpublished": "Unveröffentlicht", "admin.newFaq": "Neue FAQ", "admin.newBlock": "Neuer Inhaltsblock", "admin.newGalleryItem": "Neues Galerie-Element", "admin.settingsSaved": "Einstellungen gespeichert.", "admin.demoRates": "Demo-Wechselkurse (pro 1 EGP)", "admin.taxPercent": "Steuer / Gebühr % (0 = nicht konfiguriert)", "admin.depositPercent": "Anzahlung % (0 = nicht konfiguriert)", "admin.contactDetails": "Kontaktdaten", "admin.checkInTime": "Check-in-Zeit", "admin.checkOutTime": "Check-out-Zeit", "admin.cancellationPolicy": "Stornierungsbedingungen", "admin.integration.notConnected": "Nicht verbunden", "admin.integration.lastSync": "Letzte Synchronisation: nicht verfügbar", "admin.integration.note": "Es ist kein externer Anbieter verbunden. Diese Einträge beschreiben, was eine zukünftige, verifizierte Integration synchronisieren würde.", "admin.integration.rooms": "Zimmerbestand, Preise und Verfügbarkeit", "admin.integration.bookings": "Reservierungen und Gästedaten", "admin.imageUrl": "Bild-URL (leer = Platzhalter)", "admin.caption": "Bildunterschrift", "admin.visible": "Sichtbar", "admin.order": "Reihenfolge", "admin.bookingHistory": "Preisaufschlüsselung & Details", "admin.changeStatus": "Status ändern", "admin.filters": "Filter", "admin.reference": "Referenz", "admin.guest": "Gast", "admin.room": "Zimmer", "admin.dates": "Daten", "admin.contentBlocks": "Inhaltsblöcke", "admin.faqs": "FAQs", "admin.missing": "fehlt", "error.generic": "Etwas ist schiefgelaufen. Bitte versuchen Sie es erneut.",
  "home.heroEyebrow": "Oase Siwa · Ägypten", "home.scroll": "Scrollen", "home.awaitingContent": "Dieser Bereich wartet auf vom Eigentümer geprüfte Inhalte. Ungeprüfte Inhalte werden nicht angezeigt.", "about.awaitingStory": "Die geprüfte Geschichte des Hauses erscheint hier, sobald sie der Eigentümer bereitstellt.", "admin.contentStatus": "Inhaltsstatus", "admin.status.draft": "Entwurf", "admin.status.needs_verification": "Prüfung nötig", "admin.status.approved": "Genehmigt", "admin.status.published": "Veröffentlicht", "admin.needsAttention": "Inhaltselement(e) müssen vor der Veröffentlichung geprüft werden",
  "admin.publish": "Veröffentlichen", "admin.unpublish": "Zurückziehen",
};

const it: Dict = {
  "nav.home": "Home", "nav.rooms": "Camere", "nav.gallery": "Galleria", "nav.about": "Chi siamo", "nav.contact": "Contatti", "nav.bookingLookup": "Trova prenotazione", "nav.admin": "Dashboard proprietario", "nav.bookNow": "Prenota ora",
  "common.language": "Lingua", "common.currency": "Valuta", "common.demoBadge": "Dati demo", "common.demoRatesNote": "I prezzi convertiti usano tassi dimostrativi configurabili — non quotazioni reali.", "common.checkIn": "Arrivo", "common.checkOut": "Partenza", "common.adults": "Adulti", "common.children": "Bambini", "common.rooms": "Camere", "common.guests": "Ospiti", "common.search": "Cerca disponibilità", "common.perNight": "a notte", "common.nights": "notti", "common.total": "Totale", "common.status": "Stato", "common.actions": "Azioni", "common.save": "Salva", "common.cancel": "Annulla", "common.delete": "Elimina", "common.edit": "Modifica", "common.create": "Crea", "common.confirm": "Conferma", "common.back": "Indietro", "common.close": "Chiudi", "common.required": "Obbligatorio", "common.placeholderPhoto": "Immagine segnaposto — in attesa delle foto dell'hotel", "common.viewDetails": "Vedi dettagli", "common.from": "Da", "common.all": "Tutti",
  "home.heroTitle": "Un eco-lodge nel cuore dell'oasi di Siwa", "home.heroSubtitle": "Architettura in terra cruda, palmeti e silenzio del deserto — un rifugio di calma plasmato dall'ambiente.", "home.introTitle": "Benvenuti a Siwa Palace", "home.roomsTitle": "Camere e suite", "home.roomsSubtitle": "Camere semplici e confortevoli, costruite con materiali naturali locali.", "home.experienceTitle": "L'esperienza di Siwa", "home.galleryTitle": "Galleria", "home.practicalTitle": "Informazioni pratiche", "home.viewAllRooms": "Vedi tutte le camere", "home.viewGallery": "Vedi la galleria",
  "rooms.title": "Alloggi", "rooms.subtitle": "Sfoglia l'inventario demo delle camere. Tutti i record sono modificabili dal proprietario.", "rooms.filterCategory": "Categoria", "rooms.filterGuests": "Ospiti", "rooms.filterMaxPrice": "Prezzo max / notte", "rooms.sortPriceAsc": "Prezzo: crescente", "rooms.sortPriceDesc": "Prezzo: decrescente", "rooms.sortCapacity": "Capacità", "rooms.available": "Disponibile per le tue date", "rooms.unavailable": "Non disponibile per le tue date", "rooms.empty": "Nessuna camera corrisponde ai filtri.", "rooms.single": "Singola", "rooms.double": "Doppia", "rooms.triple": "Tripla", "rooms.sleeps": "Ospita",
  "room.amenities": "Servizi", "room.bookThis": "Prenota questa camera", "room.priceBreakdown": "Dettaglio prezzo", "room.baseRate": "Tariffa base", "room.selectDates": "Seleziona le date per vedere disponibilità e prezzi.",
  "booking.title": "La tua prenotazione", "booking.stepDates": "Date", "booking.stepRoom": "Camera", "booking.stepGuests": "Dati ospite", "booking.stepPayment": "Pagamento", "booking.stepConfirm": "Conferma", "booking.guestName": "Nome completo", "booking.guestEmail": "Email", "booking.guestPhone": "Telefono", "booking.notes": "Note (facoltativo)", "booking.paymentMethod": "Metodo di pagamento", "booking.cardDemo": "Pagamento con carta (solo simulazione)", "booking.payAtProperty": "Pagamento in struttura (scelta demo)", "booking.demoNotice": "Questo checkout è un prototipo. Nessun pagamento reale viene elaborato e nessun dato della carta viene raccolto o memorizzato.", "booking.complete": "Completa la prenotazione simulata", "booking.confirmed": "Prenotazione demo creata", "booking.confirmedNote": "Questa è una prenotazione simulata salvata localmente nel tuo browser. Non è una prenotazione accettata dall'hotel.", "booking.reference": "Riferimento prenotazione", "booking.invalidDates": "Scegli una data di partenza successiva all'arrivo.", "booking.invalidGuests": "Il numero di ospiti supera la capacità della camera.", "booking.requiredFields": "Compila tutti i campi obbligatori.", "booking.noAvailability": "Disponibilità insufficiente per le date selezionate.", "booking.subtotal": "Subtotale camera", "booking.taxes": "Tasse e commissioni", "booking.deposit": "Caparra dovuta", "booking.lookupTitle": "Trova la tua prenotazione", "booking.lookupNote": "Inserisci il riferimento e l'email usata al momento della prenotazione.", "booking.lookup": "Cerca", "booking.notFound": "Nessuna prenotazione trovata con questi dati.",
  "booking.status.pending": "In attesa", "booking.status.confirmed": "Confermata", "booking.status.cancelled": "Annullata", "booking.pay.not_paid": "Non pagato", "booking.pay.simulated_paid": "Pagamento simulato completato", "booking.pay.demo_failed": "Pagamento fallito in modalità demo", "booking.pay.pay_at_property": "Pagamento in struttura selezionato (demo)",
  "gallery.title": "Galleria", "gallery.empty": "Nessun contenuto in questa categoria.", "about.title": "Su Siwa Palace", "about.faq": "Domande frequenti",
  "contact.title": "Contatti", "contact.phone": "Telefono", "contact.email": "Email", "contact.address": "Indirizzo", "contact.map": "Mappa", "contact.unconfigured": "Da configurare dal proprietario", "contact.followUs": "Seguici",
  "footer.tagline": "Eco-lodge e case — Oasi di Siwa, Egitto", "footer.rights": "Tutti i diritti riservati.",
  "admin.title": "Dashboard proprietario", "admin.demoNotice": "Ambiente demo locale — i dati restano solo in questo browser e non sono condivisi con l'hotel.", "admin.overview": "Panoramica", "admin.rooms": "Camere", "admin.bookings": "Prenotazioni", "admin.content": "Contenuti", "admin.gallery": "Galleria", "admin.settings": "Impostazioni", "admin.integrations": "Integrazioni", "admin.backToSite": "Torna al sito", "admin.metric.totalRooms": "Camere configurate", "admin.metric.available": "Disponibili (prossime 7 notti)", "admin.metric.active": "Prenotazioni attive", "admin.metric.pending": "In attesa", "admin.metric.confirmed": "Confermate", "admin.metric.cancelled": "Annullate", "admin.metric.revenue": "Ricavi demo (confermati)", "admin.metric.occupancy": "Occupazione (prossime 7 notti)", "admin.newRoom": "Nuova camera", "admin.newBooking": "Nuova prenotazione demo", "admin.roomName": "Nome camera", "admin.category": "Categoria", "admin.capacity": "Capacità", "admin.inventory": "Inventario (unità)", "admin.baseRate": "Tariffa base (EGP / notte)", "admin.active": "Attiva", "admin.deleteBlocked": "Questa camera ha uno storico prenotazioni. Disattivala o elimina prima le sue prenotazioni.", "admin.deleteConfirm": "Sei sicuro? L'azione è irreversibile.", "admin.resetDemo": "Reimposta dati demo", "admin.resetConfirm": "Questo ripristina il dataset iniziale e scarta tutte le modifiche locali. Continuare?", "admin.export": "Esporta dati demo (JSON)", "admin.missingTranslation": "Traduzione mancante", "admin.editLanguage": "Lingua di modifica", "admin.published": "Pubblicato", "admin.unpublished": "Non pubblicato", "admin.newFaq": "Nuova FAQ", "admin.newBlock": "Nuovo blocco di contenuto", "admin.newGalleryItem": "Nuovo elemento galleria", "admin.settingsSaved": "Impostazioni salvate.", "admin.demoRates": "Tassi di cambio demo (per 1 EGP)", "admin.taxPercent": "Tasse / commissioni % (0 = non configurato)", "admin.depositPercent": "Caparra % (0 = non configurato)", "admin.contactDetails": "Dati di contatto", "admin.checkInTime": "Orario check-in", "admin.checkOutTime": "Orario check-out", "admin.cancellationPolicy": "Politica di cancellazione", "admin.integration.notConnected": "Non connesso", "admin.integration.lastSync": "Ultima sincronizzazione: non disponibile", "admin.integration.note": "Nessun provider esterno è connesso. Queste voci descrivono ciò che una futura integrazione verificata sincronizzerebbe.", "admin.integration.rooms": "Inventario camere, tariffe e disponibilità", "admin.integration.bookings": "Prenotazioni e dati degli ospiti", "admin.imageUrl": "URL immagine (vuoto = segnaposto)", "admin.caption": "Didascalia", "admin.visible": "Visibile", "admin.order": "Ordine", "admin.bookingHistory": "Dettaglio prezzo e prenotazione", "admin.changeStatus": "Cambia stato", "admin.filters": "Filtri", "admin.reference": "Riferimento", "admin.guest": "Ospite", "admin.room": "Camera", "admin.dates": "Date", "admin.contentBlocks": "Blocchi di contenuto", "admin.faqs": "FAQ", "admin.missing": "mancante", "error.generic": "Qualcosa è andato storto. Riprova.",
  "home.heroEyebrow": "Oasi di Siwa · Egitto", "home.scroll": "Scorri", "home.awaitingContent": "Questa sezione è in attesa di contenuti verificati dal proprietario. Nulla di non verificato viene mostrato qui.", "about.awaitingStory": "La storia verificata della struttura apparirà qui non appena fornita dal proprietario.", "admin.contentStatus": "Stato del contenuto", "admin.status.draft": "Bozza", "admin.status.needs_verification": "Da verificare", "admin.status.approved": "Approvato", "admin.status.published": "Pubblicato", "admin.needsAttention": "contenuti da verificare prima della pubblicazione",
  "admin.publish": "Pubblica", "admin.unpublish": "Ritira",
};

const es: Dict = {
  "nav.home": "Inicio", "nav.rooms": "Habitaciones", "nav.gallery": "Galería", "nav.about": "Nosotros", "nav.contact": "Contacto", "nav.bookingLookup": "Buscar reserva", "nav.admin": "Panel del propietario", "nav.bookNow": "Reservar",
  "common.language": "Idioma", "common.currency": "Moneda", "common.demoBadge": "Datos de demostración", "common.demoRatesNote": "Los precios convertidos usan tasas de demostración configurables — no son cotizaciones reales.", "common.checkIn": "Llegada", "common.checkOut": "Salida", "common.adults": "Adultos", "common.children": "Niños", "common.rooms": "Habitaciones", "common.guests": "Huéspedes", "common.search": "Buscar disponibilidad", "common.perNight": "por noche", "common.nights": "noches", "common.total": "Total", "common.status": "Estado", "common.actions": "Acciones", "common.save": "Guardar", "common.cancel": "Cancelar", "common.delete": "Eliminar", "common.edit": "Editar", "common.create": "Crear", "common.confirm": "Confirmar", "common.back": "Volver", "common.close": "Cerrar", "common.required": "Obligatorio", "common.placeholderPhoto": "Imagen provisional — a la espera de fotos del hotel", "common.viewDetails": "Ver detalles", "common.from": "Desde", "common.all": "Todos",
  "home.heroTitle": "Un eco-lodge en el corazón del oasis de Siwa", "home.heroSubtitle": "Arquitectura de tierra, palmerales y silencio del desierto — un refugio de calma moldeado por su entorno.", "home.introTitle": "Bienvenido a Siwa Palace", "home.roomsTitle": "Habitaciones y suites", "home.roomsSubtitle": "Habitaciones sencillas y cómodas construidas con materiales naturales locales.", "home.experienceTitle": "La experiencia Siwa", "home.galleryTitle": "Galería", "home.practicalTitle": "Información práctica", "home.viewAllRooms": "Ver todas las habitaciones", "home.viewGallery": "Ver la galería",
  "rooms.title": "Alojamiento", "rooms.subtitle": "Explora el inventario demo de habitaciones. Todos los registros son editables por el propietario.", "rooms.filterCategory": "Categoría", "rooms.filterGuests": "Huéspedes", "rooms.filterMaxPrice": "Precio máx. / noche", "rooms.sortPriceAsc": "Precio: de menor a mayor", "rooms.sortPriceDesc": "Precio: de mayor a menor", "rooms.sortCapacity": "Capacidad", "rooms.available": "Disponible para tus fechas", "rooms.unavailable": "No disponible para tus fechas", "rooms.empty": "Ninguna habitación coincide con los filtros.", "rooms.single": "Individual", "rooms.double": "Doble", "rooms.triple": "Triple", "rooms.sleeps": "Capacidad",
  "room.amenities": "Servicios", "room.bookThis": "Reservar esta habitación", "room.priceBreakdown": "Desglose del precio", "room.baseRate": "Tarifa base", "room.selectDates": "Selecciona fechas para ver disponibilidad y precios.",
  "booking.title": "Tu reserva", "booking.stepDates": "Fechas", "booking.stepRoom": "Habitación", "booking.stepGuests": "Datos del huésped", "booking.stepPayment": "Pago", "booking.stepConfirm": "Confirmación", "booking.guestName": "Nombre completo", "booking.guestEmail": "Correo electrónico", "booking.guestPhone": "Teléfono", "booking.notes": "Notas (opcional)", "booking.paymentMethod": "Método de pago", "booking.cardDemo": "Pago con tarjeta (solo simulación)", "booking.payAtProperty": "Pagar en el alojamiento (selección demo)", "booking.demoNotice": "Este pago es un prototipo. No se procesa ningún pago real ni se recopilan ni almacenan datos de tarjetas.", "booking.complete": "Completar reserva simulada", "booking.confirmed": "Reserva demo creada", "booking.confirmedNote": "Esta es una reserva simulada guardada localmente en tu navegador. No es una reserva aceptada por el hotel.", "booking.reference": "Referencia de reserva", "booking.invalidDates": "Elige una fecha de salida posterior a la de llegada.", "booking.invalidGuests": "El número de huéspedes supera la capacidad de la habitación.", "booking.requiredFields": "Completa todos los campos obligatorios.", "booking.noAvailability": "No hay disponibilidad suficiente para las fechas seleccionadas.", "booking.subtotal": "Subtotal de la habitación", "booking.taxes": "Impuestos y tasas", "booking.deposit": "Depósito a pagar", "booking.lookupTitle": "Buscar tu reserva", "booking.lookupNote": "Introduce tu referencia y el correo usado al reservar.", "booking.lookup": "Buscar", "booking.notFound": "No se encontró ninguna reserva con esos datos.",
  "booking.status.pending": "Pendiente", "booking.status.confirmed": "Confirmada", "booking.status.cancelled": "Cancelada", "booking.pay.not_paid": "No pagado", "booking.pay.simulated_paid": "Pago simulado completado", "booking.pay.demo_failed": "Pago fallido en modo demo", "booking.pay.pay_at_property": "Pago en el alojamiento seleccionado (demo)",
  "gallery.title": "Galería", "gallery.empty": "Aún no hay contenido en esta categoría.", "about.title": "Sobre Siwa Palace", "about.faq": "Preguntas frecuentes",
  "contact.title": "Contacto", "contact.phone": "Teléfono", "contact.email": "Correo electrónico", "contact.address": "Dirección", "contact.map": "Mapa", "contact.unconfigured": "Por configurar por el propietario", "contact.followUs": "Síguenos",
  "footer.tagline": "Eco-lodges y casas — Oasis de Siwa, Egipto", "footer.rights": "Todos los derechos reservados.",
  "admin.title": "Panel del propietario", "admin.demoNotice": "Entorno demo local — los datos solo viven en este navegador y no se comparten con el hotel.", "admin.overview": "Resumen", "admin.rooms": "Habitaciones", "admin.bookings": "Reservas", "admin.content": "Contenido", "admin.gallery": "Galería", "admin.settings": "Ajustes", "admin.integrations": "Integraciones", "admin.backToSite": "Volver al sitio", "admin.metric.totalRooms": "Habitaciones configuradas", "admin.metric.available": "Disponibles (próximas 7 noches)", "admin.metric.active": "Reservas activas", "admin.metric.pending": "Pendientes", "admin.metric.confirmed": "Confirmadas", "admin.metric.cancelled": "Canceladas", "admin.metric.revenue": "Ingresos demo (confirmados)", "admin.metric.occupancy": "Ocupación (próximas 7 noches)", "admin.newRoom": "Nueva habitación", "admin.newBooking": "Nueva reserva demo", "admin.roomName": "Nombre de la habitación", "admin.category": "Categoría", "admin.capacity": "Capacidad", "admin.inventory": "Inventario (unidades)", "admin.baseRate": "Tarifa base (EGP / noche)", "admin.active": "Activa", "admin.deleteBlocked": "Esta habitación tiene historial de reservas. Desactívala o elimina primero sus reservas.", "admin.deleteConfirm": "¿Estás seguro? Esta acción no se puede deshacer.", "admin.resetDemo": "Restablecer datos demo", "admin.resetConfirm": "Esto restaura el conjunto de datos inicial y descarta todas las ediciones locales. ¿Continuar?", "admin.export": "Exportar datos demo (JSON)", "admin.missingTranslation": "Traducción faltante", "admin.editLanguage": "Idioma de edición", "admin.published": "Publicado", "admin.unpublished": "No publicado", "admin.newFaq": "Nueva FAQ", "admin.newBlock": "Nuevo bloque de contenido", "admin.newGalleryItem": "Nuevo elemento de galería", "admin.settingsSaved": "Ajustes guardados.", "admin.demoRates": "Tasas de cambio demo (por 1 EGP)", "admin.taxPercent": "Impuestos / tasas % (0 = no configurado)", "admin.depositPercent": "Depósito % (0 = no configurado)", "admin.contactDetails": "Datos de contacto", "admin.checkInTime": "Hora de check-in", "admin.checkOutTime": "Hora de check-out", "admin.cancellationPolicy": "Política de cancelación", "admin.integration.notConnected": "No conectado", "admin.integration.lastSync": "Última sincronización: no disponible", "admin.integration.note": "No hay ningún proveedor externo conectado. Estas entradas describen lo que una futura integración verificada sincronizaría.", "admin.integration.rooms": "Inventario de habitaciones, tarifas y disponibilidad", "admin.integration.bookings": "Reservas y datos de huéspedes", "admin.imageUrl": "URL de imagen (vacío = provisional)", "admin.caption": "Pie de foto", "admin.visible": "Visible", "admin.order": "Orden", "admin.bookingHistory": "Desglose de precio y detalles", "admin.changeStatus": "Cambiar estado", "admin.filters": "Filtros", "admin.reference": "Referencia", "admin.guest": "Huésped", "admin.room": "Habitación", "admin.dates": "Fechas", "admin.contentBlocks": "Bloques de contenido", "admin.faqs": "FAQs", "admin.missing": "faltante", "error.generic": "Algo salió mal. Inténtalo de nuevo.",
  "home.heroEyebrow": "Oasis de Siwa · Egipto", "home.scroll": "Desplazar", "home.awaitingContent": "Esta sección espera contenido verificado por el propietario. No se muestra nada sin verificar.", "about.awaitingStory": "La historia verificada del alojamiento aparecerá aquí cuando la facilite el propietario.", "admin.contentStatus": "Estado del contenido", "admin.status.draft": "Borrador", "admin.status.needs_verification": "Requiere verificación", "admin.status.approved": "Aprobado", "admin.status.published": "Publicado", "admin.needsAttention": "elemento(s) de contenido requieren verificación antes de publicarse",
  "admin.publish": "Publicar", "admin.unpublish": "Retirar",
};

const ru: Dict = {
  "nav.home": "Главная", "nav.rooms": "Номера", "nav.gallery": "Галерея", "nav.about": "О нас", "nav.contact": "Контакты", "nav.bookingLookup": "Найти бронирование", "nav.admin": "Панель владельца", "nav.bookNow": "Забронировать",
  "common.language": "Язык", "common.currency": "Валюта", "common.demoBadge": "Демо-данные", "common.demoRatesNote": "Конвертированные цены используют настраиваемые демонстрационные курсы — не реальные котировки.", "common.checkIn": "Заезд", "common.checkOut": "Выезд", "common.adults": "Взрослые", "common.children": "Дети", "common.rooms": "Номера", "common.guests": "Гости", "common.search": "Найти доступность", "common.perNight": "за ночь", "common.nights": "ночей", "common.total": "Итого", "common.status": "Статус", "common.actions": "Действия", "common.save": "Сохранить", "common.cancel": "Отмена", "common.delete": "Удалить", "common.edit": "Изменить", "common.create": "Создать", "common.confirm": "Подтвердить", "common.back": "Назад", "common.close": "Закрыть", "common.required": "Обязательно", "common.placeholderPhoto": "Временное изображение — ожидаются фотографии отеля", "common.viewDetails": "Подробнее", "common.from": "От", "common.all": "Все",
  "home.heroTitle": "Эко-лодж в сердце оазиса Сива", "home.heroSubtitle": "Глиняная архитектура, пальмовые рощи и тишина пустыни — спокойное убежище, созданное самой природой.", "home.introTitle": "Добро пожаловать в Siwa Palace", "home.roomsTitle": "Номера и люксы", "home.roomsSubtitle": "Простые, удобные номера из натуральных местных материалов.", "home.experienceTitle": "Опыт Сивы", "home.galleryTitle": "Галерея", "home.practicalTitle": "Практическая информация", "home.viewAllRooms": "Все номера", "home.viewGallery": "Смотреть галерею",
  "rooms.title": "Размещение", "rooms.subtitle": "Просмотрите демонстрационный список номеров. Все записи редактируются владельцем.", "rooms.filterCategory": "Категория", "rooms.filterGuests": "Гости", "rooms.filterMaxPrice": "Макс. цена / ночь", "rooms.sortPriceAsc": "Цена: по возрастанию", "rooms.sortPriceDesc": "Цена: по убыванию", "rooms.sortCapacity": "Вместимость", "rooms.available": "Доступно на ваши даты", "rooms.unavailable": "Недоступно на ваши даты", "rooms.empty": "Нет номеров, соответствующих фильтрам.", "rooms.single": "Одноместный", "rooms.double": "Двухместный", "rooms.triple": "Трёхместный", "rooms.sleeps": "Вмещает",
  "room.amenities": "Удобства", "room.bookThis": "Забронировать этот номер", "room.priceBreakdown": "Детализация цены", "room.baseRate": "Базовый тариф", "room.selectDates": "Выберите даты, чтобы увидеть доступность и цены.",
  "booking.title": "Ваше бронирование", "booking.stepDates": "Даты", "booking.stepRoom": "Номер", "booking.stepGuests": "Данные гостя", "booking.stepPayment": "Оплата", "booking.stepConfirm": "Подтверждение", "booking.guestName": "Полное имя", "booking.guestEmail": "Эл. почта", "booking.guestPhone": "Телефон", "booking.notes": "Примечания (необязательно)", "booking.paymentMethod": "Способ оплаты", "booking.cardDemo": "Оплата картой (только симуляция)", "booking.payAtProperty": "Оплата на месте (демо-выбор)", "booking.demoNotice": "Это прототип оплаты. Реальный платёж не обрабатывается, данные карты не собираются и не хранятся.", "booking.complete": "Завершить симулированное бронирование", "booking.confirmed": "Демо-бронирование создано", "booking.confirmedNote": "Это симулированное бронирование, хранящееся локально в вашем браузере. Оно не является бронированием, принятым отелем.", "booking.reference": "Номер бронирования", "booking.invalidDates": "Выберите дату выезда позже даты заезда.", "booking.invalidGuests": "Количество гостей превышает вместимость номера.", "booking.requiredFields": "Заполните все обязательные поля.", "booking.noAvailability": "Недостаточно доступных мест на выбранные даты.", "booking.subtotal": "Промежуточный итог", "booking.taxes": "Налоги и сборы", "booking.deposit": "Депозит к оплате", "booking.lookupTitle": "Найти бронирование", "booking.lookupNote": "Введите номер бронирования и эл. почту, указанную при бронировании.", "booking.lookup": "Найти", "booking.notFound": "Бронирование с такими данными не найдено.",
  "booking.status.pending": "Ожидает", "booking.status.confirmed": "Подтверждено", "booking.status.cancelled": "Отменено", "booking.pay.not_paid": "Не оплачено", "booking.pay.simulated_paid": "Симулированная оплата завершена", "booking.pay.demo_failed": "Оплата не удалась в демо-режиме", "booking.pay.pay_at_property": "Выбрана оплата на месте (демо)",
  "gallery.title": "Галерея", "gallery.empty": "В этой категории пока нет материалов.", "about.title": "О Siwa Palace", "about.faq": "Частые вопросы",
  "contact.title": "Контакты", "contact.phone": "Телефон", "contact.email": "Эл. почта", "contact.address": "Адрес", "contact.map": "Карта", "contact.unconfigured": "Будет настроено владельцем", "contact.followUs": "Мы в соцсетях",
  "footer.tagline": "Эко-лоджи и дома — оазис Сива, Египет", "footer.rights": "Все права защищены.",
  "admin.title": "Панель владельца", "admin.demoNotice": "Локальная демо-среда — данные хранятся только в этом браузере и не передаются отелю.", "admin.overview": "Обзор", "admin.rooms": "Номера", "admin.bookings": "Бронирования", "admin.content": "Контент", "admin.gallery": "Галерея", "admin.settings": "Настройки", "admin.integrations": "Интеграции", "admin.backToSite": "Вернуться на сайт", "admin.metric.totalRooms": "Настроено номеров", "admin.metric.available": "Доступно (ближайшие 7 ночей)", "admin.metric.active": "Активные бронирования", "admin.metric.pending": "Ожидают", "admin.metric.confirmed": "Подтверждено", "admin.metric.cancelled": "Отменено", "admin.metric.revenue": "Демо-выручка (подтверждённые)", "admin.metric.occupancy": "Загрузка (ближайшие 7 ночей)", "admin.newRoom": "Новый номер", "admin.newBooking": "Новое демо-бронирование", "admin.roomName": "Название номера", "admin.category": "Категория", "admin.capacity": "Вместимость", "admin.inventory": "Инвентарь (единиц)", "admin.baseRate": "Базовый тариф (EGP / ночь)", "admin.active": "Активен", "admin.deleteBlocked": "У этого номера есть история бронирований. Деактивируйте его или сначала удалите его бронирования.", "admin.deleteConfirm": "Вы уверены? Это действие нельзя отменить.", "admin.resetDemo": "Сбросить демо-данные", "admin.resetConfirm": "Это восстановит исходный набор данных и отменит все локальные изменения. Продолжить?", "admin.export": "Экспорт демо-данных (JSON)", "admin.missingTranslation": "Перевод отсутствует", "admin.editLanguage": "Язык редактирования", "admin.published": "Опубликовано", "admin.unpublished": "Не опубликовано", "admin.newFaq": "Новый вопрос", "admin.newBlock": "Новый блок контента", "admin.newGalleryItem": "Новый элемент галереи", "admin.settingsSaved": "Настройки сохранены.", "admin.demoRates": "Демо-курсы валют (за 1 EGP)", "admin.taxPercent": "Налог / сбор % (0 = не настроено)", "admin.depositPercent": "Депозит % (0 = не настроено)", "admin.contactDetails": "Контактные данные", "admin.checkInTime": "Время заезда", "admin.checkOutTime": "Время выезда", "admin.cancellationPolicy": "Политика отмены", "admin.integration.notConnected": "Не подключено", "admin.integration.lastSync": "Последняя синхронизация: недоступна", "admin.integration.note": "Ни один внешний провайдер не подключён. Эти записи описывают, что синхронизировала бы будущая проверенная интеграция.", "admin.integration.rooms": "Инвентарь номеров, тарифы и доступность", "admin.integration.bookings": "Бронирования и данные гостей", "admin.imageUrl": "URL изображения (пусто = заглушка)", "admin.caption": "Подпись", "admin.visible": "Видимый", "admin.order": "Порядок", "admin.bookingHistory": "Детализация цены и бронирования", "admin.changeStatus": "Изменить статус", "admin.filters": "Фильтры", "admin.reference": "Номер", "admin.guest": "Гость", "admin.room": "Номер", "admin.dates": "Даты", "admin.contentBlocks": "Блоки контента", "admin.faqs": "Вопросы", "admin.missing": "отсутствует", "error.generic": "Что-то пошло не так. Попробуйте ещё раз.",
  "home.heroEyebrow": "Оазис Сива · Египет", "home.scroll": "Прокрутить", "home.awaitingContent": "Этот раздел ожидает подтверждённого владельцем контента. Непроверенные сведения здесь не показываются.", "about.awaitingStory": "Подтверждённая история объекта появится здесь после предоставления владельцем.", "admin.contentStatus": "Статус контента", "admin.status.draft": "Черновик", "admin.status.needs_verification": "Требует проверки", "admin.status.approved": "Одобрено", "admin.status.published": "Опубликовано", "admin.needsAttention": "элемент(ов) контента требуют проверки перед публикацией",
  "admin.publish": "Опубликовать", "admin.unpublish": "Снять с публикации",
};

const DICTS: Record<Lang, Dict> = { en, ar, fr, de, it, es, ru };

/** Every selectable interface language, hand-written ones first. */
export const ALL_LANGUAGES: { code: SiteLang; label: string; flag: string; dir: "ltr" | "rtl"; machine: boolean }[] = [
  { code: "ar", label: "العربية", flag: "sa", dir: "rtl", machine: false },
  { code: "en", label: "English (US)", flag: "us", dir: "ltr", machine: false },
  { code: "fr", label: "Français", flag: "fr", dir: "ltr", machine: false },
  { code: "de", label: "Deutsch", flag: "de", dir: "ltr", machine: false },
  { code: "it", label: "Italiano", flag: "it", dir: "ltr", machine: false },
  { code: "es", label: "Español", flag: "es", dir: "ltr", machine: false },
  { code: "ru", label: "Русский", flag: "ru", dir: "ltr", machine: false },
  ...EXTRA_LANGUAGES.map((l) => ({ code: l.code as SiteLang, label: l.label, flag: l.flag, dir: ("rtl" in l && l.rtl ? "rtl" : "ltr") as "ltr" | "rtl", machine: true })),
];

interface I18nCtx {
  lang: SiteLang;
  setLang: (l: SiteLang) => void;
  currency: Currency;
  setCurrency: (c: Currency) => void;
  t: (key: string) => string;
  dir: "ltr" | "rtl";
}

const Ctx = createContext<I18nCtx | null>(null);
const LANG_KEY = "siwapalace.lang";
const CUR_KEY = "siwapalace.currency";

function readStored<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    if (v && (valid as readonly string[]).includes(v)) return v as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<SiteLang>("en");
  const [currency, setCurrencyState] = useState<Currency>("EGP");

  useEffect(() => {
    const stored = readStored<SiteLang>(LANG_KEY, ALL_LANGUAGES.map((l) => l.code), "en");
    if (isExtraLang(stored)) void loadExtraLang(stored).then(() => setLangState(stored));
    else setLangState(stored);
    setCurrencyState(readStored(CUR_KEY, ["EGP", "USD", "EUR", "GBP"] as const, "EGP"));
  }, []);

  const dir = ALL_LANGUAGES.find((l) => l.code === lang)?.dir ?? "ltr";

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = (l: SiteLang) => {
    try { localStorage.setItem(LANG_KEY, l); } catch { /* ignore */ }
    if (isExtraLang(l)) void loadExtraLang(l).then(() => setLangState(l));
    else setLangState(l);
  };
  const setCurrency = (c: Currency) => {
    setCurrencyState(c);
    try { localStorage.setItem(CUR_KEY, c); } catch { /* ignore */ }
  };

  const t = (key: string): string => localize(lang, (b) => DICTS[b][key] ?? DICTS[b]["admin.missingTranslation"] ?? "");

  return (
    <Ctx.Provider value={{ lang, setLang, currency, setCurrency, t, dir }}>
      {children}
    </Ctx.Provider>
  );
}

const FALLBACK_CTX: I18nCtx = {
  lang: "en",
  setLang: () => {},
  currency: "EGP",
  setCurrency: () => {},
  t: (key) => DICTS.en[key] ?? key,
  dir: "ltr",
};

export function useI18n(): I18nCtx {
  // Fall back to a safe English context instead of crashing the whole tree
  // if a component ever renders outside the provider (e.g. during HMR).
  return useContext(Ctx) ?? FALLBACK_CTX;
}

/** Never substitute another language for missing editorial translations. */
export function pick(rec: Partial<Record<Lang, string>>, lang: SiteLang): string {
  return isExtraLang(lang) ? "" : rec[lang]?.trim() || "";
}

/** List languages missing a non-empty value for a localized record. */
export function missingLangs(rec: Partial<Record<Lang, string>>): Lang[] {
  return LANGUAGES.map((l) => l.code).filter((c) => !rec[c]?.trim());
}
