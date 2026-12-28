import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
  roomCategoriesJsonLd,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { langSearch, PageShell, PageIntro } from "@/components/SiteChrome";
import { OwnerFigure } from "@/components/Editorial";
import { RoomCard } from "@/components/RoomCard";
import { RoomPhotoLink } from "@/components/RoomPhotoLink";
import { useCopy } from "@/lib/site-copy";
import { Button } from "@/components/ui/button";
import { PlaceholderImage } from "@/components/PlaceholderImage";
import { BedDouble, ArrowUpRight } from "lucide-react";
import { useStore } from "@/lib/store-context";
import { ListedRoomCard } from "@/components/BookingProperty";
import { HotelFactsSection } from "@/components/HotelFactsSection";
import { useListingCopy, photoCaptionText } from "@/lib/booking-listing-copy";
import { listedRoom } from "@/lib/booking-listing";
import { useI18n } from "@/lib/i18n";
import {
  galleryDisplayUrl,
  gallerySrcSet,
  ownerMediaPool,
  resolveMedia,
  resolveMediaItems,
  MEDIA_SLOTS,
} from "@/lib/media";

export const Route = createFileRoute("/rooms/")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/rooms", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "غرف سيوة بالاس وأسعارها | واحة سيوة"
            : "Siwa Palace Rooms & Prices | Siwa Oasis",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "15 غرفة في سيوة بالاس بواحة سيوة: 5 فردية لضيف واحد، و5 مزدوجة لضيف أو ضيفين، و5 ثلاثية لضيفين أو ثلاثة. الأسعار من 39.90 إلى 62.70 دولارا لليلة شاملة ضريبة 14%."
            : "15 rooms at Siwa Palace in Siwa Oasis: 5 single for 1 guest, 5 double for 1 to 2, 5 triple for 2 to 3 guests. Prices USD 39.90 to 62.70 per night including 14% tax.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar"
          ? "غرف سيوة بالاس وأسعارها"
          : "Siwa Palace Rooms & Prices",
        headLang(ctx?.match ?? {}) === "ar"
          ? "احجز مباشرة من الموقع الرسمي لسيوة بالاس في واحة سيوة."
          : "Book direct at the official Siwa Palace website in Siwa Oasis.",
      ),
    ],
    links: canonicalMetadata("/rooms", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd("/rooms", headLang(ctx?.match ?? {}) === "ar" ? "الغرف" : "Rooms"),
      roomCategoriesJsonLd(),
    ],
  }),
  component: StayPage,
});

