import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
  roomTypeJsonLd,
} from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute, Link } from "@tanstack/react-router";
import { langSearch, PageShell } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { useI18n, pick } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { RoomPhotoGallery } from "@/components/RoomPhotoGallery";
import { RoomPriceSummary } from "@/components/RoomPriceSummary";
import { HotelFactsSection } from "@/components/HotelFactsSection";
import type { PhysicalRoomDetails } from "@/lib/types";
import { roomPreferenceCategory } from "@/lib/room-reference-media";
import { factsText, ROOM_TYPE_FACTS } from "@/lib/seo-facts";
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
  head: ({ params, match } = { params: { roomId: "" }, match: undefined } as never) => {
    const lang = headLang(match ?? {});
    const preference = roomPreferenceCategory(params.roomId);
    const roomFact = preference
      ? ROOM_TYPE_FACTS.find((entry) => entry.slug === preference)
      : undefined;
    const listed = listedRoom(params.roomId);
    const roomName = roomFact
      ? lang === "ar"
        ? roomFact.nameAr
        : roomFact.nameEn
      : listed
        ? listingRecord(listed.key)[lang as "en" | "ar"] || listingRecord(listed.key).en
        : lang === "ar"
          ? "غرفة"
          : "Room";
    const title =
      lang === "ar"
        ? `${roomName} في سيوة بالاس | واحة سيوة، مصر`
        : `${roomName} at Siwa Palace | Siwa Oasis, Egypt`;
    const description = roomFact
      ? factsText(lang).roomLine(roomFact)
      : listed
        ? listingRecord(listed.description)[lang as "en" | "ar"] ||
          listingRecord(listed.description).en
        : lang === "ar"
          ? "تفاصيل الغرفة في سيوة بالاس. تأكد من التوفر والأسعار مع الفندق."
          : "Room details at Siwa Palace. Confirm availability and rates with the hotel.";
    const roomSchema = roomFact ? roomTypeJsonLd(roomFact.slug) : null;
    return {
      meta: [
        ...brandImageMetadata(lang),
        ...canonicalMetadata(`/rooms/${params.roomId}`, lang).meta,
        // Physical-room UUID pages are thin duplicates of their room
        // type; only the type pages are indexable.
        ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.roomId)
          ? [{ name: "robots", content: "noindex, follow" }]
          : []),
        { title },
        { name: "description", content: description },
        ...pageSocialMetadata(title, description),
      ],
      links: canonicalMetadata(`/rooms/${params.roomId}`, lang).links,
      scripts: [
        breadcrumbJsonLd(`/rooms/${params.roomId}`, roomName, {
          path: "/rooms",
          name: lang === "ar" ? "الغرف" : "Rooms",
        }),
        ...(roomSchema ? [roomSchema] : []),
      ],
    };
  },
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
  const { lang } = useI18n();
  const { data } = useStore();
  const room = data.rooms.find((r) => r.id === roomId && r.active && !r.isTest);
  const preference = roomPreferenceCategory(roomId);
  const specification = listedRoom(roomId);

  if (room && specification) {
    const gallery = room.images.filter((photo) => photo.url && !photo.isPlaceholder);
    const cover = gallery.find((photo) => photo.url === listingPhoto(specification.coverId));
    const ordered = cover ? [cover, ...gallery.filter((photo) => photo !== cover)] : gallery;
    const photos = ordered;
    return (
      <PageShell footerBookingCta={false}>
        <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
          <Button asChild variant="link" className="px-0">
            <Link to="/rooms" search={langSearch(lang)}>
              <span aria-hidden className="inline-block rtl:-scale-x-100">
                ←
              </span>{" "}
              {c("stay.back")}
            </Link>
          </Button>
          <div className="mt-8 grid items-start gap-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <RoomPhotoGallery photos={photos} />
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
              <div className="mt-6">
                <RoomPriceSummary room={room} variant="detail" />
              </div>
              <Button
                asChild
                variant="hospitality"
                className="mt-6 h-auto min-h-14 w-full whitespace-normal py-4 text-base"
              >
                <Link
                  to="/book"
                  search={(prev: Record<string, unknown>) => ({
                    ...langSearch(lang)(prev),
                    roomId: room.id,
                    guests: room.minCapacity ?? 1,
                  })}
                >
                  {c("nav.enquire")}
                </Link>
              </Button>
              <Button
                asChild
                variant="link"
                className="mt-2 h-auto min-h-11 w-full whitespace-normal py-2.5"
              >
                <Link to="/contact" search={langSearch(lang)}>
                  {c("nav.contact")}
                </Link>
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
      <PageShell footerBookingCta={false}>
        <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
          <Link
            to="/rooms"
            search={langSearch(lang)}
            className="text-sm text-muted-foreground hover:text-copper"
          >
            <span aria-hidden className="inline-block rtl:-scale-x-100">
              ←
            </span>{" "}
            {c("stay.back")}
          </Link>
          <div className="mt-8 grid items-start gap-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <RoomPhotoGallery photos={[]} />
            </div>
            <div className="lg:sticky lg:top-28 lg:col-span-4">
              <p className="section-eyebrow">{c("home.stayEyebrow")}</p>
              <h1 className="mt-3 font-display text-4xl sm:text-5xl">{c(`room.${preference}`)}</h1>
              <p className="mt-6 leading-relaxed text-muted-foreground">
                {c("room.preferenceNote")}
              </p>
            </div>
          </div>
          <div className="mx-auto mt-12 max-w-3xl">
            <RoomTypeAvailability
              capacity={preference === "single" ? 1 : preference === "double" ? 2 : 3}
            />
          </div>
        </div>
        <HotelFactsSection />
      </PageShell>
    );
  }
  if (!room) {
    return (
      <PageShell footerBookingCta={false}>
        <div className="mx-auto max-w-3xl px-5 py-32 text-center">
          <h1 className="font-display text-4xl">{c("stay.notFound")}</h1>
          <Link
            to="/rooms"
            search={langSearch(lang)}
            className="mt-8 inline-block border-b border-copper pb-1 text-sm uppercase tracking-[0.16em]"
          >
            {c("stay.back")}
          </Link>
        </div>
      </PageShell>
    );
  }
  const imgs = room.images.filter((i) => i.url && !i.isPlaceholder);
  const photos = imgs;

  return (
    <PageShell footerBookingCta={false}>
      <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
        <Link
          to="/rooms"
          search={langSearch(lang)}
          className="text-xs uppercase tracking-[0.16em] text-muted-foreground hover:text-copper"
        >
          <span aria-hidden className="inline-block rtl:-scale-x-100">
            ←
          </span>{" "}
          {c("stay.back")}
        </Link>
        <div className="mt-8 grid items-start gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:sticky lg:top-32 lg:col-span-7">
            <RoomPhotoGallery key={room.id} photos={photos} />
          </div>
          <div className="lg:col-span-5">
            <p className="text-sm text-copper">
              {c(`room.${room.category}`)} · {c("stay.sleeps")} {room.capacity}
            </p>
            <h1 className="mt-3 font-display text-5xl">
              {pick(room.name, lang) || c(`room.${room.category}`)}
            </h1>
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
            <div className="mt-10">
              <RoomPriceSummary room={room} variant="detail" />
            </div>
            <p className="mt-6 text-center text-sm text-muted-foreground">
              {lang === "ar"
                ? "أو ابعت طلب إقامة من غير ما تختار تواريخ دلوقتي"
                : "Or send a stay request without choosing dates now"}
            </p>
            <Button asChild variant="outline" className="mt-3 h-12 w-full text-base">
              <Link
                to="/book"
                search={(prev: Record<string, unknown>) => ({
                  ...langSearch(lang)(prev),
                  roomId: room.id,
                })}
              >
                {c("stay.request")}
              </Link>
            </Button>
          </div>
        </div>
        <div className="mx-auto mt-12 max-w-3xl">
          <RoomAvailabilityCalendar categoryId={room.id} />
        </div>
        <PhysicalRoomsSection rooms={room.physicalRooms ?? []} />
      </div>
    </PageShell>
  );
}
