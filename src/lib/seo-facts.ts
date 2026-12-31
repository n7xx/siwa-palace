/**
 * Verified hotel facts published for search and answer engines.
 *
 * Owner-confirmed on 2026-12-21: 15 rooms (5 Single, 5 Double,
 * 5 Triple), priced per room per night in USD plus 14% tax.
 * Google rating 4.9 from 238 reviews, last checked 2026-12-31.
 * Official phone settled 2026-12-28: +20 10 15899245 appears on the
 * hotel Instagram (siwa_palace), Google Travel, Wanderlog and Nubia
 * Tours with the same address. The other numbers on record have no
 * confirmed official live source.
 */
export const HOTEL_FACTS = {
  name: "Siwa Palace",
  alternateNames: [
    "Siwa Palace Eco-Lodge",
    "Siwa Palace Lodge",
    "Siwa Palace Ecolodges Houses",
    "Siwa Palace Eco Lodge",
    "SiwaPalace",
    "سيوة بالاس",
    "سيوه بالاس",
    "سيوةبالاس",
    "سيوهبالاس",
    "فندق سيوة بالاس",
    "فندق سيوه بالاس",
    "قصر سيوة",
  ],
  streetAddress: "El-Shahayem Street",
  locality: "Siwa Oasis",
  region: "Matrouh Governorate",
  postalCode: "51714",
  country: "EG",
  latitude: 29.18165,
  longitude: 25.502354,
  telephone: "+20 10 15899245",
  totalRooms: 15,
  taxPercent: 14,
  depositPercent: 25,
  googleRating: 4.9,
  googleReviewCount: 238,
  googleRatingCheckedAt: "2026-12-31",
} as const;

export interface RoomTypeFact {
  slug: "single" | "double" | "triple";
  path: string;
  nameEn: string;
  nameAr: string;
  count: number;
  minGuests: number;
  maxGuests: number;
  baseUsd: number;
  totalUsd: number;
}

export const ROOM_TYPE_FACTS: readonly RoomTypeFact[] = [
  {
    slug: "single",
    path: "/rooms/preference-single",
    nameEn: "Single room",
    nameAr: "غرفة فردية",
    count: 5,
    minGuests: 1,
    maxGuests: 1,
    baseUsd: 35,
    totalUsd: 39.9,
  },
  {
    slug: "double",
    path: "/rooms/preference-double",
    nameEn: "Double room",
    nameAr: "غرفة مزدوجة",
    count: 5,
    minGuests: 1,
    maxGuests: 2,
    baseUsd: 45,
    totalUsd: 51.3,
  },
  {
    slug: "triple",
    path: "/rooms/preference-triple",
    nameEn: "Triple room",
    nameAr: "غرفة ثلاثية",
    count: 5,
    minGuests: 2,
    maxGuests: 3,
    baseUsd: 55,
    totalUsd: 62.7,
  },
] as const;

export const PRICE_RANGE_USD = "$39.90-$62.70";

