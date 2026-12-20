import { useEffect, useState } from "react";
import { MapPin, Star } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const MAPS_URL =
  "https://www.google.com/maps/place/Siwa+Palace+Eco-Lodge/data=!4m2!3m1!1s0x147aaf53148b9f4f:0xc69436dcbecbc615";
const REVIEW_URL = "https://g.page/r/CRXGy77cNpTGEBM/review";
const EMBED_URL =
  "https://www.google.com/maps?q=Siwa+Palace+Eco-Lodge,+El-Shahayem+Street,+Siwa+Oasis,+Egypt&z=16&output=embed";

/** Real Google reviews for Siwa Palace Eco-Lodge, checked 20 Dec 2026. */
const REVIEWS = [
  {
    name: "Mona",
    text: "مكان هادئ وجميل، المقابلة والسرفيس فوق الممتازة. تجربة بإذن الله تتكرر كتير، والمرة الجاية أكون أنا والعائلة. شكرا ليكوا جميعا.",
  },
  {
    name: "Magd",
    text: "مكان جميل، هدوء وراحة نفسية في المكان وخدمة ممتازة من العاملين، والاستقبال فوق الممتاز من أشرف وحسام وأحمد وعبدالله. شكرا ليكم.",
  },
  {
    name: "Hossam",
    text: "الفندق جميل جدا والاستقبال غاية الروعة، وأشرف مدير الفندق من الشخصيات المحترمة، والاستف رائع وراقي جدا.",
  },
  {
    name: "capten",
    text: "خدمة مميزة وغرف جميلة ومكان مميز قريب من المدينة، استقبال مميز جدا.",
  },
  {
    name: "Hima",
    text: "One of the best places you can stay, with the most generous and kind hosts you could ask for. The room was super clean, and everything here is top quality.",
  },
];

function Stars() {
  return (
    <span className="flex gap-0.5 text-amber-500" aria-label="5 out of 5 stars">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star key={i} size={16} fill="currentColor" aria-hidden />
      ))}
    </span>
  );
}

type LiveReviews = {
  rating: number;
  reviewCount: number;
  reviews: { name: string; rating: number; text: string }[];
};

export function GoogleReviews() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const [live, setLive] = useState<LiveReviews | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/public/google-reviews")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: LiveReviews | null) => {
        if (!cancelled && data && data.reviews.length > 0) setLive(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const rating = live?.rating ?? 4.9;
  const reviewCount = live?.reviewCount ?? 234;
  const reviews = live?.reviews ?? REVIEWS;
  return (
    <section className="border-y border-border bg-background py-20 lg:py-24">
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <p className="section-eyebrow">{ar ? "تقييمات Google" : "Google reviews"}</p>
        <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          <h2 className="font-display text-4xl font-medium sm:text-5xl">
            {ar ? "ضيوفنا بيقولوا إيه" : "What our guests say"}
          </h2>
          <p className="flex items-center gap-2 pb-1 text-sm text-muted-foreground">
            <Stars />
            <strong className="text-base text-foreground">{rating.toFixed(1)}</strong>
            {ar ? `من ${reviewCount} تقييم على Google` : `from ${reviewCount} reviews on Google`}
          </p>
        </div>

        <div className="mt-10 flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth pb-4 [-ms-overflow-style:none] [scrollbar-width:thin]">
          {reviews.map((review) => (
            <figure
              key={review.name}
              className="relative flex w-[85%] shrink-0 snap-start flex-col overflow-hidden rounded-[1.75rem] border border-copper/30 bg-[linear-gradient(160deg,var(--card),color-mix(in_oklch,var(--sand)_28%,var(--card)))] p-6 shadow-[0_18px_40px_-18px_rgba(120,72,20,0.45)] sm:w-[420px]"
            >
              <span
                aria-hidden
                className="pointer-events-none absolute -top-3 end-4 font-display text-7xl leading-none text-copper/20"
              >
                ”
              </span>
              <Stars />
              <blockquote className="mt-4 flex-1 text-sm leading-relaxed text-muted-foreground">
                {review.text}
              </blockquote>
              <figcaption className="mt-5 flex items-center gap-3 text-sm font-semibold">
                <span
                  aria-hidden
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-copper font-display text-lg text-white"
                >
                  {review.name.charAt(0).toUpperCase()}
                </span>
                <span>
                  {review.name}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {ar ? "تقييم على Google" : "Review on Google"}
                  </span>
                </span>
              </figcaption>
            </figure>
          ))}
        </div>

        <div className="mt-12 grid overflow-hidden rounded-[2rem] border border-border shadow-xl lg:grid-cols-5">
          <div className="flex flex-col justify-center gap-3 bg-ink p-8 text-ink-foreground lg:col-span-2">
            <p className="flex items-center gap-2 font-display text-2xl">
              <MapPin className="text-copper" aria-hidden />
              Siwa Palace Eco-Lodge
            </p>
            <p className="text-sm leading-relaxed text-ink-foreground/80">
              {ar
                ? "شارع الشحايم، واحة سيوة، محافظة مطروح 51714، مصر"
                : "El-Shahayem Street, Siwa Oasis, Matrouh Governorate 51714, Egypt"}
            </p>
            <div className="mt-2 flex flex-wrap gap-4 text-sm font-semibold">
              <a
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-sand px-5 py-2.5 text-ink shadow-lg transition hover:brightness-110"
                href={MAPS_URL}
                target="_blank"
                rel="noreferrer"
              >
                {ar ? "افتح في خرائط Google" : "Open in Google Maps"}
              </a>
              <a
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-sand/60 px-5 py-2.5 text-sand transition hover:bg-sand/10"
                href={REVIEW_URL}
                target="_blank"
                rel="noreferrer"
              >
                {ar ? "اكتب تقييمك" : "Write a review"}
              </a>
            </div>
          </div>
          <iframe
            title={ar ? "خريطة موقع سيوة بالاس" : "Map of Siwa Palace location"}
            src={EMBED_URL}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="h-96 w-full border-0 lg:col-span-3 lg:h-full lg:min-h-[420px]"
          />
        </div>
      </div>
    </section>
  );
}
