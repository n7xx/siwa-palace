import { brandImageMetadata, breadcrumbJsonLd, canonicalMetadata } from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { DestFigure } from "@/components/Editorial";
import { RoomCard } from "@/components/RoomCard";
import { RoomPhotoLink } from "@/components/RoomPhotoLink";
import { useCopy } from "@/lib/site-copy";
import { DEST } from "@/lib/editorial-media";
import { Button } from "@/components/ui/button";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { BedDouble, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { useStore } from "@/lib/store-context";
import {
  ListedRoomCard,
  PropertyFacilities,
  PropertyFactsBar,
  PropertyPolicies,
} from "@/components/BookingProperty";
import { useListingCopy, importedText } from "@/lib/booking-listing-copy";
import { listedRoom } from "@/lib/booking-listing";
import { useI18n } from "@/lib/i18n";
import { resolveMedia, MEDIA_SLOTS } from "@/lib/media";

export const Route = createFileRoute("/rooms/")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/rooms").meta,
      { title: "Accommodation — Siwa Palace, Siwa Oasis" },
      {
        name: "description",
        content:
          "Stay at Siwa Palace Ecolodges Houses in Siwa Oasis. Request your dates and the lodge confirms rooms, rates and availability.",
      },
      { property: "og:title", content: "Accommodation — Siwa Palace" },
      {
        property: "og:description",
        content: "Request a stay at Siwa Palace Ecolodges Houses, Siwa Oasis.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: canonicalMetadata("/rooms").links,
    scripts: [breadcrumbJsonLd("/rooms", "Accommodation")],
  }),
  component: StayPage,
});

function StayPage() {
  const c = useCopy();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data } = useStore();
  const rooms = data.rooms.filter((r) => r.active && !r.sample);
  const samples = data.rooms.filter((r) => r.active && r.sample);
  const photograph = resolveMedia(data, MEDIA_SLOTS.hero);
  const hasRates = rooms.some((r) => r.baseRateEGP > 0);

  return (
    <PageShell overlay>
      <PageIntro
        eyebrow={l("name")}
        title={l("rooms")}
        lead={l("roomNote")}
        image={{
          src: photograph?.url ?? DEST.dusk.src,
          srcSet: photograph ? undefined : DEST.dusk.srcSet,
          alt: photograph ? importedText(photograph.caption, lang) : c("img.dusk"),
        }}
      />
      <p className="bg-secondary px-5 py-3 text-center text-xs text-muted-foreground">
        {photograph ? l("photos") : c("gal.illustrative")}
      </p>
      <PropertyFactsBar />

      {rooms.length === 0 && (
        <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
          <p className="section-eyebrow">{c("req.room")}</p>
          <h2 className="mt-3 font-display text-4xl">{c("home.stayTitle")}</h2>
          <p className="mt-4 max-w-3xl text-muted-foreground">{c("room.preferenceNote")}</p>
          <p className="mt-3 text-sm text-muted-foreground">{c("room.photoNote")}</p>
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
                    <p className="mt-3 text-sm text-muted-foreground">{c("room.confirm")}</p>
                    <ul className="my-5 space-y-3 text-sm">
                      {(["room.layout", "stay.amenities", "search.note"] as const).map((k) => (
                        <li key={k} className="flex gap-2">
                          <CheckCircle2 size={16} className="shrink-0 text-primary" aria-hidden />
                          {c(k)}
                        </li>
                      ))}
                    </ul>
                    <Button asChild variant="hospitality" className="mt-auto h-12 w-full">
                      <Link to="/rooms/$roomId" params={{ roomId: `preference-${category}` }}>
                        {c("room.viewPhotos")}
                        <ArrowUpRight aria-hidden />
                      </Link>
                    </Button>
                    <Button asChild variant="link" className="mt-2 w-full">
                      <Link to="/book" search={{ guests: i + 1, preference: category }}>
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
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-6 border-b border-border pb-8 sm:flex sm:flex-wrap sm:justify-between">
            <div className="min-w-0">
              <p className="section-eyebrow">{c("home.stayEyebrow")}</p>
              <h2 className="mt-3 font-display text-4xl sm:text-5xl">{c("stay.roomsTitle")}</h2>
            </div>
            <Button
              asChild
              variant="hospitality"
              className="hidden h-auto min-h-12 shrink-0 whitespace-normal px-5 py-3 sm:inline-flex"
            >
              <Link to="/book">
                {c("nav.enquire")}
                <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
              </Link>
            </Button>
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

      <PropertyFacilities />
      <PropertyPolicies />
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
          <Button asChild variant="hospitality" className="mt-8 h-12">
            <Link to="/book">
              {c("nav.enquire")} <ArrowUpRight aria-hidden />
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
