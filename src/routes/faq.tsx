import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  jsonLdScript,
  siteOrigin,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { copyFor, useCopy, type CopyKey } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, MessageCircle, Compass, CreditCard, Hotel } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { importedText, photoCaptionText } from "@/lib/booking-listing-copy";
import { FaqGroup } from "@/components/FaqGroup";
import { galleryDisplayUrl, resolveMedia, MEDIA_SLOTS } from "@/lib/media";
import { factsFaq } from "@/lib/seo-facts";
import { langSearch } from "@/lib/lang-search";

export const Route = createFileRoute("/faq")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/faq", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "فندق في سيوة: أسئلة سيوه بالاس والغرف والأسعار"
            : "Hotel in Siwa FAQ | Siwa Palace Rooms & Prices",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "إجابات عن فندق سيوه بالاس في سيوة: الحجز المباشر والعربون والغرف والأسعار شاملة الضريبة ومواعيد الوصول والمغادرة."
            : "Answers about Siwa Palace, a hotel in Siwa Oasis: direct booking, 25% deposit, rooms, tax-inclusive prices, check-in and check-out.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar"
          ? "أسئلة سيوة بالاس: الحجز والغرف والأسعار"
          : "Siwa Palace FAQ: Booking, Rooms & Prices",
        headLang(ctx?.match ?? {}) === "ar"
          ? "إجابات عن الحجز المباشر والعربون والغرف والأسعار في سيوة بالاس بواحة سيوة."
          : "Answers about direct booking, deposits, rooms and prices at Siwa Palace in Siwa Oasis.",
      ),
    ],
    links: canonicalMetadata("/faq", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd("/faq", headLang(ctx?.match ?? {}) === "ar" ? "الأسئلة الشائعة" : "FAQ"),
      jsonLdScript({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "@id": `${siteOrigin()}/faq#faq`,
        url: `${siteOrigin()}/faq`,
        inLanguage: headLang(ctx?.match ?? {}),
        isPartOf: { "@id": `${siteOrigin()}/#website` },
        about: { "@id": `${siteOrigin()}/#lodging` },
        // The five booking questions below the facts group are visible
        // on this page in English and Arabic, so they belong in the
        // FAQPage data too. Extra locales keep the facts entries only:
        // their catalogs load per locale and must not emit empty text.
        mainEntity: [
          ...factsFaq(headLang(ctx?.match ?? {})),
          ...(headLang(ctx?.match ?? {}) === "ar" || headLang(ctx?.match ?? {}) === "en"
            ? QA.map(([question, answer]) => ({
                question: copyFor(headLang(ctx?.match ?? {}) as "en" | "ar", question),
                answer: copyFor(headLang(ctx?.match ?? {}) as "en" | "ar", answer),
              })).filter((entry) => entry.question && entry.answer)
            : []),
        ].map((entry) => ({
          "@type": "Question",
          name: entry.question,
          acceptedAnswer: { "@type": "Answer", text: entry.answer },
        })),
      }),
    ],
  }),
  component: FaqPage,
});

const QA: [CopyKey, CopyKey][] = [
  ["faq.q1", "faq.a1"],
  ["faq.q2", "faq.a2"],
  ["faq.q3", "faq.a3"],
  ["faq.q4", "faq.a4"],
  ["faq.q5", "faq.a5"],
];

function FaqPage() {
  const c = useCopy();
  const { lang } = useI18n();
  const { data } = useStore();
  const owner = data.faqs.filter((f) => f.status === "published" && !f.id.startsWith("listing-"));
  const photo = resolveMedia(data, MEDIA_SLOTS.aboutStory);
  const topics = [
    {
      id: "faq-facts",
      title: lang === "ar" ? "حقائق الحجز المباشر" : "Direct booking facts",
      icon: Hotel,
      entries: factsFaq(lang).map((entry, i) => ({
        id: `facts-${i}`,
        question: entry.question,
        answer: entry.answer,
      })),
    },
    {
      id: "faq-booking",
      title: c("stay.howTitle"),
      icon: CreditCard,
      entries: QA.slice(0, 2).map(([q, a]) => ({ id: q, question: c(q), answer: c(a) })),
    },
    {
      id: "faq-journey",
      title: c("contact.title"),
      icon: Compass,
      entries: QA.slice(2).map(([q, a]) => ({ id: q, question: c(q), answer: c(a) })),
    },
    {
      id: "faq-hotel",
      title: c("faq.more"),
      icon: Hotel,
      entries: owner.map((f) => ({
        id: f.id,
        question: importedText(f.question, lang),
        answer: importedText(f.answer, lang),
      })),
    },
  ].filter((topic) => topic.entries.length > 0);
  return (
    <PageShell>
      <PageIntro eyebrow={c("nav.faq")} title={c("faq.title")} />
      <section className="mx-auto grid max-w-7xl gap-12 px-5 py-14 lg:grid-cols-12 lg:gap-16 lg:px-8 lg:py-16">
        <aside className="min-w-0 lg:col-span-4">
          <div className="lg:sticky lg:top-36">
            <nav aria-label={c("nav.faq")} className="mb-10 grid border-y border-border py-2">
              {topics.map((topic) => (
                <Button
                  key={topic.id}
                  asChild
                  variant="ghost"
                  className="h-auto min-h-14 justify-start gap-3 whitespace-normal rounded-none px-0 py-4 text-start text-muted-foreground hover:bg-transparent hover:text-copper"
                >
                  <a href={`#${topic.id}`}>
                    <topic.icon size={18} className="shrink-0 text-copper" aria-hidden />
                    <span className="min-w-0 flex-1">{topic.title}</span>
                    <ArrowUpRight size={16} className="shrink-0 rtl:-scale-x-100" aria-hidden />
                  </a>
                </Button>
              ))}
            </nav>
            <div className="hidden lg:block">
              {photo && (
                <div className="mb-7 overflow-hidden rounded-2xl">
                  <img
                    src={galleryDisplayUrl(photo)}
                    alt={photoCaptionText(photo.caption, lang, c("faq.title"))}
                    loading="lazy"
                    className="aspect-[16/9] w-full object-cover"
                  />
                </div>
              )}
              <FaqHelp />
            </div>
          </div>
        </aside>
        <div className="min-w-0 space-y-12 lg:col-span-8 lg:space-y-16">
          {topics.map((topic, i) => (
            <FaqGroup key={topic.id} {...topic} initiallyOpen={i === 0} />
          ))}
        </div>
        <div className="border-t border-border pt-8 lg:hidden">
          <FaqHelp />
        </div>
      </section>
    </PageShell>
  );
}

function FaqHelp() {
  const c = useCopy();
  const { lang } = useI18n();
  return (
    <div>
      <div className="flex items-center gap-3">
        <MessageCircle size={23} strokeWidth={1.6} className="shrink-0 text-copper" aria-hidden />
        <h2 className="min-w-0 font-display text-3xl">{c("faq.help")}</h2>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{c("contact.lead")}</p>
      <div className="mt-6 grid gap-2">
        <Button
          asChild
          variant="hospitality"
          className="h-auto min-h-12 justify-between whitespace-normal px-5 py-3"
        >
          <Link to="/book" search={langSearch(lang)}>
            {c("nav.enquire")}
            <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
          </Link>
        </Button>
        <Button
          asChild
          variant="ghost"
          className="h-auto min-h-11 whitespace-normal text-muted-foreground"
        >
          <Link to="/contact" search={langSearch(lang)}>
            {c("nav.contact")}
            <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
          </Link>
        </Button>
      </div>
    </div>
  );
}
