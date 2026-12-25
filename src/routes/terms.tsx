import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";

export const Route = createFileRoute("/terms")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/terms", headLang(ctx?.match ?? {})).meta,
      { title: "Terms of Stay | Siwa Palace Ecolodges Houses" },
      {
        name: "description",
        content:
          "Terms for reservations, confirmation, payment and cancellation for a stay at Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt.",
      },
      ...pageSocialMetadata(
        "Terms of Stay",
        "Terms for reservations, confirmation, payment and cancellation for a stay at Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt.",
      ),
    ],
    links: canonicalMetadata("/terms", headLang(ctx?.match ?? {})).links,
    scripts: [breadcrumbJsonLd("/terms", "Terms of Stay")],
  }),
  component: () => <LegalPage kind="terms" />,
});
