import {
  brandImageMetadata,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/terms").meta,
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
    links: canonicalMetadata("/terms").links,
    scripts: [breadcrumbJsonLd("/terms", "Terms of Stay")],
  }),
  component: () => <LegalPage kind="terms" />,
});
