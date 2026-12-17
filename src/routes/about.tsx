import { brandImageMetadata, breadcrumbJsonLd, canonicalMetadata } from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro, BrandLogo } from "@/components/SiteChrome";
import { DestFigure } from "@/components/Editorial";
import { useCopy } from "@/lib/site-copy";
import { DEST } from "@/lib/editorial-media";
import { useStore } from "@/lib/store-context";
import { useI18n, pick } from "@/lib/i18n";
import { resolveMedia, MEDIA_SLOTS } from "@/lib/media";
import { ArrowUpRight, Leaf, Waves, Mountain } from "lucide-react";
import { Button } from "@/components/ui/button";

import { useInterfaceCopy } from "@/lib/interface-copy";
import {
  PropertyFacilities,
  PropertyPolicies,
  PropertyFactsBar,
} from "@/components/BookingProperty";
import { importedText, useListingCopy } from "@/lib/booking-listing-copy";
export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/about").meta,
      { title: "About — Siwa Palace Ecolodges Houses" },
      {
        name: "description",
        content:
          "Siwa Palace Ecolodges Houses is a lodge in Siwa Oasis, in Egypt's Western Desert, shaped by the oasis and its earthen building tradition.",
      },
      { property: "og:title", content: "About Siwa Palace" },
      { property: "og:description", content: "A lodge in Siwa Oasis, Egypt." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: canonicalMetadata("/about").links,
    scripts: [breadcrumbJsonLd("/about", "About")],
  }),
  component: AboutPage,
});

function AboutPage() {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data } = useStore();
  const blocks = data.content.filter((b) => b.key.startsWith("about.") && b.status === "published");
  const story = resolveMedia(data, MEDIA_SLOTS.aboutStory);

  return (
    <PageShell overlay>
      <PageIntro
        eyebrow={l("name")}
        title={c("about.title")}
        lead={l("distance")}
        image={{
          src: story?.url ?? DEST.shali.src,
          srcSet: story ? undefined : DEST.shali.srcSet,
          alt: story ? importedText(story.caption, lang) : c("img.shali"),
        }}
      />
      <PropertyFactsBar />
      <p className="bg-secondary px-5 py-3 text-center text-xs text-muted-foreground">
        {story ? l("photos") : c("gal.illustrative")}
      </p>
      <section className="about-story mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 md:grid-cols-12 lg:px-8 lg:py-28">
        <div className="md:col-span-5">
          {story ? (
            <img
              src={story.url}
              alt={story.alt}
              className="aspect-[4/5] w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="grid aspect-[4/5] place-items-center bg-background p-10">
              <BrandLogo className="aspect-square w-4/5" />
            </div>
          )}
        </div>
        <div className="md:col-span-6 md:col-start-7">
          <Leaf size={30} strokeWidth={1.2} className="mb-6 text-primary" aria-hidden />
          <h2 className="font-display text-4xl md:text-5xl">{c("about.placeTitle")}</h2>
          <p className="mt-6 text-lg leading-relaxed text-foreground/80">{c("about.placeBody")}</p>
          {blocks.map((b) => (
            <div key={b.id} className="mt-10 border-t border-border pt-6">
              <h3 className="font-display text-2xl">{importedText(b.title, lang)}</h3>
              <p className="mt-3 whitespace-pre-line text-foreground/80">
                {importedText(b.body, lang)}
              </p>
            </div>
          ))}
        </div>
      </section>
      <PropertyFacilities />
      <PropertyPolicies />
      <section className="border-y border-border">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-3 lg:px-8">
          {(["1", "2", "3"] as const).map((n, i) => (
            <article key={n}>
              {i === 0 ? (
                <Leaf className="text-copper" aria-hidden />
              ) : i === 1 ? (
                <Waves className="text-copper" aria-hidden />
              ) : (
                <Mountain className="text-copper" aria-hidden />
              )}
              <h2 className="mt-4 font-display text-2xl">{c(`home.pillar${n}`)}</h2>
              <p className="mt-3 leading-relaxed text-muted-foreground">
                {c(`home.pillar${n}Body`)}
              </p>
            </article>
          ))}
        </div>
      </section>
      <section className="land-story bg-secondary">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 md:grid-cols-12 lg:px-8">
          <DestFigure img={DEST.kershef} ratio="aspect-[3/4]" className="md:col-span-4" />
          <div className="md:col-span-7 md:col-start-6 flex flex-col justify-center">
            <p className="section-eyebrow">{c("home.storyEyebrow")}</p>
            <h2 className="mt-4 font-display text-4xl md:text-5xl">{c("home.storyTitle")}</h2>
            <p className="mt-6 text-lg leading-relaxed text-foreground/80">{c("home.storyBody")}</p>
            <div className="mt-10 flex flex-wrap gap-4">
              <Link
                to="/destination"
                className="border-b border-copper pb-1 text-sm uppercase tracking-[0.16em]"
              >
                {c("home.destCta")} →
              </Link>
              <Button asChild variant="hospitality">
                <Link to="/book">
                  {c("nav.enquire")} <ArrowUpRight className="rtl:-scale-x-100" aria-hidden />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-5 py-14 lg:px-8">
          <div>
            <h2 className="font-display text-4xl">{c("home.closingTitle")}</h2>
            <p className="mt-3 max-w-xl">{c("home.closingBody")}</p>
          </div>
          <Button asChild variant="hospitality" className="h-12">
            <Link to="/contact">
              {c("nav.contact")}
              <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </div>
      </section>
    </PageShell>
  );
}
