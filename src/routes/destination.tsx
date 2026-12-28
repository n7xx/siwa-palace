import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  destinationJsonLd,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { useCopy, type CopyKey } from "@/lib/site-copy";
import { Button } from "@/components/ui/button";
import {
  Landmark,
  Waves,
  Mountain,
  HeartHandshake,
  ArrowUpRight,
  MapPin,
  Sun,
  Backpack,
  Clock,
  ExternalLink,
  BookOpen,
  Coffee,
  Compass,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  CATEGORIES,
  PLACES,
  SOURCES,
  placesIn,
  type Category,
  type GuidePlace,
} from "@/lib/destination/guide";
import { useDestinationCopy } from "@/lib/destination/copy";
import { useTripCopy } from "@/lib/destination/trip";
import { useStore } from "@/lib/store-context";
import {
  galleryDisplayUrl,
  gallerySrcSet,
  ownerMediaPool,
  resolveMedia,
  MEDIA_SLOTS,
} from "@/lib/media";
import { PlaceholderImage } from "@/components/PlaceholderImage";
import { photoCaptionText } from "@/lib/booking-listing-copy";
import { useI18n } from "@/lib/i18n";
import shaliImg from "@/assets/siwa-place-shali.webp";
import shali768 from "@/assets/siwa-place-shali-768.webp";
import birImg from "@/assets/siwa-place-bir-wahed.webp";
import bir540 from "@/assets/siwa-place-bir-wahed-540.webp";
import mawtaImg from "@/assets/siwa-place-mawta-mountain.webp";
import mawta384 from "@/assets/siwa-place-mawta-mountain-384.webp";
import dunesImg from "@/assets/siwa-great-sand-sea-golden-rippled.webp";
import dunes768 from "@/assets/siwa-great-sand-sea-golden-rippled-768.webp";
const PLACE_IMAGE_OVERRIDES: Record<string, { src: string; srcSet: string }> = {
  shali: { src: shaliImg, srcSet: `${shali768} 768w, ${shaliImg} 1200w` },
  bir: { src: birImg, srcSet: `${bir540} 540w, ${birImg} 675w` },
  mawta: { src: mawtaImg, srcSet: `${mawta384} 384w, ${mawtaImg} 547w` },
  dunes: { src: dunesImg, srcSet: `${dunes768} 768w, ${dunesImg} 1400w` },
};

export const Route = createFileRoute("/destination")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/destination", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "دليل واحة سيوة | بحيرات الملح وشالي"
            : "Siwa Oasis Guide | Salt Lakes & Shali",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "دليل موثق لاثني عشر معلما في واحة سيوة، من شالي ومعبد الوحي إلى بحيرات الملح وعين كليوباترا وبحر الرمال العظيم، مع المصادر."
            : "A researched guide to twelve Siwa Oasis sights, from Shali and the Oracle to salt lakes, Cleopatra Spring and the Great Sand Sea, with sources.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar"
          ? "واحة سيوة: اثنا عشر مكانا للاكتشاف | سيوة بالاس"
          : "Siwa Oasis — Twelve places to explore | Siwa Palace",
        headLang(ctx?.match ?? {}) === "ar"
          ? "تاريخ وبحيرات وعيون ومغامرات صحراوية وتراث سيوي: بحث موثق ونصائح عملية لزيارتك."
          : "History, lakes and springs, desert adventures and Siwan heritage: cited research and practical advice for your visit.",
        "article",
      ),
    ],
    links: canonicalMetadata("/destination", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd(
        "/destination",
        headLang(ctx?.match ?? {}) === "ar" ? "دليل واحة سيوة" : "Siwa Oasis guide",
      ),
      destinationJsonLd([
        { id: "shali", name: "Shali Fortress" },
        { id: "oracle", name: "Temple of the Oracle" },
        { id: "mawta", name: "Mountain of the Dead" },
        { id: "umm", name: "Temple of Umm Ubayda" },
        { id: "salt", name: "Salt lakes & pools" },
        { id: "cleopatra", name: "Cleopatra’s Spring" },
        { id: "fatnas", name: "Fatnas Island" },
        { id: "dunes", name: "The Great Sand Sea" },
        { id: "dakrour", name: "Dakrour Mountain" },
        { id: "reserve", name: "Siwa Protected Area" },
        { id: "bir", name: "Bir Wahed" },
        { id: "museum", name: "Siwan House Museum" },
      ]),
    ],
  }),
  component: DestinationPage,
});

