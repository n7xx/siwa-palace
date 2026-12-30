import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro, BrandLogo } from "@/components/SiteChrome";
import { KershefFigure } from "@/components/Editorial";
import { GoogleReviews } from "@/components/GoogleReviews";
import { useCopy } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { useI18n, pick } from "@/lib/i18n";
import {
  galleryDisplayUrl,
  gallerySrcSet,
  resolveMedia,
  resolveMediaItems,
  MEDIA_SLOTS,
} from "@/lib/media";
import { ArrowUpRight, MapPin } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ownerAddressOrNull } from "@/lib/photo-credit";
import type { GalleryItem } from "@/lib/types";
import { Button } from "@/components/ui/button";

import { useInterfaceCopy } from "@/lib/interface-copy";
import { importedText, photoCaptionText, useListingCopy } from "@/lib/booking-listing-copy";
export const Route = createFileRoute("/about")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/about", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "عن سيوه بالاس | فندق بيئي في واحة سيوة، مصر"
            : "About Siwa Palace Lodge | Eco-Lodge in Siwa Oasis, Egypt",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "عن سيوه بالاس، فندق بيئي في واحة سيوة بمصر: 15 غرفة (5 فردي و5 زوجي و5 ثلاثي) وحجز مباشر من 39.90 دولار لليلة شامل ضريبة 14%."
            : "About Siwa Palace Lodge, an eco-lodge in Siwa Oasis, Egypt: 15 rooms (5 Single, 5 Double, 5 Triple) and direct booking from USD 39.90/night incl. 14% tax.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar" ? "عن سيوة بالاس" : "About Siwa Palace",
        headLang(ctx?.match ?? {}) === "ar"
          ? "فندق بيئي في واحة سيوة، مصر."
          : "A lodge in Siwa Oasis, Egypt.",
      ),
    ],
    links: canonicalMetadata("/about", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd("/about", headLang(ctx?.match ?? {}) === "ar" ? "عن الفندق" : "About"),
    ],
  }),
  component: AboutPage,
});

