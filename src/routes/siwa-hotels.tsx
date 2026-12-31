import {
  brandImageMetadata,
  breadcrumbJsonLd,
  canonicalMetadata,
  headLang,
  jsonLdScript,
  pageSocialMetadata,
  siteOrigin,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageIntro, PageShell } from "@/components/SiteChrome";
import { HotelFactsSection } from "@/components/HotelFactsSection";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/lang-search";
import { factsText, HOTEL_FACTS, ROOM_TYPE_FACTS } from "@/lib/seo-facts";

const PATH = "/siwa-hotels";

export const Route = createFileRoute("/siwa-hotels")({
  head: (ctx) => {
    const lang = headLang(ctx?.match ?? {});
    const ar = lang === "ar";
    const title = ar
      ? "فنادق سيوة | فندق في سيوة للحجز المباشر"
      : "Siwa Hotels | Hotel in Siwa for Direct Booking";
    const description = ar
      ? "دليل اختيار فندق في سيوة من سيوه بالاس: 15 غرفة في واحة سيوة، أسعار شاملة الضريبة من 39.90 دولارا، عربون 25% وحجز مباشر رسمي."
      : "How to choose among Siwa hotels, from Siwa Palace: 15 rooms in Siwa Oasis, tax-inclusive prices from USD 39.90, 25% deposit and official direct booking.";
    return {
      meta: [
        ...brandImageMetadata(lang),
        ...canonicalMetadata(PATH, lang).meta,
        { title },
        { name: "description", content: description },
        ...pageSocialMetadata(title, description, "article"),
      ],
      links: canonicalMetadata(PATH, lang).links,
      scripts: [
        breadcrumbJsonLd(PATH, ar ? "فنادق سيوة" : "Siwa hotels"),
        jsonLdScript({
          "@context": "https://schema.org",
          "@type": "WebPage",
          "@id": `${siteOrigin()}${PATH}#webpage`,
          url: `${siteOrigin()}${PATH}`,
          name: title,
          description,
          inLanguage: ar ? "ar-EG" : "en",
          isPartOf: { "@id": `${siteOrigin()}/#website` },
          about: { "@id": `${siteOrigin()}/#lodging` },
          primaryImageOfPage: `${siteOrigin()}/og-share-v3.jpg`,
        }),
      ],
    };
  },
  component: SiwaHotelsPage,
});

