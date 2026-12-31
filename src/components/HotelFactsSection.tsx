import { Link } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { factsText, ROOM_TYPE_FACTS } from "@/lib/seo-facts";
import { langSearch } from "@/lib/lang-search";

/**
 * Verified facts rendered as plain visible text in the first HTML, in
 * the active language, so search and answer engines read the same
 * prices and room counts a guest sees. Copy lives in seo-facts.ts.
 */
export function HotelFactsSection() {
  const { lang } = useI18n();
  const text = factsText(lang);
  return (
    <section aria-labelledby="hotel-facts-title" className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
      <h2 id="hotel-facts-title" className="font-display text-3xl font-medium md:text-4xl">
        {text.heading}
      </h2>
      <p className="mt-4 max-w-3xl leading-relaxed text-foreground/80">{text.intro}</p>
      <ul className="mt-6 grid gap-4 md:grid-cols-3">
        {ROOM_TYPE_FACTS.map((room) => (
          <li key={room.slug} className="border-t border-border pt-4">
            <Link
              to="/rooms/$roomId"
              params={{ roomId: `preference-${room.slug}` }}
              search={langSearch(lang)}
              className="font-display text-2xl hover:text-copper"
            >
              {lang === "ar" ? room.nameAr : room.nameEn}
            </Link>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {text.roomLine(room)}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-6 max-w-3xl leading-relaxed text-foreground/80">{text.booking}</p>
      <p className="mt-3 max-w-3xl leading-relaxed text-foreground/80">{text.directWhy}</p>
      <p className="mt-3 max-w-3xl leading-relaxed text-foreground/80">{text.rating}</p>
      <nav
        aria-label={lang === "ar" ? "روابط الحجز المباشر" : "Direct booking links"}
        className="mt-6 flex flex-wrap gap-x-6 gap-y-3 font-medium"
      >
        <Link to="/book" search={langSearch(lang)} className="hover:text-copper">
          {lang === "ar" ? "احجز مباشرة من الموقع الرسمي" : "Book direct on the official website"}
        </Link>
        <Link to="/rooms" search={langSearch(lang)} className="hover:text-copper">
          {lang === "ar" ? "فندق في سيوة: الغرف والأسعار" : "Hotel in Siwa: rooms and prices"}
        </Link>
        <Link to="/faq" search={langSearch(lang)} className="hover:text-copper">
          {lang === "ar" ? "أسئلة الحجز والعربون" : "Booking and deposit questions"}
        </Link>
        <Link to="/siwa-hotels" search={langSearch(lang)} className="hover:text-copper">
          {lang === "ar"
            ? "فنادق سيوة: دليل اختيار فندق في سيوة"
            : "Siwa hotels: guide to choosing a hotel in Siwa"}
        </Link>
        <Link to="/destination" search={langSearch(lang)} className="hover:text-copper">
          {lang === "ar" ? "دليل واحة سيوة" : "Siwa Oasis guide"}
        </Link>
      </nav>
    </section>
  );
}