function StayPage() {
  const c = useCopy();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data } = useStore();
  const rooms = data.rooms.filter((r) => r.active && !r.sample && !r.isTest);
  const samples = data.rooms.filter((r) => r.active && r.sample && !r.isTest);
  const photograph =
    resolveMedia(data, MEDIA_SLOTS.rooms) ??
    resolveMediaItems(data, MEDIA_SLOTS.homeImpressions)[0] ??
    resolveMedia(data, MEDIA_SLOTS.hero);
  const hasRates = rooms.some((r) => r.baseRateUSD > 0);
  const curated = ownerMediaPool(data, [
    MEDIA_SLOTS.rooms,
    MEDIA_SLOTS.homeImpressions,
    MEDIA_SLOTS.aboutStory,
    MEDIA_SLOTS.experience,
  ]);

  return (
    // The closing section carries the page's booking link, so the
    // footer banner stays off here: one primary Request a stay (the
    // header) plus contextual per-room links, not the same button
    // repeated in the header, cards, closing section and footer.
    <PageShell overlay footerBookingCta={false}>
      <PageIntro
        eyebrow={l("name")}
        title={l("rooms")}
        lead={c("stay.lead")}
        hero
        image={
          photograph
            ? {
                src: galleryDisplayUrl(photograph),
                srcSet: gallerySrcSet(photograph),
                alt: photoCaptionText(photograph.caption, lang, l("rooms")),
              }
            : undefined
        }
      />
      <p className="border-b border-border photo-disclosure-strip px-5 py-3 text-center text-xs">
        {photograph ? l("photos") : ""}
      </p>

      {rooms.length === 0 && (
        <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
          <p className="section-eyebrow">{c("req.room")}</p>
          <h2 className="mt-3 font-display text-4xl">{c("home.stayTitle")}</h2>
          <p className="mt-4 max-w-3xl text-muted-foreground">{c("room.preferenceNote")}</p>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {(["single", "double", "triple"] as const).map((category, i) => {
              return (
                <article key={category} className="room-card flex flex-col">
                  <RoomPhotoLink
                    to="/rooms/$roomId"
                    params={{ roomId: `preference-${category}` }}
                    className="group relative block overflow-hidden"
                    name={`${c(`room.${category}`)} — ${c("room.viewPhotos")}`}
                    hasRealPhoto={false}
                  >
                    <PlaceholderImage className="aspect-[4/3] w-full" />
                  </RoomPhotoLink>
                  <div className="flex flex-1 flex-col p-6">
                    <BedDouble className="text-copper" aria-hidden />
                    <h3 className="mt-3 font-display text-3xl">
                      <Link
                        to="/rooms/$roomId"
                        params={{ roomId: `preference-${category}` }}
                        search={langSearch(lang)}
                      >
                        {c(`room.${category}`)}
                      </Link>
                    </h3>
                    <Button asChild variant="hospitality" className="mt-auto h-12 w-full">
                      <Link
                        to="/rooms/$roomId"
                        params={{ roomId: `preference-${category}` }}
                        search={langSearch(lang)}
                      >
                        {c("room.viewPhotos")}
                        <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
                      </Link>
                    </Button>
                    <Button asChild variant="link" className="mt-2 w-full">
                      <Link
                        to="/book"
                        search={(prev: Record<string, unknown>) => ({
                          ...langSearch(lang)(prev),
                          guests: i + 1,
                          preference: category,
                        })}
                        aria-label={`${c("nav.enquire")}: ${c(`room.${category}`)}`}
                      >
                        {c("nav.enquire")}
                      </Link>
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {rooms.length > 0 && (
        <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8 lg:py-16">
          <div className="border-b border-border pb-8">
            <h2 className="font-display text-4xl sm:text-5xl">
              {lang === "ar" ? "اختر غرفتك" : "Choose your room"}
            </h2>
          </div>
          <div className="rooms-three-grid mt-9 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 [&>*:last-child:nth-child(odd)]:sm:max-lg:col-span-2 [&>*:last-child:nth-child(odd)]:sm:max-lg:mx-auto [&>*:last-child:nth-child(odd)]:sm:max-lg:w-[calc(50%-0.75rem)]">
            {rooms.map((r) =>
              listedRoom(r.id) ? (
                <ListedRoomCard key={r.id} room={r} />
              ) : (
                <RoomCard key={r.id} room={r} />
              ),
            )}
          </div>
          {hasRates && <p className="mt-8 text-xs text-muted-foreground">{c("stay.rateNote")}</p>}
        </section>
      )}

      {samples.length > 0 && (
        <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
          <h2 className="font-display text-3xl">{l("sampleRooms")}</h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {samples.map((room) => (
              <RoomCard key={room.id} room={room} />
            ))}
          </div>
        </section>
      )}

      <HotelFactsSection />

      <section className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-12 md:grid-cols-12 lg:px-8">
        <div className="md:col-span-6">
          <h2 className="font-display text-4xl md:text-5xl">{c("stay.howTitle")}</h2>
          <ol className="mt-10 space-y-8">
            {(["stay.how1", "stay.how2", "stay.how3"] as const).map((k, i) => (
              <li key={k} className="flex gap-6 border-t border-border pt-6">
                <span className="font-display text-4xl text-copper">0{i + 1}</span>
                <p className="text-lg text-foreground/80">{c(k)}</p>
              </li>
            ))}
          </ol>
          <Button asChild variant="link" className="mt-8 h-12 px-0">
            <Link to="/book" search={langSearch(lang)}>
              {c("nav.enquire")} <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-4 md:col-span-6">
          <OwnerFigure item={curated[0]} caption={l("rooms")} ratio="aspect-[3/4]" />
          <OwnerFigure
            item={curated[1] ?? curated[0]}
            caption={l("rooms")}
            ratio="aspect-[3/4]"
            className="mt-12"
          />
        </div>
      </section>
    </PageShell>
  );
}
