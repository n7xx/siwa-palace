import { useInterfaceCopy } from "@/lib/interface-copy";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { Room } from "@/lib/types";
import { langSearch } from "@/lib/lang-search";
import { useI18n, pick } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import { useCopy } from "@/lib/site-copy";
import { PlaceholderImage } from "./PlaceholderImage";
import { Button } from "@/components/ui/button";
import { RoomPriceSummary } from "./RoomPriceSummary";

export function RoomCard({ room }: { room: Room }) {
  const ui = useInterfaceCopy();
  const { lang } = useI18n();
  const c = useCopy();
  const { data } = useStore();
  const img = room.images.find((i) => i.url && !i.isPlaceholder);
  return (
    <article className="room-card flex flex-col">
      <Link
        to="/rooms/$roomId"
        params={{ roomId: room.id }}
        search={langSearch(lang)}
        className="group relative block overflow-hidden"
      >
        {img ? (
          <img
            src={img.url}
            sizes="(max-width: 768px) 100vw, 33vw"
            alt={pick(room.name, lang) || c(`room.${room.category}`)}
            loading="lazy"
            className="aspect-[4/3] w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <PlaceholderImage className="aspect-[4/3] w-full" />
        )}
      </Link>
      <div className="flex flex-1 flex-col p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-copper">
          {c(`room.${room.category}`)}
        </p>
        <h3 className="mt-3 font-display text-3xl">
          <Link to="/rooms/$roomId" params={{ roomId: room.id }} search={langSearch(lang)}>
            {pick(room.name, lang) || c(`room.${room.category}`)}
          </Link>
        </h3>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          {(room.minCapacity ?? 1) === room.capacity
            ? lang === "ar"
              ? "يتسع لضيف واحد"
              : "Sleeps 1 guest"
            : `${c("stay.sleeps")} ${room.minCapacity ?? 1}–${room.capacity}`}
          {room.physicalRooms?.[0]?.beds ? (
            <>
              <span aria-hidden className="mx-2 text-copper">
                ·
              </span>
              {room.physicalRooms?.[0]?.beds}
            </>
          ) : null}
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
              {room.amenities.slice(0, 3).map((a) => (
                <li key={a} className="flex items-start gap-2">
                  <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-copper" />
                  {ui(a)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-auto pt-6">
          <RoomPriceSummary room={room} />
          <Button asChild variant="hospitality" className="h-14 w-full rounded-full text-base">
            <Link
              to="/book"
              search={(prev: Record<string, unknown>) => ({
                ...langSearch(lang)(prev),
                roomId: room.id,
              })}
              aria-label={`${c("stay.request")}: ${pick(room.name, lang) || c(`room.${room.category}`)}`}
            >
              {c("stay.request")} <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
          <Button asChild variant="link" className="mt-2 w-full">
            <Link
              to="/rooms/$roomId"
              params={{ roomId: room.id }}
              search={langSearch(lang)}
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