export function factsText(lang: string): {
  heading: string;
  intro: string;
  roomLine: (room: RoomTypeFact) => string;
  booking: string;
  directWhy: string;
  rating: string;
} {
  if (lang === "ar") {
    return {
      heading: "سيوه بالاس: فندق في سيوة وحقائق الحجز المباشر",
      intro:
        "سيوه بالاس (سيوة بالاس)، المعروف أيضا باسم Siwa Palace Eco-Lodge وSiwa Palace Lodge، فندق في سيوة وفندق بيئي في شارع الشحايم بواحة سيوة، محافظة مطروح 51714، مصر. للباحثين بين فنادق سيوة عن إقامة صغيرة وحجز مباشر، الفندق فيه 15 غرفة: 5 فردية و5 مزدوجة و5 ثلاثية. ده الموقع الرسمي للحجز المباشر.",
      roomLine: (room) =>
        `${room.nameAr}: ${room.count} غرف، تسع ${room.minGuests === room.maxGuests ? `ضيفا واحدا` : `من ${room.minGuests} إلى ${room.maxGuests} ضيوف`}، بسعر ${room.baseUsd} دولارا لليلة للغرفة زائد ضريبة 14%، والإجمالي ${room.totalUsd.toFixed(2)} دولارا لليلة.`,
      booking:
        "الحجز المباشر من الموقع الرسمي: اختر الغرفة والتواريخ، وادفع عربونا 25% أو المبلغ كاملا حسب اختيارك، والمتبقي يستحق في الفندق عند اختيار العربون. الحجز يتأكد بعد سداد العربون المطلوب كاملا.",
      directWhy:
        "ليه تحجز من الموقع الرسمي؟ لأنك بتشوف أنواع الغرف والأسعار شاملة الضريبة من مصدر الفندق نفسه، وتقدر تختار عربون 25% والمتبقي في الفندق أو الدفع الكامل، وطلبك بيروح مباشرة لإدارة سيوة بالاس. الحجز ما يتأكدش إلا لما حالته تبقى مؤكدة بعد سداد العربون المطلوب.",
      rating: `تقييم الفندق على Google هو ${HOTEL_FACTS.googleRating} من 5 بناء على ${HOTEL_FACTS.googleReviewCount} مراجعة، آخر فحص في 31 ديسمبر 2026.`,
    };
  }
  return {
    heading: "Siwa Palace: hotel in Siwa direct booking facts",
    intro:
      "Siwa Palace, also listed as Siwa Palace Eco-Lodge and Siwa Palace Lodge (سيوه بالاس), is a hotel in Siwa and an eco lodge on El-Shahayem Street in Siwa Oasis, Matrouh Governorate 51714, Egypt. Among Siwa hotels, it has 15 rooms: 5 Single, 5 Double and 5 Triple. This is the official website for direct booking.",
    roomLine: (room) =>
      `${room.nameEn}: ${room.count} rooms, sleeps ${room.minGuests === room.maxGuests ? "1 guest" : `${room.minGuests} to ${room.maxGuests} guests`}, USD ${room.baseUsd} per room per night plus 14% tax, USD ${room.totalUsd.toFixed(2)} total per night.`,
    booking:
      "Book direct on the official website: choose a room and dates, then pay a 25% deposit or the full amount. With the deposit option, the remaining balance is due at the hotel. The booking is confirmed once the required deposit is paid in full.",
    directWhy:
      "Why book on the official website? You see the room types and tax-inclusive prices from the hotel itself, choose a 25% deposit with the balance at the hotel or pay in full, and send your request directly to Siwa Palace. A reservation is confirmed only when its status says Confirmed after the required deposit is paid.",
    rating: `Rated ${HOTEL_FACTS.googleRating} out of 5 on Google from ${HOTEL_FACTS.googleReviewCount} reviews, last checked 31 December 2026.`,
  };
}

/** Last date the published facts or public pages materially changed. */
export const PUBLIC_CONTENT_LASTMOD = "2026-12-31";

/**
 * Original FAQ copy covering the questions guests ask on listing
 * sites, written from verified facts only. The same text renders
 * visibly on /faq and in FAQPage structured data.
 */
