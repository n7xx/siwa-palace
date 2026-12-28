import {
  brandImageMetadata,
  headLang,
  canonicalMetadata,
  lodgingJsonLd,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute, Link } from "@tanstack/react-router";
import { langSearch, PageShell } from "@/components/SiteChrome";
import { KershefFigure, OwnerFigure } from "@/components/Editorial";
import { useCopy, type CopyKey } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { useI18n, pick } from "@/lib/i18n";
import {
  galleryDisplayUrl,
  gallerySrcSet,
  ownerMediaPool,
  resolveMedia,
  resolveMediaItems,
  MEDIA_SLOTS,
} from "@/lib/media";
import { RoomCard } from "@/components/RoomCard";
import { GoogleReviews } from "@/components/GoogleReviews";
import { HotelFactsSection } from "@/components/HotelFactsSection";
import { ArrowDown, ArrowUpRight, MapPin, Sun, HeartHandshake, Backpack } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PropertyOverview, ListedRoomCard } from "@/components/BookingProperty";
import { importedText, photoCaptionText, useListingCopy } from "@/lib/booking-listing-copy";
import { listedRoom } from "@/lib/booking-listing";
import heroDesktop from "@/assets/hero-aerial-desktop.webp";
import heroMobile from "@/assets/hero-aerial-mobile.webp";
import welcomeOld from "@/assets/siwa-welcome-old-oasis.webp";
import welcomeOld768 from "@/assets/siwa-welcome-old-oasis-768.webp";
import sandSea from "@/assets/siwa-great-sand-sea-golden-rippled.webp";
import sandSea768 from "@/assets/siwa-great-sand-sea-golden-rippled-768.webp";
import { PLACE_IMAGES } from "@/lib/place-images";

export const Route = createFileRoute("/")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "سيوة بالاس | فندق في واحة سيوة، مصر: الغرف والحجز المباشر"
            : "Siwa Palace Eco-Lodge | Hotel in Siwa Oasis, Egypt: Rooms & Direct Booking",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "احجز مباشرة في سيوة بالاس (سيوه بالاس)، فندق بيئي في واحة سيوة بمصر فيه 15 غرفة فردية ومزدوجة وثلاثية، بأسعار تبدأ من 39.90 دولارا لليلة شاملة الضريبة."
            : "Book direct at Siwa Palace Eco-Lodge, also listed as Siwa Palace Lodge, an eco hotel in Siwa Oasis, Egypt with 15 single, double and triple rooms, from USD 39.90 per night including tax.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar"
          ? "سيوة بالاس | واحة سيوة، مصر"
          : "Siwa Palace Eco-Lodge | Siwa Oasis, Egypt",
        headLang(ctx?.match ?? {}) === "ar"
          ? "الموقع الرسمي لسيوة بالاس في واحة سيوة: 15 غرفة وحجز مباشر وأسعار واضحة شاملة الضريبة."
          : "The official Siwa Palace website in Siwa Oasis: 15 rooms, direct booking and clear prices including tax.",
      ),
    ],
    links: canonicalMetadata("/", headLang(ctx?.match ?? {})).links,
    scripts: [lodgingJsonLd()],
  }),
  component: HomePage,
});

const PLACES: { id: "salt" | "cleopatra" | "dunes"; key: CopyKey; body: CopyKey }[] = [
  { id: "salt", key: "place.salt", body: "place.saltBody" },
  { id: "cleopatra", key: "place.spring", body: "place.springBody" },
  { id: "dunes", key: "place.dunes", body: "place.dunesBody" },
];