const ICONS = { history: Landmark, water: Waves, adventure: Mountain, culture: HeartHandshake };
const anchorClass = "scroll-mt-[calc(var(--site-header-height)+24px)]";

function PlaceArticle({
  place,
  number,
  text,
}: {
  place: GuidePlace;
  number: number;
  text: (key: string) => string;
}) {
  const source = SOURCES.find((item) => item.id === place.sources[0]);
  const { data } = useStore();
  const ownerPhoto = resolveMedia(data, `destination-${place.id}`);
  const override = PLACE_IMAGE_OVERRIDES[place.id];
  const ownerUrl = override?.src || galleryDisplayUrl(ownerPhoto);
  const { lang } = useI18n();
  return (
    <article
      id={place.id}
      className={`${anchorClass} grid items-start gap-7 border-t border-border py-10 first:border-t-0 md:grid-cols-12 md:gap-10 md:py-14`}
    >
      <figure className="min-w-0 md:col-span-6">
        <div className="overflow-hidden rounded-2xl">
          {ownerUrl ? (
            <img
              src={ownerUrl}
              srcSet={override?.srcSet || gallerySrcSet(ownerPhoto)}
              sizes="(min-width: 768px) 50vw, 100vw"
              alt={text(`${place.id}.name`)}
              width={1200}
              height={900}
              loading="lazy"
              decoding="async"
              className="aspect-[4/3] w-full object-cover"
            />
          ) : (
            <PlaceholderImage className="aspect-[4/3] w-full" label={text(`${place.id}.name`)} />
          )}
        </div>
        {ownerUrl && (
          <figcaption className="mt-2 text-xs text-muted-foreground">
            {ownerPhoto
              ? photoCaptionText(ownerPhoto.caption, lang, text(`${place.id}.name`))
              : text(`${place.id}.name`)}
          </figcaption>
        )}
      </figure>
      <div className="min-w-0 md:col-span-6">
        <div className="flex items-start gap-4">
          <span className="pt-1 font-display text-3xl text-copper" aria-hidden>
            {String(number).padStart(2, "0")}
          </span>
          <h3 className="font-display text-3xl leading-tight md:text-4xl">
            {text(`${place.id}.name`)}
          </h3>
        </div>
        <p className="mt-5 leading-relaxed text-foreground/90">{text(`${place.id}.body`)}</p>
        <p className="mt-4 leading-relaxed text-foreground/80">{text(`${place.id}.detail`)}</p>
        <dl className="mt-6 grid gap-4 border-y border-border py-4 sm:grid-cols-2">
          <div>
            <dt className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
              <MapPin aria-hidden className="size-4" />
              {text("where")}
            </dt>
            <dd className="mt-1 text-sm">{text(`${place.id}.where`)}</dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
              <Clock aria-hidden className="size-4" />
              {text("time")}
            </dt>
            <dd className="mt-1 text-sm">{text(`${place.id}.time`)}</dd>
          </div>
        </dl>
        <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
          <strong className="font-semibold text-foreground">{text("tip")}: </strong>
          {text(`${place.id}.tip`)}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <a href={place.mapUrl} target="_blank" rel="noopener noreferrer">
              <MapPin aria-hidden className="size-4" />
              {text("map")}
              <ArrowUpRight aria-hidden className="size-4" />
            </a>
          </Button>
          {source && (
            <a
              href={source.url}
              title={text(`source.${source.id}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 py-2 text-sm text-primary underline underline-offset-4"
            >
              {text("source")}
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

function CategorySection({
  category,
  index,
  text,
}: {
  category: Category;
  index: number;
  text: (key: string) => string;
}) {
  const Icon = ICONS[category];
  return (
    <section
      id={category}
      className={`${anchorClass} ${index % 2 ? "bg-[var(--section-warm)]" : "bg-background"}`}
    >
      <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8 lg:py-16">
        <div className="grid gap-5 border-b border-border pb-8 md:grid-cols-12">
          <div className="flex items-center gap-3 text-copper md:col-span-2">
            <Icon aria-hidden className="size-7" />
            <span className="font-display text-3xl">{String(index + 1).padStart(2, "0")}</span>
          </div>
          <div className="md:col-span-10">
            <h2 className="font-display text-3xl leading-tight md:text-5xl">
              {text(`${category}.title`)}
            </h2>
            <p className="mt-3 max-w-3xl leading-relaxed text-muted-foreground">
              {text(`${category}.body`)}
            </p>
          </div>
        </div>
        {placesIn(category).map((place) => (
          <PlaceArticle
            key={place.id}
            place={place}
            number={PLACES.findIndex((item) => item.id === place.id) + 1}
            text={text}
          />
        ))}
      </div>
    </section>
  );
}

const FEATURE_ICONS = [MapPin, Coffee, Compass, ShieldCheck, Sparkles];

function TripSection() {
  const { copy } = useTripCopy();
  const { data } = useStore();
  const tripPhoto =
    galleryDisplayUrl(resolveMedia(data, MEDIA_SLOTS.trip)) ||
    galleryDisplayUrl(
      ownerMediaPool(data, [MEDIA_SLOTS.homeImpressions, MEDIA_SLOTS.experience])[0],
    );
  return (
    <section
      id="itinerary"
      className={`${anchorClass} border-y border-border bg-[var(--section-warm)]`}
    >
      <div className="mx-auto max-w-7xl px-5 py-16 lg:px-8 lg:py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-copper">
          {copy.brand}
        </p>
        <p className="mt-2 font-display text-xl italic text-muted-foreground">{copy.tagline}</p>
        <div className="mt-4 grid gap-4 md:grid-cols-12 md:items-end">
          <h2 className="font-display text-4xl leading-tight md:col-span-7 md:text-5xl">
            {copy.title}
          </h2>
          <p className="text-lg leading-relaxed text-foreground/85 md:col-span-5">{copy.slogan}</p>
        </div>
        {tripPhoto && (
          <img
            src={tripPhoto}
            alt={copy.title}
            className="mt-10 aspect-[21/9] w-full rounded-2xl object-cover"
            loading="lazy"
          />
        )}
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {copy.days.map((day, index) => (
            <article
              key={day.title}
              className="rounded-2xl border border-border bg-background p-6 lg:p-7"
            >
              <div className="flex items-baseline gap-3 border-b border-copper/40 pb-4">
                <span className="font-display text-3xl text-copper" aria-hidden>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="font-display text-2xl">{day.title}</h3>
              </div>
              <ul className="mt-5 space-y-3">
                {day.items.map((item) => (
                  <li key={item} className="flex items-start gap-3 leading-relaxed">
                    <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-copper" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
        <p className="mt-5 text-sm font-medium text-muted-foreground">{copy.safariNote}</p>
        <h3 className="mt-12 font-display text-3xl">{copy.featuresTitle}</h3>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {copy.features.map((feature, index) => {
            const Icon = FEATURE_ICONS[index] ?? Sparkles;
            return (
              <li key={feature} className="rounded-2xl border border-border bg-background p-5">
                <Icon aria-hidden className="size-6 text-copper" />
                <span className="mt-3 block font-medium leading-snug">{feature}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function DestinationPage() {
  const c = useCopy();
  const { copy: trip } = useTripCopy();
  const { data } = useStore();
  const ownerHero = resolveMedia(data, "destination-shali");
  const { lang } = useI18n();
  const ownerHeroUrl = shaliImg;
  const { ready, failed, fallback, text } = useDestinationCopy();
  if (failed)
    throw new Error("The Siwa destination guide could not be loaded. Please reload the page.");
  return (
    <PageShell overlay>
      <PageIntro
        eyebrow={ready ? text("eyebrow") : c("home.destEyebrow")}
        title={c("nav.destination")}
        {...(ready ? { lead: text("lead") } : {})}
        hero
        image={
          ownerHeroUrl
            ? {
                src: ownerHeroUrl,
                srcSet: `${shali768} 768w, ${shaliImg} 1200w`,
                alt: c("img.shali"),
              }
            : undefined
        }
      />
      <div className="photo-disclosure-strip">
        <p className="mx-auto max-w-7xl">
          {ownerHero ? photoCaptionText(ownerHero.caption, lang, c("img.shali")) : c("img.shali")}
        </p>
      </div>
      {fallback && (
        <div className="border-b border-border bg-[var(--section-warm)]">
          <p
            className="mx-auto max-w-7xl px-5 py-3 text-sm text-muted-foreground lg:px-8"
            role="note"
          >
            {c("dest.catalogFallback")}
          </p>
        </div>
      )}
      {!ready ? (
        <div className="mx-auto min-h-80 max-w-7xl animate-pulse px-5 py-12" aria-busy="true">
          <div className="h-8 w-2/3 bg-muted" />
          <div className="mt-6 h-32 bg-muted" />
        </div>
      ) : (
        <>
          <section className="mx-auto max-w-7xl px-5 py-12 lg:px-8 lg:py-16">
            <div className="grid gap-6 md:grid-cols-12">
              <h2 className="font-display text-4xl leading-tight md:col-span-5">{text("intro")}</h2>
              <div className="md:col-span-7">
                <p className="max-w-3xl leading-relaxed text-muted-foreground">
                  {text("introBody")}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">{text("review")}</p>
              </div>
            </div>
            <nav
              aria-label={text("places")}
              className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              {CATEGORIES.map((category) => {
                const Icon = ICONS[category];
                return (
                  <Button
                    key={category}
                    asChild
                    variant="outline"
                    className="h-auto min-h-28 justify-start whitespace-normal p-5 text-start"
                  >
                    <a href={`#${category}`}>
                      <Icon aria-hidden className="size-6 shrink-0 text-copper" />
                      <span className="min-w-0">
                        <span className="block text-base leading-snug">
                          {text(`${category}.title`)}
                        </span>
                        <span className="mt-2 block text-xs font-normal text-muted-foreground">
                          {placesIn(category).length} · {text("places")}
                        </span>
                      </span>
                      <ArrowUpRight aria-hidden className="ms-auto size-4 shrink-0" />
                    </a>
                  </Button>
                );
              })}
            </nav>
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-primary">
              <a className="py-2 underline underline-offset-4" href="#practical">
                {c("prac.title")}
              </a>
              <a className="py-2 underline underline-offset-4" href="#itinerary">
                {trip.title}
              </a>
              <a className="py-2 underline underline-offset-4" href="#sources">
                {text("sources")}
              </a>
            </div>
            <p className="mt-4 max-w-4xl text-sm leading-relaxed text-muted-foreground">
              {text("accessNote")}
            </p>
          </section>
          {CATEGORIES.map((category, index) => (
            <CategorySection key={category} category={category} index={index} text={text} />
          ))}
          <TripSection />
          <section id="practical" className={`${anchorClass} bg-background`}>
            <div className="mx-auto grid max-w-7xl gap-12 px-5 py-14 md:grid-cols-12 lg:px-8">
              <div className="md:col-span-4">
                <h2 className="font-display text-4xl md:text-5xl">{c("prac.title")}</h2>
                <p className="mt-5 text-foreground/80">{c("prac.lead")}</p>
              </div>
              <div className="space-y-10 md:col-span-7 md:col-start-6">
                {(["arrive", "season", "culture", "pack"] as const).map((k) => (
                  <div key={k} className="border-t border-copper/40 pt-6">
                    <div className="mb-4 text-primary">
                      {k === "arrive" ? (
                        <MapPin aria-hidden />
                      ) : k === "season" ? (
                        <Sun aria-hidden />
                      ) : k === "pack" ? (
                        <Backpack aria-hidden />
                      ) : (
                        <HeartHandshake aria-hidden />
                      )}
                    </div>
                    <h3 className="font-display text-2xl">{c(`prac.${k}` as CopyKey)}</h3>
                    <p className="mt-3 text-lg leading-relaxed text-foreground/80">
                      {c(`prac.${k}Body` as CopyKey)}
                    </p>
                  </div>
                ))}
                <div className="border-t border-copper pt-6">
                  <h3 className="font-display text-2xl">{c("dest.safety")}</h3>
                  <p className="mt-3 text-lg leading-relaxed text-muted-foreground">
                    {c("dest.safetyBody")}
                  </p>
                </div>
                <Button asChild variant="hospitality" className="h-12">
                  <Link to="/book">
                    {c("nav.enquire")}
                    <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
                  </Link>
                </Button>
              </div>
            </div>
          </section>
          <section
            id="sources"
            className={`${anchorClass} border-t border-border bg-[var(--section-warm)]`}
          >
            <div className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
              <div className="flex items-center gap-3">
                <BookOpen aria-hidden className="size-6 text-copper" />
                <h2 className="font-display text-3xl">{text("sources")}</h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">{text("review")}</p>
              <ul className="mt-7 grid gap-x-8 gap-y-3 md:grid-cols-2">
                {SOURCES.map((source) => (
                  <li key={source.id}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-start gap-2 py-2 text-sm text-primary underline underline-offset-4"
                    >
                      <ExternalLink aria-hidden className="mt-0.5 size-4 shrink-0" />
                      <span>{text(`source.${source.id}`)}</span>
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-7 max-w-4xl text-sm leading-relaxed text-muted-foreground">
                {text("accessNote")}
              </p>
            </div>
          </section>
        </>
      )}
    </PageShell>
  );
}
