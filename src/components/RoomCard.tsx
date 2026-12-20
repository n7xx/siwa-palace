import { useInterfaceCopy } from "@/lib/interface-copy";
import { Link } from "@tanstack/react-router";
import { BedDouble, Users, Check, ArrowUpRight } from "lucide-react";
import type { Room } from "@/lib/types";
import { useI18n, pick } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import { formatMoney } from "@/lib/currency";
import { useCopy } from "@/lib/site-copy";
import { useBc } from "@/lib/booking/copy";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { Button } from "@/components/ui/button";
import { DiscountBadge } from "./DiscountBadge";
import { headlineNightlyRateMinor } from "@/lib/booking/engine";
import type { RoomCategory } from "@/lib/booking/types";

export function RoomCard({ room }: { room: Room }) {
  const ui = useInterfaceCopy();
  const { lang } = useI18n();
  const c = useCopy();
  const bc = useBc();
  const { data } = useStore();
  const img = room.images.find((i) => i.url && !i.isPlaceholder);
  const reference = roomReferencePhotos(room.category)[0];
  const originalNightlyMinor =
    room.baseRateUSD > 0 ? Math.round(room.baseRateUSD * 100) : undefined;
  const headlineNightlyMinor =
    originalNightlyMinor === undefined
      ? undefined
      : headlineNightlyRateMinor(room as unknown as RoomCategory, originalNightlyMinor);
  return (
    <article className="room-card flex flex-col">
      <Link
        to="/rooms/$roomId"
        params={{ roomId: room.id }}
        className="group relative block overflow-hidden"
      >
        <img
          src={img?.url ?? reference?.url}
          srcSet={img ? undefined : reference?.srcSet}
          sizes="(max-width: 768px) 100vw, 33vw"
          alt={pick(room.name, lang)}
          loading="lazy"
          className="aspect-[4/3] w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
        />
        {!img && (
          <span className="absolute bottom-3 left-3 right-3 rounded-md bg-background/95 px-3 py-2 text-xs">
            {c("room.photoBadge")}
          </span>
        )}
      </Link>
      <div className="flex flex-1 flex-col p-6">
        <p className="flex items-center gap-2 text-sm text-copper">
          <BedDouble size={18} aria-hidden />
          {c(`room.${room.category}`)}
        </p>
        <h3 className="mt-3 font-display text-3xl">
          <Link to="/rooms/$roomId" params={{ roomId: room.id }}>
            {pick(room.name, lang) || c(`room.${room.category}`)}
          </Link>
        </h3>
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <Users size={16} aria-hidden />
          {c("stay.sleeps")} {room.minCapacity ?? 1}–{room.capacity}
        </p>
        {pick(room.description, lang) && (
          <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-muted-foreground">
            {pick(room.description, lang)}
          </p>
        )}
        {room.amenities.length > 0 && (
          <div className="mt-5 border-t border-border pt-4">
            <h4 className="text-sm font-medium">{c("stay.amenities")}</h4>
            <ul className="mt-3 grid gap-2 text-sm">
              {room.amenities.map((a) => (
                <li key={a} className="flex items-start gap-2">
                  <Check size={15} className="mt-0.5 shrink-0 text-primary" aria-hidden />
                  {ui(a)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-auto pt-6">
          <DiscountBadge
            category={room}
            originalNightlyMinor={originalNightlyMinor}
            showPrices={false}
            className="mb-4 self-start"
          />
          {room.baseRateUSD > 0 ? (
            <p className="mb-4 text-sm">
              {c("stay.from")}{" "}
              <bdi className="font-display text-2xl">
                {formatMoney((headlineNightlyMinor ?? 0) / 100, lang)}
              </bdi>{" "}
              {c("stay.perNight")}
              {(room.perPersonRateUSD ?? 0) > 0 && (
                <span className="mt-1 block text-muted-foreground">
                  <bdi className="font-semibold text-foreground">
                    {formatMoney(room.perPersonRateUSD ?? 0, lang)}
                  </bdi>{" "}
                  {bc("bk.results.perPersonPerNight")}
                </span>
              )}
            </p>
          ) : null}
          {(room.depositPercent ?? 0) > 0 && (
            <p className="mb-4 inline-flex rounded-full bg-copper/10 px-3 py-1.5 text-sm font-medium text-copper">
              {bc("bk.rate.roomDeposit")}: {room.depositPercent}%
            </p>
          )}
          <Button asChild variant="hospitality" className="h-12 w-full">
            <Link
              to="/book"
              search={{ roomId: room.id }}
              aria-label={`${c("stay.request")}: ${pick(room.name, lang) || c(`room.${room.category}`)}`}
            >
              {c("stay.request")} <ArrowUpRight aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="link" className="mt-2 w-full">
            <Link
              to="/rooms/$roomId"
              params={{ roomId: room.id }}
              aria-label={`${c("stay.details")}: ${pick(room.name, lang) || c(`room.${room.category}`)}`}
            >
              {c("stay.details")}
            </Link>
          </Button>
        </div>
      </div>
    </article>
  );
}
