import {
  brandImageMetadata,
  breadcrumbJsonLd,
  canonicalMetadata,
  jsonLdScript,
  siteOrigin,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { copyFor, useCopy, type CopyKey } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, MessageCircle, Compass, CreditCard, Hotel } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { importedText } from "@/lib/booking-listing-copy";
import { PropertyFactsBar, PropertyPolicies } from "@/components/BookingProperty";
import { FaqGroup } from "@/components/FaqGroup";
import { resolveMedia, MEDIA_SLOTS } from "@/lib/media";

export const Route = createFileRoute("/faq")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/faq").meta,
      { title: "FAQ — Siwa Palace, Siwa Oasis" },
      {
        name: "description",
        content:
          "Answers about requesting a stay at Siwa Palace, payment, reaching Siwa Oasis and the best time to visit.",
      },
      { property: "og:title", content: "Frequently asked questions — Siwa Palace" },
      { property: "og:description", content: "Planning a stay at Siwa Palace in Siwa Oasis." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: canonicalMetadata("/faq").links,
    scripts: [
      breadcrumbJsonLd("/faq", "FAQ"),
      jsonLdScript({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "@id": `${siteOrigin()}/faq#faq`,
        url: `${siteOrigin()}/faq`,
        inLanguage: "en",
        isPartOf: { "@id": `${siteOrigin()}/#website` },
        about: { "@id": `${siteOrigin()}/#lodging` },
        mainEntity: (
          [
            ["faq.q1", "faq.a1"],
            ["faq.q2", "faq.a2"],
            ["faq.q3", "prac.arriveBody"],
            ["faq.q4", "prac.seasonBody"],
            ["faq.q5", "faq.a5"],
          ] as [CopyKey, CopyKey][]
        ).map(([question, answer]) => ({
          "@type": "Question",
          name: copyFor("en", question),
          acceptedAnswer: { "@type": "Answer", text: copyFor("en", answer) },
        })),
      }),
    ],
  }),
  component: FaqPage,
});

const QA: [CopyKey, CopyKey][] = [
  ["faq.q1", "faq.a1"],
  ["faq.q2", "faq.a2"],
  ["faq.q3", "prac.arriveBody"],
  ["faq.q4", "prac.seasonBody"],
  ["faq.q5", "faq.a5"],
];

function FaqPage() {
  const c = useCopy();
  const { lang } = useI18n();
  const { data } = useStore();
  const owner = data.faqs.filter((f) => f.status === "published");
  const photo = resolveMedia(data, MEDIA_SLOTS.aboutStory);
  const topics = [
    {
      id: "faq-booking",
      title: c("stay.howTitle"),
      icon: CreditCard,
      entries: QA.slice(0, 2).map(([q, a]) => ({ id: q, question: c(q), answer: c(a) })),
    },
    {
      id: "faq-journey",
      title: c("home.practicalTitle"),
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
      <PropertyFactsBar />
      <section className="mx-auto grid max-w-7xl gap-12 px-5 py-14 lg:grid-cols-12 lg:gap-16 lg:px-8 lg:py-20">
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
                <div className="mb-7 overflow-hidden rounded-lg">
                  <img
                    src={photo.url}
                    alt={importedText(photo.caption, lang)}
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
      <PropertyPolicies />
    </PageShell>
  );
}

function FaqHelp() {
  const c = useCopy();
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
          <Link to="/book">
            {c("nav.enquire")}
            <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
          </Link>
        </Button>
        <Button
          asChild
          variant="ghost"
          className="h-auto min-h-11 whitespace-normal text-muted-foreground"
        >
          <Link to="/contact">
            {c("nav.contact")}
            <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
          </Link>
        </Button>
      </div>
    </div>
  );
}