function SiwaHotelsPage() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const facts = factsText(lang);
  const sections = ar
    ? [
        {
          title: "إزاي تختار فندق في سيوة؟",
          body: "ابدأ بالموقع وعدد الغرف والسعر النهائي شامل الضريبة وطريقة تأكيد الحجز. سيوه بالاس فندق بيئي صغير في شارع الشحايم بواحة سيوة، وفيه 15 غرفة بس: 5 فردية و5 مزدوجة و5 ثلاثية. الحجم الصغير معناه إن التوفر بيتغير بسرعة، فالأفضل تشوف الغرف والتواريخ من صفحة الحجز الرسمية قبل ما تعتمد على أي سعر من موقع وسيط.",
        },
        {
          title: "فنادق سيوة والأسعار شاملة الضريبة",
          body: "الأسعار المعلنة هنا بالدولار الأمريكي للغرفة في الليلة، مش للفرد. الغرفة الفردية 39.90 دولارا، والمزدوجة 51.30 دولارا، والثلاثية 62.70 دولارا، وكلها شاملة ضريبة 14%. تقدر تدفع عربون 25% والمتبقي في الفندق، أو تدفع المبلغ كاملا، والحجز يتأكد بعد سداد العربون المطلوب كاملا.",
        },
        {
          title: "أسماء الفندق وصيغ البحث",
          body: "الاسم المعروض بالعربية هو سيوه بالاس، ويظهر أيضا سيوة بالاس وسيوهبالاس وسيوةبالاس وفندق سيوه بالاس. بالإنجليزية الاسم Siwa Palace، ويظهر SiwaPalace من غير مسافة، وSiwa Palace Lodge وSiwa Palace Eco-Lodge. كل الصيغ دي لنفس الفندق ونفس الموقع الرسمي siwapalace.com.",
        },
        {
          title: "ليه الحجز المباشر أوضح؟",
          body: "الموقع الرسمي يعرض أنواع الغرف والأسعار شاملة الضريبة وخيار العربون من مصدر الفندق نفسه، وطلبك يوصل مباشرة لإدارة سيوه بالاس. التقييم على Google هو 4.9 من 5 بناء على 238 مراجعة، آخر فحص في 31 ديسمبر 2026. تسجيل الوصول من 14:00 والمغادرة حتى 12:00 ظهرا، والتليفون وواتساب +20 10 15899245.",
        },
      ]
    : [
        {
          title: "How to choose a hotel in Siwa",
          body: "Start with the location, the number of rooms, the final tax-inclusive price and how a reservation is confirmed. Siwa Palace is a small eco lodge on El-Shahayem Street in Siwa Oasis with only 15 rooms: 5 Single, 5 Double and 5 Triple. With so few rooms, availability changes quickly, so check rooms and dates on the official booking page rather than relying on an intermediary price.",
        },
        {
          title: "Siwa hotels and tax-inclusive prices",
          body: "Prices here are in US dollars per room per night, not per person. A Single room is USD 39.90, a Double is USD 51.30 and a Triple is USD 62.70, each including 14% tax. You can pay a 25% deposit with the balance at the hotel, or pay in full. A booking is confirmed once the required deposit is paid in full.",
        },
        {
          title: "Hotel names and search spellings",
          body: "The English name is Siwa Palace. It also appears as SiwaPalace with no space, Siwa Palace Lodge and Siwa Palace Eco-Lodge. In Arabic the display name is سيوه بالاس, also written سيوة بالاس, سيوهبالاس, سيوةبالاس and فندق سيوه بالاس. Every spelling refers to the same hotel and the same official website, siwapalace.com.",
        },
        {
          title: "Why direct booking is clearer",
          body: "The official website shows room types, tax-inclusive prices and the deposit option from the hotel itself, and your request goes directly to Siwa Palace. The Google rating is 4.9 out of 5 from 238 reviews, last checked 31 December 2026. Check-in is from 14:00, check-out is until 12:00 noon, and phone and WhatsApp are +20 10 15899245.",
        },
      ];

  return (
    <PageShell>
      <PageIntro
        eyebrow={ar ? "سيوه بالاس · واحة سيوة" : "Siwa Palace · Siwa Oasis"}
        title={
          ar ? "فنادق سيوة: اختر فندقك في الواحة" : "Siwa hotels: choose your hotel in the oasis"
        }
        lead={
          ar
            ? "دليل عملي من فندق سيوه بالاس لاختيار إقامة في سيوة، بالأسعار شاملة الضريبة وطريقة الحجز المباشر الرسمية."
            : "A practical guide from Siwa Palace to choosing a stay in Siwa, with tax-inclusive prices and the official direct booking route."
        }
      />
      <section className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
        <p className="max-w-3xl text-lg leading-relaxed text-foreground/85">{facts.intro}</p>
        <div className="mt-12 grid gap-10 md:grid-cols-2">
          {sections.map((section, index) => (
            <article key={section.title} className="border-t border-border pt-6">
              <p className="text-sm font-semibold text-copper">{index + 1}</p>
              <h2 className="mt-2 font-display text-3xl">{section.title}</h2>
              <p className="mt-4 leading-relaxed text-foreground/80">{section.body}</p>
            </article>
          ))}
        </div>

        <h2 className="mt-16 font-display text-3xl md:text-4xl">
          {ar ? "غرف فندق سيوة وأسعارها" : "Siwa hotel rooms and prices"}
        </h2>
        <ul className="mt-6 grid gap-4 md:grid-cols-3">
          {ROOM_TYPE_FACTS.map((room) => (
            <li key={room.slug} className="border-t border-border pt-4">
              <Link
                to="/rooms/$roomId"
                params={{ roomId: `preference-${room.slug}` }}
                search={langSearch(lang)}
                className="font-display text-2xl hover:text-copper"
              >
                {ar ? room.nameAr : room.nameEn}
              </Link>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {facts.roomLine(room)}
              </p>
            </li>
          ))}
        </ul>

        <nav
          aria-label={ar ? "روابط فنادق سيوة" : "Siwa hotels links"}
          className="mt-12 flex flex-wrap gap-x-6 gap-y-3 font-medium"
        >
          <Link to="/book" search={langSearch(lang)} className="hover:text-copper">
            {ar ? "احجز فندقك في سيوة مباشرة" : "Book your Siwa hotel direct"}
          </Link>
          <Link to="/rooms" search={langSearch(lang)} className="hover:text-copper">
            {ar ? "كل غرف فندق سيوه بالاس" : "All Siwa Palace rooms"}
          </Link>
          <Link to="/destination" search={langSearch(lang)} className="hover:text-copper">
            {ar ? "دليل واحة سيوة ومعالمها" : "Siwa Oasis destination guide"}
          </Link>
          <Link to="/faq" search={langSearch(lang)} className="hover:text-copper">
            {ar ? "أسئلة الحجز والعربون" : "Booking and deposit questions"}
          </Link>
          <Link to="/contact" search={langSearch(lang)} className="hover:text-copper">
            {ar
              ? `تواصل مع الفندق ${HOTEL_FACTS.telephone}`
              : `Contact the hotel ${HOTEL_FACTS.telephone}`}
          </Link>
        </nav>
      </section>
      <HotelFactsSection />
    </PageShell>
  );
}
