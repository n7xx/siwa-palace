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
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "شروط الإقامة | سيوة بالاس"
            : "Terms of Stay | Siwa Palace Ecolodges Houses",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "شروط الحجز والتأكيد والدفع والإلغاء للإقامة في سيوة بالاس بواحة سيوة، مصر."
            : "Terms for reservations, confirmation, payment and cancellation for a stay at Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar" ? "شروط الإقامة" : "Terms of Stay",
        headLang(ctx?.match ?? {}) === "ar"
          ? "شروط الحجز والتأكيد والدفع والإلغاء في سيوة بالاس."
          : "Terms for reservations, confirmation, payment and cancellation for a stay at Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt.",
      ),
    ],
    links: canonicalMetadata("/terms", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd(
        "/terms",
        headLang(ctx?.match ?? {}) === "ar" ? "شروط الإقامة" : "Terms of Stay",
      ),
    ],
  }),
  component: () => <LegalPage kind="terms" />,
});
