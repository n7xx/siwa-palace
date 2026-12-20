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

export const Route = createFileRoute("/image-sources")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/image-sources").meta,
      { title: "Image sources — Siwa Palace" },
      {
        name: "description",
        content:
          "Photography on siwapalace.com is owner-curated media of Siwa Palace and Siwa Oasis.",
      },
      ...pageSocialMetadata(
        "Image sources — Siwa Palace",
        "Owner-curated photography of Siwa Palace and Siwa Oasis.",
      ),
    ],
    links: canonicalMetadata("/image-sources").links,
    scripts: [breadcrumbJsonLd("/image-sources", "Image sources")],
  }),
  component: ImageSourcesPage,
});

function ImageSourcesPage() {
  const c = useCopy();
  const ui = useInterfaceCopy();
  return (
    <PageShell>
      <PageIntro title={c("footer.imageSources")} lead={c("footer.imagery")} />
      <section className="mx-auto max-w-4xl px-5 pb-20 lg:px-8">
        <p className="text-sm leading-relaxed text-muted-foreground">{c("gal.lead")}</p>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          {ui("Images are resized and converted to WebP.")}
        </p>
      </section>
    </PageShell>
  );
}
