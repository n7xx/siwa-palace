import {
  brandImageMetadata,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";
import { useBc } from "@/lib/booking/copy";
import { useStore } from "@/lib/store-context";
import { useI18n, pick } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { RoomPhotoGallery } from "@/components/RoomPhotoGallery";
import { DiscountBadge } from "@/components/DiscountBadge";
import { headlineNightlyRateMinor } from "@/lib/booking/engine";
import type { RoomCategory } from "@/lib/booking/types";
import type { PhysicalRoomDetails } from "@/lib/types";
import { roomPreferenceCategory, roomReferencePhotos } from "@/lib/room-reference-media";
import { formatMoney } from "@/lib/currency";
import {
  RoomTypeAvailability,
  RoomAvailabilityCalendar,
} from "@/components/booking/RoomAvailabilityCalendar";
import { listedRoom, listingPhoto } from "@/lib/booking-listing";
import {
  importedText,
  listingRecord,
  listingValue,
  useListingCopy,
} from "@/lib/booking-listing-copy";

export const Route = createFileRoute("/rooms/$roomId")({
  head: ({ params }) => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata(`/rooms/${params.roomId}`).meta,
      {
        title: `${listedRoom(params.roomId) ? listingRecord(listedRoom(params.roomId)?.key ?? "rooms").en : "Room"} — Siwa Palace, Siwa Oasis`,
      },
      {
        name: "description",
        content: listedRoom(params.roomId)
          ? listingRecord(listedRoom(params.roomId)?.description ?? "roomNote").en
          : "Room details at Siwa Palace. Confirm availability and rates with the hotel.",
      },
      ...pageSocialMetadata(
        `${listedRoom(params.roomId) ? listingRecord(listedRoom(params.roomId)?.key ?? "rooms").en : "Room"} — Siwa Palace`,
        listedRoom(params.roomId)
          ? listingRecord(listedRoom(params.roomId)?.description ?? "roomNote").en
          : "Room details at Siwa Palace, Siwa Oasis.",
      ),
    ],
    links: canonicalMetadata(`/rooms/${params.roomId}`).links,
    scripts: [
      breadcrumbJsonLd(`/rooms/${params.roomId}`, "Room", {
        path: "/rooms",
        name: "Rooms",
      }),
    ],
  }),
  component: RoomDetail,
});

