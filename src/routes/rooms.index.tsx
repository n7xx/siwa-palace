import {
  brandImageMetadata,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
  roomCategoriesJsonLd,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { DestFigure } from "@/components/Editorial";
import { RoomCard } from "@/components/RoomCard";
import { RoomPhotoLink } from "@/components/RoomPhotoLink";
import { useCopy } from "@/lib/site-copy";
import { DEST } from "@/lib/editorial-media";
import { Button } from "@/components/ui/button";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { BedDouble, ArrowUpRight } from "lucide-react";
import { useStore } from "@/lib/store-context";
import { ListedRoomCard } from "@/components/BookingProperty";
import { useListingCopy, importedText } from "@/lib/booking-listing-copy";
import { listedRoom } from "@/lib/booking-listing";
import { useI18n } from "@/lib/i18n";
import { galleryDisplayUrl, resolveMedia, MEDIA_SLOTS } from "@/lib/media";

export const Route = createFileRoute("/rooms/")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/rooms").meta,
      { title: "Rooms — Siwa Palace, Siwa Oasis" },
      {
        name: "description",
        content:
          "Explore 15 rooms at Siwa Palace in Siwa Oasis: single rooms for 1 guest, double rooms for 1 to 2, and triple rooms for 2 to 3 guests.",
      },
      ...pageSocialMetadata(
        "Rooms — Siwa Palace",
        "Request a stay at Siwa Palace Ecolodges Houses, Siwa Oasis.",
      ),
    ],
    links: canonicalMetadata("/rooms").links,
    scripts: [breadcrumbJsonLd("/rooms", "Rooms"), roomCategoriesJsonLd()],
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
  const photograph = resolveMedia(data, MEDIA_SLOTS.rooms) ?? resolveMedia(data, MEDIA_SLOTS.hero);
  const hasRates = rooms.some((r) => r.baseRateUSD > 0);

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
        image={{
          src: galleryDisplayUrl(photograph) || DEST.dusk.src,
          srcSet: photograph ? undefined : DEST.dusk.srcSet,
          alt: photograph ? importedText(photograph.caption, lang) : c("img.dusk"),
        }}
      />
      <p className="border-b border-border photo-disclosure-strip illustrative-strip px-5 py-3 text-center text-xs">
        {photograph ? l("photos") : c("gal.illustrative")}
      </p>

      {rooms.length === 0 && (
        <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
          <p className="section-eyebrow">{c("req.room")}</p>
          <h2 className="mt-3 font-display text-4xl">{c("home.stayTitle")}</h2>
          <p className="mt-4 max-w-3xl text-muted-foreground">{c("room.preferenceNote")}</p>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {(["single", "double", "triple"] as const).map((category, i) => {
              const photos = roomReferencePhotos(category);
              return (
                <article key={category} className="room-card flex flex-col">
                  <RoomPhotoLink
                    to="/rooms/$roomId"
                    params={{ roomId: `preference-${category}` }}
                    className="group relative block overflow-hidden"
                    name={`${c(`room.${category}`)} — ${c("room.viewPhotos")}`}
                    hasRealPhoto={false}
                  >
                    <img
                      src={photos[0]?.url}
                      srcSet={photos[0]?.srcSet}
                      sizes="(max-width: 768px) 100vw, 33vw"
                      alt=""
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
                    />
                    <span className="absolute bottom-3 left-3 right-3 rounded-md bg-background/95 px-3 py-2 text-xs">
                      {c("room.photoBadge")}
                    </span>
                  </RoomPhotoLink>
                  <div className="flex flex-1 flex-col p-6">
                    <BedDouble className="text-copper" aria-hidden />
                    <h3 className="mt-3 font-display text-3xl">
                      <Link to="/rooms/$roomId" params={{ roomId: `preference-${category}` }}>
                        {c(`room.${category}`)}
                      </Link>
                    </h3>
                    <Button asChild variant="hospitality" className="mt-auto h-12 w-full">
                      <Link to="/rooms/$roomId" params={{ roomId: `preference-${category}` }}>
                        {c("room.viewPhotos")}
                        <ArrowUpRight aria-hidden />
                      </Link>
                    </Button>
                    <Button asChild variant="link" className="mt-2 w-full">
                      <Link
                        to="/book"
                        search={{ guests: i + 1, preference: category }}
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
        <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8 lg:py-20">
          <div className="border-b border-border pb-8">
            <p className="section-eyebrow">{c("home.stayEyebrow")}</p>
            <h2 className="mt-3 font-display text-4xl sm:text-5xl">{c("stay.roomsTitle")}</h2>
          </div>
          <div className="mt-9 grid gap-6 md:grid-cols-2">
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

      <section className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 md:grid-cols-12 lg:px-8">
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
            <Link to="/book">
              {c("nav.enquire")} <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-4 md:col-span-6">
          <DestFigure img={DEST.kershef} ratio="aspect-[3/4]" />
          <DestFigure img={DEST.palms} ratio="aspect-[3/4]" className="mt-12" />
        </div>
      </section>
    </PageShell>
  );
}