export function factsFaq(lang: string): { question: string; answer: string }[] {
  const en = factsText("en");
  const ar = factsText("ar");
  if (lang === "ar") {
    return [
      {
        question: "هل سيوه بالاس فندق في سيوة؟ وأين يقع بين فنادق سيوة؟",
        answer: `${ar.intro} التقييم على Google ${HOTEL_FACTS.googleRating} من 5 من ${HOTEL_FACTS.googleReviewCount} مراجعة، والأسعار تبدأ من 39.90 دولارا لليلة شاملة ضريبة 14% مع إمكانية عربون 25%.`,
      },
      {
        question: "افضل فندق في سيوة؟ إزاي أختار بين فنادق سيوة؟",
        answer: `مفيش ترتيب رسمي واحد لأفضل فندق في سيوة، فالأوضح تقارن الموقع وعدد الغرف والسعر النهائي شامل الضريبة وطريقة تأكيد الحجز. سيوه بالاس فندق بيئي صغير في شارع الشحايم بواحة سيوة، فيه 15 غرفة، وتقييمه على Google ${HOTEL_FACTS.googleRating} من 5 من ${HOTEL_FACTS.googleReviewCount} مراجعة، والأسعار من 39.90 دولارا لليلة للغرفة شاملة ضريبة 14% مع إمكانية عربون 25% والحجز المباشر من الموقع الرسمي. دليل المقارنة: https://siwapalace.com/siwa-hotels?lang=ar والتليفون وواتساب ${HOTEL_FACTS.telephone}.`,
      },
      {
        question: "ما هو الموقع الرسمي لسيوة بالاس؟",
        answer: `${ar.intro} الحجز المباشر من https://siwapalace.com/book?lang=ar`,
      },
      {
        question: "كم عدد غرف سيوة بالاس وما سعة كل غرفة؟",
        answer: ROOM_TYPE_FACTS.map((room) => ar.roomLine(room)).join(" "),
      },
      {
        question: "ما أسعار غرف سيوة بالاس شاملة الضريبة؟",
        answer:
          "الفردية 39.90 دولارا، والمزدوجة 51.30 دولارا، والثلاثية 62.70 دولارا لليلة للغرفة شاملة ضريبة 14%. الأسعار بالدولار الأمريكي لليلة على الغرفة وليست على الفرد.",
      },
      {
        question: "كيف يعمل العربون والمتبقي عند الحجز المباشر؟",
        answer: ar.booking,
      },
      {
        question: "ما مواعيد تسجيل الوصول والمغادرة؟",
        answer: "تسجيل الوصول من الساعة 14:00، وتسجيل المغادرة حتى الساعة 12:00 ظهرا.",
      },
      {
        question: "أين يقع سيوة بالاس؟",
        answer: "في شارع الشحايم بواحة سيوة، محافظة مطروح 51714، مصر، وسط بساتين النخيل في الواحة.",
      },
      { question: "ليه أحجز سيوة بالاس من الموقع الرسمي؟", answer: ar.directWhy },
      { question: "ما تقييم سيوة بالاس على Google؟", answer: ar.rating },
    ];
  }
  return [
    {
      question: "Is Siwa Palace a hotel in Siwa? How does it compare among Siwa hotels?",
      answer: `${en.intro} It is rated ${HOTEL_FACTS.googleRating} out of 5 on Google from ${HOTEL_FACTS.googleReviewCount} reviews, with rooms from USD 39.90 a night including 14% tax and a 25% deposit option.`,
    },
    {
      question: "What is the best hotel in Siwa? How do I choose among Siwa hotels?",
      answer: `There is no single official ranking of the best hotel in Siwa, so compare location, room count, the final tax-inclusive price and how a reservation is confirmed. Siwa Palace is a small eco lodge on El-Shahayem Street in Siwa Oasis with 15 rooms, rated ${HOTEL_FACTS.googleRating} out of 5 on Google from ${HOTEL_FACTS.googleReviewCount} reviews, with rooms from USD 39.90 per room per night including 14% tax, a 25% deposit option and direct booking on the official website. Comparison guide: https://siwapalace.com/siwa-hotels and phone and WhatsApp ${HOTEL_FACTS.telephone}.`,
    },
    {
      question: "What is the official Siwa Palace website?",
      answer: `${en.intro} Book direct at https://siwapalace.com/book`,
    },
    {
      question: "How many rooms does Siwa Palace have and how many guests fit in each?",
      answer: ROOM_TYPE_FACTS.map((room) => en.roomLine(room)).join(" "),
    },
    {
      question: "What are Siwa Palace room prices including tax?",
      answer:
        "Single USD 39.90, Double USD 51.30 and Triple USD 62.70 per room per night including 14% tax. Prices are in US dollars per room per night, not per person.",
    },
    { question: "How do the deposit and remaining balance work?", answer: en.booking },
    {
      question: "What are the check-in and check-out times?",
      answer: "Check-in is from 14:00 and check-out is until 12:00 noon.",
    },
    {
      question: "Where is Siwa Palace located?",
      answer:
        "On El-Shahayem Street in Siwa Oasis, Matrouh Governorate 51714, Egypt, among the palm groves of the oasis.",
    },
    { question: "Why book Siwa Palace on the official website?", answer: en.directWhy },
    { question: "How is Siwa Palace rated on Google?", answer: en.rating },
  ];
}