function HomePage() {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data } = useStore();
  const published = data.content.filter(
    (b) => b.status === "published" && b.key.startsWith("home.") && b.key !== "home.listing",
  );
  const ownerHero = resolveMedia(data, MEDIA_SLOTS.hero);
  const ownerWelcome = resolveMedia(data, MEDIA_SLOTS.aboutStory);
  const rooms = data.rooms.filter((r) => r.active && !r.sample && !r.isTest).slice(0, 4);
  // Property photography is owner-curated: curated home impressions
  // first, then the wider owner gallery. The kershef heritage section
  // is the documented exception and uses a credited public-domain
  // photograph of old Shali. Empty owner slots render placeholders.
  const curated = ownerMediaPool(data, [
    MEDIA_SLOTS.homeImpressions,
    MEDIA_SLOTS.aboutStory,
    MEDIA_SLOTS.experience,
    MEDIA_SLOTS.rooms,
    MEDIA_SLOTS.hero,
  ]);
  // Impressions are the owner-selected home-impressions set only. Falling
  // back to the wider pool mixed in about/rooms/hero photographs whose
  // captions then described a different subject (water, sand, food).
  const ownerImpressions = resolveMediaItems(data, MEDIA_SLOTS.homeImpressions)
    .filter((img) => !img.sample && galleryDisplayUrl(img))
    .slice(0, 5);
  const storyPhotos = ownerMediaPool(data, [
    MEDIA_SLOTS.aboutStory,
    MEDIA_SLOTS.homeImpressions,
    MEDIA_SLOTS.experience,
  ]);
  const dunesPhoto = resolveMedia(data, "destination-dunes") ?? curated[0];
  const journeyPhoto =
    resolveMedia(data, MEDIA_SLOTS.trip) ??
    ownerMediaPool(data, [MEDIA_SLOTS.experience, MEDIA_SLOTS.homeImpressions])[3] ??
    curated[3];

  return (
    <PageShell overlay footerBookingCta={false}>
      {/* Hero */}
      <section className="home-hero relative flex items-end overflow-hidden bg-ink text-ink-foreground">
        <picture>
          <source media="(max-width: 767px)" srcSet={heroMobile} />
          <img
            src={heroDesktop}
            alt={
              lang === "ar"
                ? "إطلالة جوية على سيوة بالاس وحمام العين وسط النخيل وقت الغروب"
                : "Aerial view of Siwa Palace and its spring pool among palm groves at sunset"
            }
            width={1600}
            height={900}
            decoding="async"
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        </picture>
        <div className="home-hero-scrim absolute inset-0" />
        <div className="hero-content relative mx-auto w-full max-w-7xl px-5 lg:px-8">
          <p className="flex items-center gap-3 text-xs text-sand">
            <span className="h-px w-10 shrink-0 bg-sand" aria-hidden />
            {c("hero.eyebrow")}
          </p>
          <h1 className="mt-5 max-w-4xl font-display hero-title text-5xl font-medium leading-[1.04] sm:text-7xl lg:text-8xl">
            {l("name")}
          </h1>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button
              asChild
              variant="hospitality"
              className="h-auto min-h-14 whitespace-normal px-6 py-4 text-base font-semibold"
            >
              <Link to="/book" search={langSearch(lang)}>
                {c("nav.enquire")} <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              className="h-auto min-h-14 whitespace-normal border border-ink-foreground/40 px-6 py-4 text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground"
            >
              <Link to="/rooms" search={langSearch(lang)}>
                {c("home.stayCta")}
              </Link>
            </Button>
          </div>
          <div className="hero-bottom mt-10 flex flex-wrap items-center justify-between gap-5 border-t border-ink-foreground/25 pt-5">
            <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-sand">
              <span className="flex items-center gap-2">
                <MapPin size={18} strokeWidth={1.5} aria-hidden />
                {c("contact.locationBody")}
              </span>
            </div>
            <Button
              asChild
              variant="ghost"
              className="me-12 h-auto gap-2 px-0 text-xs text-ink-foreground hover:bg-transparent hover:text-sand min-[1368px]:me-0"
            >
              <Link to="/gallery" search={langSearch(lang)}>
                {l("allPhotos")}
                <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <PropertyOverview />

      {/* Intro */}
      <section
        id="welcome"
        aria-labelledby="welcome-title"
        className="welcome-section py-16 lg:py-16"
      >
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-border pb-5">
            <p className="section-eyebrow">{c("home.introEyebrow")}</p>
            <span className="hidden min-w-0 items-center gap-2 text-xs text-muted-foreground sm:flex">
              <MapPin size={14} className="shrink-0 text-copper" aria-hidden />
              {c("hero.eyebrow")}
            </span>
          </div>
          <div className="mt-9 grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
            <div className="min-w-0">
              <h2
                id="welcome-title"
                className="max-w-xl font-display text-4xl font-medium leading-[1.12] text-balance sm:text-5xl lg:text-6xl"
              >
                {c("home.introTitle")}
              </h2>
              <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                {c("home.introBody")}
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Button
                  asChild
                  variant="hospitality"
                  className="h-auto min-h-11 whitespace-normal px-5 py-3 text-start"
                >
                  <Link to="/about" search={langSearch(lang)}>
                    {c("nav.about")}
                    <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 rounded-full border border-border text-copper"
                  title={c("home.storyTitle")}
                >
                  <a href="#land-story" aria-label={c("home.storyTitle")}>
                    <ArrowDown size={18} aria-hidden />
                  </a>
                </Button>
              </div>
            </div>
            <div className="min-w-0">
              {ownerWelcome ? (
                <figure>
                  <div className="aspect-[4/3] overflow-hidden rounded-2xl bg-secondary">
                    <img
                      src={welcomeOld}
                      srcSet={`${welcomeOld768} 768w, ${welcomeOld} 1200w`}
                      sizes="(max-width: 1024px) 100vw, 50vw"
                      alt={photoCaptionText(ownerWelcome.caption, lang, c("home.introTitle"))}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <figcaption className="mt-3 flex items-center gap-2 text-xs leading-relaxed text-muted-foreground">
                    {photoCaptionText(ownerWelcome.caption, lang, c("home.introTitle"))}
                  </figcaption>
                </figure>
              ) : (
                <OwnerFigure
                  item={storyPhotos[0]}
                  caption={c("home.introTitle")}
                  ratio="aspect-[4/3]"
                />
              )}
            </div>
          </div>
          {published.length > 0 && (
            <div className="mt-10 grid gap-x-10 md:grid-cols-2">
              {published.map((b, i) => (
                <article
                  key={b.id}
                  className="grid grid-cols-[2rem_minmax(0,1fr)] gap-4 border-t border-border py-6"
                >
                  <span className="pt-1 font-display text-xl text-copper" aria-hidden>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-display text-2xl leading-tight">{pick(b.title, lang)}</h3>
                    <p className="mt-3 text-base leading-relaxed text-muted-foreground">
                      {pick(b.body, lang)}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="mt-12 grid gap-8 border-t border-copper/40 pt-8 md:grid-cols-3 lg:mt-16 lg:gap-12">
            {(["1", "2", "3"] as const).map((n) => (
              <div key={n} className="flex items-start gap-4">
                <span className="font-display text-3xl text-copper">0{n}</span>
                <div className="min-w-0">
                  <h3 className="font-display text-2xl leading-tight">
                    {c(`home.pillar${n}` as CopyKey)}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {c(`home.pillar${n}Body` as CopyKey)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Asymmetric visual: story */}
      <section id="land-story" className="land-story bg-secondary">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-12 md:grid-cols-12 lg:px-8">
          <KershefFigure
            caption={c("home.storyPhotoCaption")}
            className="story-portrait md:col-span-5"
          />
          <div className="md:col-span-6 md:col-start-7">
            <p className="section-eyebrow">{c("home.storyEyebrow")}</p>
            <h2 className="mt-4 font-display text-4xl font-medium md:text-5xl">
              {c("home.storyTitle")}
            </h2>
            <p className="mt-6 text-lg leading-relaxed text-foreground/80">{c("home.storyBody")}</p>
            <OwnerFigure
              item={storyPhotos[2] ?? storyPhotos[0]}
              caption={ui("Siwa Palace")}
              className="story-detail mt-9 md:ms-auto md:w-4/5"
              ratio="aspect-[16/9]"
            />
          </div>
        </div>
      </section>

      {/* Stay */}
      <section
        id="property-rooms"
        className="accommodation-section mx-auto max-w-7xl scroll-mt-24 px-5 py-12 lg:px-8 lg:py-16"
      >
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="section-eyebrow">{c("home.stayEyebrow")}</p>
            <h2 className="mt-4 font-display text-4xl font-medium md:text-5xl">
              {c("home.stayTitle")}
            </h2>
            <p className="mt-5 text-lg text-foreground/80">{c("home.stayBody")}</p>
          </div>
          <Button asChild variant="outline" className="h-auto min-h-12 whitespace-normal px-5 py-3">
            <Link to="/rooms" search={langSearch(lang)}>
              {c("home.stayCta")}
              <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
        {rooms.length > 0 ? (
          <div className="rooms-three-grid mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 [&>*:last-child:nth-child(odd)]:sm:max-lg:col-span-2 [&>*:last-child:nth-child(odd)]:sm:max-lg:mx-auto [&>*:last-child:nth-child(odd)]:sm:max-lg:w-[calc(50%-0.75rem)]">
            {rooms.map((r) =>
              listedRoom(r.id) ? (
                <ListedRoomCard key={r.id} room={r} />
              ) : (
                <RoomCard key={r.id} room={r} />
              ),
            )}
          </div>
        ) : (
          <div className="mt-10 grid items-start gap-8 md:grid-cols-12">
            <OwnerFigure
              item={curated[1] ?? curated[0]}
              caption={c("home.stayTitle")}
              ratio="aspect-[4/5]"
              className="stay-portrait md:col-span-4"
            />
            <div className="flex flex-col md:col-span-8 md:pt-12">
              <OwnerFigure
                item={curated[2] ?? curated[0]}
                caption={c("home.stayTitle")}
                ratio="aspect-[16/9]"
              />
              <ol className="mt-8 grid gap-6 sm:grid-cols-3">
                {(["stay.how1", "stay.how2", "stay.how3"] as const).map((k, i) => (
                  <li key={k} className="border-t border-border pt-5">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-copper/40 font-display text-xl text-copper">
                      0{i + 1}
                    </span>
                    <p className="mt-4 text-base leading-relaxed text-foreground/80">{c(k)}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </section>

      {/* Full-bleed */}
      <section className="dunes-section relative h-[65vh] min-h-[440px] overflow-hidden">
        <img
          src={sandSea}
          srcSet={`${sandSea768} 768w, ${sandSea} 1400w`}
          sizes="100vw"
          alt={c("place.dunes")}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          width={1400}
          height={664}
          className="absolute inset-0 h-full w-full object-cover"
        />

        <div className="hero-overlay absolute inset-0" />
        <div className="relative mx-auto flex h-full max-w-7xl flex-col justify-end px-5 pb-12 text-ink-foreground lg:px-8">
          <p className="text-xs uppercase tracking-[0.3em] text-sand">{c("place.dunes")}</p>
          <p className="mt-4 max-w-2xl font-display text-4xl leading-tight md:text-5xl">
            {c("place.dunesBody")}
          </p>
          <Button
            asChild
            variant="ghost"
            className="mt-6 h-11 w-fit border border-ink-foreground/50 text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground"
          >
            <Link to="/destination" search={langSearch(lang)}>
              {c("home.destCta")} <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
          {dunesPhoto && importedText(dunesPhoto.caption, lang) && (
            <p className="mt-4 text-[10px] uppercase tracking-[0.18em] opacity-70">
              {importedText(dunesPhoto.caption, lang)}
            </p>
          )}
        </div>
      </section>

      {/* Destination */}
      <section className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="section-eyebrow">{c("home.destEyebrow")}</p>
            <h2 className="mt-4 font-display text-4xl font-medium md:text-5xl">
              {c("home.destTitle")}
            </h2>
          </div>
          <Link
            to="/destination"
            search={langSearch(lang)}
            className="border-b border-copper pb-1 text-sm font-medium hover:text-copper"
          >
            {c("home.destCta")} →
          </Link>
        </div>
        <div className="mt-12 grid gap-10 md:grid-cols-3">
          {PLACES.map((p, i) => (
            <article key={p.key} className={`destination-item ${i === 1 ? "md:mt-12" : ""}`}>
              <Link
                to="/destination"
                search={langSearch(lang)}
                className="block"
                aria-label={c(p.key)}
              >
                <figure>
                  <div className="editorial-photo aspect-[4/3] overflow-hidden bg-sand">
                    <img
                      src={PLACE_IMAGES[p.id].src}
                      srcSet={PLACE_IMAGES[p.id].srcSet}
                      sizes="(max-width: 768px) calc(100vw - 2.5rem), 33vw"
                      alt={c(p.key)}
                      width={PLACE_IMAGES[p.id].width}
                      height={PLACE_IMAGES[p.id].height}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      className="h-full w-full object-cover transition-transform duration-700 hover:scale-[1.03]"
                    />
                  </div>
                  <figcaption className="mt-2 text-xs text-muted-foreground">{c(p.key)}</figcaption>
                </figure>
              </Link>
              <h3 className="mt-5 flex items-center justify-between gap-3 font-display text-2xl">
                <Link to="/destination" search={langSearch(lang)} className="hover:text-copper">
                  {c(p.key)}
                </Link>
                <ArrowUpRight
                  className="shrink-0 text-copper rtl:-scale-x-100"
                  size={20}
                  aria-hidden
                />
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">{c(p.body)}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Gallery teaser */}
      <section className="impressions-section border-y border-border bg-background py-12 text-foreground lg:py-16">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="section-eyebrow">{c("home.galleryEyebrow")}</p>
              <h2 className="mt-4 font-display text-4xl font-medium md:text-5xl">
                {c("home.galleryTitle")}
              </h2>
            </div>
            <Button
              asChild
              variant="outline"
              className="h-auto min-h-12 whitespace-normal px-5 py-3"
            >
              <Link to="/gallery" search={langSearch(lang)}>
                {c("home.galleryCta")}
                <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
          <div className="impressions-grid mt-10 grid gap-3">
            {ownerImpressions.length > 0
              ? ownerImpressions.map((img) => (
                  <Link
                    key={img.id}
                    to="/gallery"
                    search={langSearch(lang)}
                    className="impression-image group relative overflow-hidden rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
                    aria-label={`${photoCaptionText(img.caption, lang, l("photos"))} - ${l("allPhotos")}`}
                  >
                    <img
                      src={galleryDisplayUrl(img)}
                      alt={photoCaptionText(img.caption, lang, l("photos"))}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      className="h-full w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-105"
                    />
                    <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-ink/85 via-ink/35 to-transparent px-4 pb-4 pt-12 text-ink-foreground">
                      <span className="text-sm font-medium leading-snug">
                        {photoCaptionText(img.caption, lang, l("photos"))}
                      </span>
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink/60"></span>
                    </span>
                  </Link>
                ))
              : [0, 1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    aria-hidden
                    className="impression-image overflow-hidden rounded-2xl bg-secondary"
                  />
                ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            {ownerImpressions.length > 0 ? l("photos") : ""}
          </p>
        </div>
      </section>

      {/* Practical */}
      <section className="journey-section bg-[var(--section-warm)]">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 lg:grid-cols-12 lg:gap-14 lg:px-8 lg:py-16">
          <div className="lg:col-span-4">
            <p className="section-eyebrow">{c("hero.eyebrow")}</p>
            <h2 className="mt-4 font-display text-4xl font-medium sm:text-5xl">
              {c("home.practicalTitle")}
            </h2>
            <OwnerFigure
              item={journeyPhoto}
              caption={c("home.practicalTitle")}
              ratio="aspect-[4/3]"
              className="mt-8"
            />
            <Button
              asChild
              variant="link"
              className="mt-5 h-auto justify-start whitespace-normal px-0 text-start"
            >
              <Link to="/destination" search={langSearch(lang)} hash="practical">
                {c("home.practicalCta")}
                <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
          <div className="grid content-start gap-x-8 gap-y-10 sm:grid-cols-2 lg:col-span-8">
            {(["arrive", "season", "culture", "pack"] as const).map((k) => (
              <div key={k} className="journey-item border-t border-border pt-6">
                <div className="mb-5 grid size-11 place-items-center rounded-2xl bg-background text-primary">
                  {k === "arrive" ? (
                    <MapPin size={21} aria-hidden />
                  ) : k === "season" ? (
                    <Sun size={21} aria-hidden />
                  ) : k === "culture" ? (
                    <HeartHandshake size={21} aria-hidden />
                  ) : (
                    <Backpack size={21} aria-hidden />
                  )}
                </div>
                <h3 className="font-display text-2xl">{c(`prac.${k}` as CopyKey)}</h3>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {c(`prac.${k}Body` as CopyKey)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <HotelFactsSection />

      <GoogleReviews />

      {/* Closing */}
      <section
        aria-labelledby="closing-title"
        className="closing-section relative overflow-hidden bg-ink text-ink-foreground"
      >
        {ownerHero && (
          <img
            src={galleryDisplayUrl(ownerHero)}
            srcSet={gallerySrcSet(ownerHero)}
            sizes="100vw"
            alt={photoCaptionText(ownerHero.caption, lang, ui("Siwa Palace"))}
            width={1600}
            height={900}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            className="absolute inset-0 h-full w-full object-cover object-[center_38%] md:object-center"
          />
        )}
        <div className="closing-scrim absolute inset-0" />
        <div className="relative mx-auto flex min-h-[420px] max-w-7xl flex-col items-center justify-center px-5 py-16 text-center lg:min-h-[460px] lg:px-8 lg:py-16">
          <span className="mb-6 h-px w-12 bg-sand/70" aria-hidden />
          <p className="text-xs leading-relaxed text-sand">
            {ui("Siwa Palace")} · {c("hero.eyebrow")}
          </p>
          <h2
            id="closing-title"
            className="mt-5 max-w-3xl text-balance font-display text-4xl font-medium leading-tight sm:text-5xl"
          >
            {c("footer.plan")}
          </h2>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-foreground/90">
            {c("footer.planNote")}
          </p>
          <Button
            asChild
            variant="link"
            className="mt-8 h-auto min-h-14 max-w-full whitespace-normal rounded-full bg-sand px-8 py-3.5 text-base font-semibold text-ink shadow-[0_16px_36px_-12px_rgba(0,0,0,0.55)] transition hover:brightness-110"
          >
            <Link to="/book" search={langSearch(lang)}>
              {c("nav.enquire")} <ArrowUpRight aria-hidden className="shrink-0 rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
      </section>
    </PageShell>
  );
}
