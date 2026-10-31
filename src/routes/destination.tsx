import { PropertyFactsBar } from "@/components/BookingProperty";
import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { DestFigure } from "@/components/Editorial";
import { useCopy, type CopyKey } from "@/lib/site-copy";
import { Button } from "@/components/ui/button";
import { Compass, ArrowUpRight, MapPin, Sun, Backpack, HeartHandshake } from "lucide-react";
import { DEST } from "@/lib/editorial-media";

export const Route = createFileRoute("/destination")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Siwa Oasis — Destination guide | Siwa Palace" },
      { name: "description", content: "Shali Fortress, the Oracle of Amun, salt lakes, Cleopatra's Spring and the Great Sand Sea — plus practical advice for visiting Siwa Oasis." },
      { property: "og:title", content: "Siwa Oasis — Destination guide" },
      { property: "og:description", content: "What to see in Siwa Oasis and how to plan your journey." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DestinationPage,
});

const PLACES: { k: CopyKey; b: CopyKey; img?: keyof typeof DEST }[] = [
  { k: "place.shali", b: "place.shaliBody", img: "shali" },
  { k: "place.oracle", b: "place.oracleBody" },
  { k: "place.salt", b: "place.saltBody", img: "salt" },
  { k: "place.spring", b: "place.springBody", img: "spring" },
  { k: "place.mawta", b: "place.mawtaBody" },
  { k: "place.dunes", b: "place.dunesBody", img: "dunes" },
];

function DestinationPage() {
  const c = useCopy();
  const withImg = PLACES.filter((p) => p.img);
  const textOnly = PLACES.filter((p) => !p.img);
  return (
    <PageShell overlay>
      <PageIntro eyebrow={c("home.destEyebrow")} title={c("nav.destination")} lead={c("home.introBody")} image={{ src: DEST.hero.src, alt: c("img.hero") }} />
      <p className="bg-secondary px-5 py-3 text-center text-xs text-muted-foreground">{c("gal.illustrative")}</p>
      <PropertyFactsBar />
      <nav className="mx-auto flex max-w-7xl flex-wrap gap-3 px-5 pt-10 lg:px-8" aria-label={c("home.destTitle")}>{PLACES.map(p => <Button asChild key={p.k} variant="outline"><a href={`#${p.k}`}>{c(p.k)}</a></Button>)}<Button asChild variant="hospitality"><a href="#practical">{c("prac.title")}</a></Button></nav>
      <section className="mx-auto max-w-7xl space-y-24 px-5 py-24 lg:px-8">
        {withImg.map((p, i) => p.img ? (
          <article id={p.k} key={p.k} className="grid items-center gap-10 md:grid-cols-12">
            <DestFigure img={DEST[p.img]} ratio="aspect-[16/11]" className={`md:col-span-7 ${i % 2 ? "md:order-2" : ""}`} />
            <div className={`md:col-span-4 ${i % 2 ? "md:col-start-2" : "md:col-start-9"}`}>
              <p className="font-display text-5xl text-copper">0{i + 1}</p>
              <h2 className="mt-3 font-display text-4xl">{c(p.k)}</h2>
              <p className="mt-4 text-lg text-foreground/80">{c(p.b)}</p>
            </div>
          </article>
        ) : null)}
        <div className="grid gap-10 border-t border-border pt-16 md:grid-cols-2">
          {textOnly.map((p) => (
            <article id={p.k} key={p.k}><Compass className="mb-4 text-copper" aria-hidden /><h2 className="font-display text-3xl">{c(p.k)}</h2><p className="mt-3 text-foreground/80">{c(p.b)}</p></article>
          ))}
        </div>
      </section>

      <section id="practical" className="scroll-mt-24 bg-secondary">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 md:grid-cols-12 lg:px-8">
          <div className="md:col-span-4">
            <h2 className="font-display text-4xl md:text-5xl">{c("prac.title")}</h2>
            <p className="mt-5 text-foreground/80">{c("prac.lead")}</p>
            <DestFigure img={DEST.palms} ratio="aspect-[3/4]" className="mt-10 hidden md:block" />
          </div>
          <div className="space-y-10 md:col-span-7 md:col-start-6">
            {(["arrive", "season", "culture", "pack"] as const).map((k) => (
              <div key={k} className="border-t border-copper/40 pt-6">
                <div className="mb-4 text-primary">{k === "arrive" ? <MapPin aria-hidden /> : k === "season" ? <Sun aria-hidden /> : k === "pack" ? <Backpack aria-hidden /> : <HeartHandshake aria-hidden />}</div><h3 className="font-display text-2xl">{c(`prac.${k}` as CopyKey)}</h3>
                <p className="mt-3 text-lg leading-relaxed text-foreground/80">{c(`prac.${k}Body` as CopyKey)}</p>
              </div>
            ))}
            <div className="border-t border-copper pt-6"><h3 className="font-display text-2xl">{c("dest.safety")}</h3><p className="mt-3 text-lg leading-relaxed text-muted-foreground">{c("dest.safetyBody")}</p></div><Button asChild variant="hospitality" className="h-12"><Link to="/book">{c("nav.enquire")}<ArrowUpRight aria-hidden /></Link></Button>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