function PhysicalRoomsSection({ rooms }: { rooms: PhysicalRoomDetails[] }) {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const { lang } = useI18n();
  if (rooms.length === 0) return null;
  return (
    <section
      aria-labelledby="individual-rooms-title"
      className="mt-14 border-t border-border pt-10"
    >
      <h2 id="individual-rooms-title" className="font-display text-3xl">
        {c("room.individualRooms")}
      </h2>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {rooms.map((physical) => {
          const photos = physical.images.filter((photo) => photo.url && !photo.isPlaceholder);
          const facts = [
            physical.beds ? `${c("room.beds")}: ${physical.beds}` : "",
            physical.sizeSqm ? `${c("room.size")}: ${physical.sizeSqm} m²` : "",
            physical.floorLabel ? `${c("room.floor")}: ${physical.floorLabel}` : "",
            physical.viewLabel ? `${c("room.view")}: ${physical.viewLabel}` : "",
          ].filter(Boolean);
          return (
            <article
              key={physical.id}
              className="overflow-hidden rounded-2xl border border-border bg-card"
            >
              {photos.length > 0 && <RoomPhotoGallery photos={photos} />}
              <div className="space-y-4 p-5">
                <h3 className="font-display text-2xl">{physical.label}</h3>
                {pick(physical.description, lang) && (
                  <p className="leading-relaxed text-muted-foreground">
                    {pick(physical.description, lang)}
                  </p>
                )}
                {facts.length > 0 && (
                  <ul className="grid gap-2 text-sm sm:grid-cols-2">
                    {facts.map((fact) => (
                      <li key={fact} className="border-b border-border pb-2">
                        {fact}
                      </li>
                    ))}
                  </ul>
                )}
                {physical.amenities.length > 0 && (
                  <div>
                    <h4 className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                      {c("stay.amenities")}
                    </h4>
                    <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                      {physical.amenities.map((amenity) => (
                        <li key={amenity} className="rounded-full bg-secondary px-3 py-1.5">
                          {ui(amenity)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function RoomDetail() {
  const ui = useInterfaceCopy();
  const l = useListingCopy();
  const { roomId } = Route.useParams();
  const c = useCopy();
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useStore();
  const room = data.rooms.find((r) => r.id === roomId && r.active && !r.isTest);
  const preference = roomPreferenceCategory(roomId);
  const specification = listedRoom(roomId);

  if (room && specification) {
    const gallery = room.images.filter((photo) => photo.url && !photo.isPlaceholder);
    const cover = gallery.find((photo) => photo.url === listingPhoto(specification.coverId));
    const ordered = cover ? [cover, ...gallery.filter((photo) => photo !== cover)] : gallery;
    const photos = ordered.length > 0 ? ordered : roomReferencePhotos(room.category);
    return (
      <PageShell>
        <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
          <Button asChild variant="link" className="px-0">
            <Link to="/rooms">← {c("stay.back")}</Link>
          </Button>
          <div className="mt-8 grid items-start gap-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <RoomPhotoGallery photos={photos} illustrative={ordered.length === 0} />
            </div>
            <div className="lg:sticky lg:top-28 lg:col-span-4">
              <p className="section-eyebrow">{l("name")}</p>
              <h1 className="mt-3 font-display text-4xl sm:text-5xl">
                {importedText(room.name, lang)}
              </h1>
              <p className="mt-5 text-copper">
                {l(
                  specification.beds === 1
                    ? "oneBed"
                    : specification.beds === 2
                      ? "twoBeds"
                      : "threeBeds",
                )}
              </p>
              {specification.areaM2 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {l("area")} · {specification.areaM2} m²
                </p>
              ) : null}
              {importedText(room.description, lang) && (
                <p className="mt-6 leading-relaxed text-muted-foreground">
                  {importedText(room.description, lang)}
                </p>
              )}
              {room.amenities.length > 0 && (
                <>
                  <h2 className="mt-8 border-t border-border pt-5 text-lg font-medium">
                    {c("stay.amenities")}
                  </h2>
                  <ul className="mt-4 space-y-3 text-sm">
                    {room.amenities.map((amenity) => (
                      <li key={amenity} className="border-b border-border pb-3">
                        {importedText({ en: amenity }, lang) || ui(amenity)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {specification.key.startsWith("deluxe") && (
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                  {l("capacityNote")}
                </p>
              )}
              <Button
                asChild
                variant="hospitality"
                className="mt-6 h-auto min-h-14 w-full whitespace-normal py-4 text-base"
              >
                <Link to="/book">{c("nav.enquire")}</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="mt-3 h-auto min-h-11 w-full whitespace-normal py-2.5"
              >
                <Link to="/contact">{c("nav.contact")}</Link>
              </Button>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{l("ratesNote")}</p>
            </div>
          </div>
          <PhysicalRoomsSection rooms={room.physicalRooms ?? []} />
        </div>
      </PageShell>
    );
  }

  if (!room && preference) {
    return (
      <PageShell>
        <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
          <Link to="/rooms" className="text-sm text-muted-foreground hover:text-copper">
            ← {c("stay.back")}
          </Link>
          <div className="mt-8 grid items-start gap-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <RoomPhotoGallery photos={roomReferencePhotos(preference)} illustrative />
            </div>
            <div className="lg:sticky lg:top-28 lg:col-span-4">
              <p className="section-eyebrow">{c("home.stayEyebrow")}</p>
              <h1 className="mt-3 font-display text-4xl sm:text-5xl">{c(`room.${preference}`)}</h1>
              <p className="mt-6 leading-relaxed text-muted-foreground">
                {c("room.preferenceNote")}
              </p>
              <RoomTypeAvailability
                capacity={preference === "single" ? 1 : preference === "double" ? 2 : 3}
              />
            </div>
          </div>
        </div>
      </PageShell>
    );
  }
  if (!room) {
    return (
      <PageShell>
        <div className="mx-auto max-w-3xl px-5 py-32 text-center">
          <h1 className="font-display text-4xl">{c("stay.notFound")}</h1>
          <Link
            to="/rooms"
            className="mt-8 inline-block border-b border-copper pb-1 text-sm uppercase tracking-[0.16em]"
          >
            {c("stay.back")}
          </Link>
        </div>
      </PageShell>
    );
  }
  const imgs = room.images.filter((i) => i.url && !i.isPlaceholder);
  const photos = imgs.length > 0 ? imgs : roomReferencePhotos(room.category);

  return (
    <PageShell>
      <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
        <Link
          to="/rooms"
          className="text-xs uppercase tracking-[0.16em] text-muted-foreground hover:text-copper"
        >
          ← {c("stay.back")}
        </Link>
        <div className="mt-8 grid gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <RoomPhotoGallery key={room.id} photos={photos} illustrative={imgs.length === 0} />
          </div>
          <div className="lg:col-span-5">
            <p className="text-sm text-copper">
              {c(`room.${room.category}`)} · {c("stay.sleeps")} {room.capacity}
            </p>
            <h1 className="mt-3 font-display text-5xl">
              {pick(room.name, lang) || c(`room.${room.category}`)}
            </h1>
            <DiscountBadge
              category={room}
              originalNightlyMinor={
                room.baseRateUSD > 0 ? Math.round(room.baseRateUSD * 100) : undefined
              }
              showPrices={false}
              className="mt-4"
            />
            {pick(room.description, lang) && (
              <p className="mt-6 text-lg leading-relaxed text-foreground/80">
                {pick(room.description, lang)}
              </p>
            )}
            {room.amenities.length > 0 && (
              <>
                <h2 className="mt-10 text-xs uppercase tracking-[0.24em] text-muted-foreground">
                  {c("stay.amenities")}
                </h2>
                <ul className="mt-4 grid grid-cols-2 gap-2 text-sm">
                  {room.amenities.map((a) => (
                    <li key={a} className="border-b border-border py-2">
                      {ui(a)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {room.baseRateUSD > 0 && (
              <div className="mt-10">
                <p>
                  <span className="text-muted-foreground">{c("stay.from")} </span>
                  <bdi className="font-display text-3xl">
                    {formatMoney(
                      headlineNightlyRateMinor(
                        room as unknown as RoomCategory,
                        Math.round(room.baseRateUSD * 100),
                      ) / 100,
                      lang,
                    )}
                  </bdi>
                  <span className="text-muted-foreground"> {c("stay.perNight")}</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{c("stay.rateNote")}</p>
                {(room.depositPercent ?? 0) > 0 && (
                  <p className="mt-3 inline-flex rounded-full bg-copper/10 px-3 py-1.5 text-sm font-medium text-copper">
                    {bc("bk.rate.roomDeposit")}: {room.depositPercent}%
                  </p>
                )}
              </div>
            )}
            <RoomAvailabilityCalendar categoryId={room.id} />
            <Button asChild variant="hospitality" className="mt-6 h-14 w-full text-base">
              <Link to="/book" search={{ roomId: room.id }}>
                {c("stay.request")}
              </Link>
            </Button>
          </div>
        </div>
        <PhysicalRoomsSection rooms={room.physicalRooms ?? []} />
      </div>
    </PageShell>
  );
}