function AboutPage() {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data } = useStore();
  const blocks = data.content.filter(
    (b) =>
      b.key.startsWith("about.") &&
      !b.key.startsWith("about.listing") &&
      !b.id.startsWith("listing-") &&
      b.status === "published",
  );
  const story = resolveMedia(data, MEDIA_SLOTS.aboutStory);
  const aboutPhotos = resolveMediaItems(data, MEDIA_SLOTS.aboutStory).slice(0, 5);
  // Clicking an about photograph enlarges that same photograph in a
  // lightbox here; it never navigates away to the gallery page.
  const [lightboxPhoto, setLightboxPhoto] = useState<GalleryItem | null>(null);
  const photoAlt = (photo: GalleryItem) =>
    photoCaptionText(
      photo.caption,
      lang,
      lang === "en" && photo.alt && !/\b(photo\s+\d+|hero)\s*$/i.test(photo.alt)
        ? photo.alt
        : c("about.title"),
    );
  const contact = data.settings.contact;
  const mapUrl =
    contact.mapUrl.startsWith("https://") &&
    !contact.mapUrl.includes("29.181864308132,25.502430156557")
      ? contact.mapUrl
      : "https://www.google.com/maps/search/?api=1&query=Siwa+Palace+Eco-Lodge+Siwa+Oasis&query_place_id=ChIJT5-LFFOvehQRFcbLvtw2lMY";

  return (
    <PageShell overlay>
      <PageIntro
        eyebrow={l("name")}
        title={c("about.title")}
        lead={c("about.lead")}
        hero
        image={
          story
            ? {
                src: galleryDisplayUrl(story),
                srcSet: gallerySrcSet(story),
                alt: photoCaptionText(story.caption, lang, c("about.title")),
              }
            : undefined
        }
      />
      <p className="photo-disclosure-strip px-5 py-3 text-center text-xs">
        {story ? l("photos") : ""}
      </p>
      <section className="about-story mx-auto grid max-w-7xl items-center gap-12 px-5 py-12 md:grid-cols-12 lg:px-8 lg:py-16">
        <div className="md:col-span-5">
          {aboutPhotos.length > 0 ? (
            <div className="grid grid-cols-2 gap-2" aria-label={c("about.title")}>
              {aboutPhotos.map((photo, index) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setLightboxPhoto(photo)}
                  aria-label={`${c("gal.open")}: ${photoAlt(photo)}`}
                  className={`${index === 0 ? "col-span-2" : ""} group block overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper`}
                >
                  <img
                    src={galleryDisplayUrl(photo)}
                    srcSet={gallerySrcSet(photo)}
                    sizes="(max-width: 768px) 50vw, 25vw"
                    alt={photoAlt(photo)}
                    className={`${index === 0 ? "aspect-[16/10]" : "aspect-[4/3]"} w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-[1.03]`}
                    loading="lazy"
                    decoding="async"
                  />
                </button>
              ))}
            </div>
          ) : story ? (
            <button
              type="button"
              onClick={() => setLightboxPhoto(story)}
              aria-label={`${c("gal.open")}: ${photoAlt(story)}`}
              className="group block w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
            >
              <img
                src={galleryDisplayUrl(story)}
                srcSet={gallerySrcSet(story)}
                alt={photoAlt(story)}
                className="aspect-[4/5] w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-[1.03]"
                loading="lazy"
              />
            </button>
          ) : (
            <div className="grid aspect-[4/5] place-items-center bg-background p-10">
              <BrandLogo className="aspect-square w-4/5" />
            </div>
          )}
        </div>
        <div className="md:col-span-6 md:col-start-7">
          <span className="mb-6 block h-px w-12 bg-copper" aria-hidden />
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
      <section className="border-y border-border">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-3 lg:px-8">
          {(["1", "2", "3"] as const).map((n, i) => (
            <article key={n}>
              <span className="font-display text-3xl text-copper">0{i + 1}</span>
              <h2 className="mt-4 font-display text-2xl">{c(`home.pillar${n}`)}</h2>
              <p className="mt-3 leading-relaxed text-muted-foreground">
                {c(`home.pillar${n}Body`)}
              </p>
            </article>
          ))}
        </div>
      </section>
      <section className="land-story bg-secondary">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-14 md:grid-cols-12 lg:px-8">
          <KershefFigure caption={c("home.storyPhotoCaption")} className="md:col-span-4" />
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
              <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
      </section>
      <section
        id="location"
        aria-labelledby="about-location-title"
        className="mx-auto max-w-7xl scroll-mt-24 px-5 py-16 lg:px-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-6 border-t border-border pt-10">
          <div>
            <p className="section-eyebrow">{c("contact.location")}</p>
            <h2 id="about-location-title" className="mt-3 font-display text-4xl md:text-5xl">
              {c("contact.location")}
            </h2>
            <p className="mt-4 flex items-start gap-2 text-lg text-foreground/80">
              <MapPin className="mt-1 shrink-0 text-copper" size={20} aria-hidden />
              <span>
                {l("name")}
                <br />
                {ownerAddressOrNull(contact.address) ?? c("contact.locationBody")}
              </span>
            </p>
          </div>
          <Button asChild variant="hospitality" className="h-12">
            <a href={mapUrl} target="_blank" rel="noreferrer">
              {c("contact.map")}
              <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </a>
          </Button>
        </div>
      </section>
      <GoogleReviews />
      <Dialog
        open={lightboxPhoto !== null}
        onOpenChange={(open) => {
          if (!open) setLightboxPhoto(null);
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-5xl gap-0 overflow-hidden bg-ink p-0 text-ink-foreground sm:max-h-[calc(100dvh-2rem)]">
          {lightboxPhoto && (
            <>
              <DialogTitle className="sr-only">{photoAlt(lightboxPhoto)}</DialogTitle>
              <DialogDescription className="sr-only">{photoAlt(lightboxPhoto)}</DialogDescription>
              <img
                src={galleryDisplayUrl(lightboxPhoto)}
                srcSet={gallerySrcSet(lightboxPhoto)}
                sizes="100vw"
                alt={photoAlt(lightboxPhoto)}
                className="max-h-[calc(100dvh-5rem)] w-full object-contain"
              />
              <p className="px-5 py-4 text-center text-sm text-ink-foreground/85">
                {photoAlt(lightboxPhoto)}
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
