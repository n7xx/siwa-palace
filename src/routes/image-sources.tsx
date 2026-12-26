import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { KershefFigure } from "@/components/Editorial";

export const Route = createFileRoute("/image-sources")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/image-sources", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "مصادر الصور | سيوة بالاس"
            : "Image sources — Siwa Palace",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "صور الفندق على siwapalace.com من اختيار المالك، وصور تراث سيوة المرخصة منسوبة لمصادرها هنا."
            : "Property photography on siwapalace.com is owner-curated media. Licensed Siwa heritage photography is credited here.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar"
          ? "مصادر الصور | سيوة بالاس"
          : "Image sources — Siwa Palace",
        headLang(ctx?.match ?? {}) === "ar"
          ? "صور فندق من اختيار المالك وصور تراث سيوة منسوبة لمصادرها."
          : "Owner-curated property photography and credited Siwa heritage photography.",
      ),
    ],
    links: canonicalMetadata("/image-sources", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd(
        "/image-sources",
        headLang(ctx?.match ?? {}) === "ar" ? "مصادر الصور" : "Image sources",
      ),
    ],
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
        <div className="mt-10 max-w-md">
          <KershefFigure caption={c("home.storyPhotoCaption")} />
          <a
            href="https://commons.wikimedia.org/wiki/File:Shali_Fortress001.jpg"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-copper underline-offset-4 hover:underline"
          >
            Wikimedia Commons: Shali Fortress001.jpg
          </a>
        </div>
      </section>
    </PageShell>
  );
}
