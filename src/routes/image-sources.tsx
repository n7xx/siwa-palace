import {
  brandImageMetadata,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { DEST_LIST } from "@/lib/editorial-media";
import { ROOM_REFERENCES } from "@/lib/room-reference-media";

export const Route = createFileRoute("/image-sources")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/image-sources").meta,
      { title: "Image sources — Siwa Palace" },
      {
        name: "description",
        content:
          "Photographers, licences and source pages for the illustrative Siwa Oasis and room reference images used on siwapalace.com.",
      },
      ...pageSocialMetadata(
        "Image sources — Siwa Palace",
        "Photographers, licences and source pages for illustrative images on siwapalace.com.",
      ),
    ],
    links: canonicalMetadata("/image-sources").links,
    scripts: [breadcrumbJsonLd("/image-sources", "Image sources")],
  }),
  component: ImageSourcesPage,
});

function CreditList({ items }: { items: { id: string; credit: string; source?: string }[] }) {
  const credits = items;
  return (
    <ul className="mt-4 divide-y divide-border border-y border-border">
      {credits.map((item) => (
        <li key={item.id} className="flex flex-wrap items-baseline gap-x-3 py-3 text-sm">
          <span>{item.credit}</span>
          {item.source && (
            <a
              href={item.source}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline-offset-4 hover:underline"
            >
              {new URL(item.source).hostname.replace(/^www\./, "")}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function ImageSourcesPage() {
  const c = useCopy();
  const ui = useInterfaceCopy();
  return (
    <PageShell>
      <PageIntro title={c("footer.imageSources")} lead={c("footer.imagery")} />
      <section className="mx-auto max-w-4xl px-5 pb-20 lg:px-8">
        <h2 className="font-display text-3xl">{c("gal.oasis")}</h2>
        <CreditList items={DEST_LIST} />
        <h2 className="mt-12 font-display text-3xl">{c("nav.stay")}</h2>
        <p className="mt-3 text-sm text-muted-foreground">{c("room.photoNote")}</p>
        <CreditList items={ROOM_REFERENCES} />
        <p className="mt-8 text-xs leading-relaxed text-muted-foreground">
          {ui("Images are resized and converted to WebP.")}
        </p>
      </section>
    </PageShell>
  );
}
