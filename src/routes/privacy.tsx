import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";

export const Route = createFileRoute("/privacy")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/privacy", headLang(ctx?.match ?? {})).meta,
      { title: "Privacy Policy | Siwa Palace Ecolodges Houses" },
      {
        name: "description",
        content:
          "How Siwa Palace Ecolodges Houses handles account, booking, and contact information shared through siwapalace.com.",
      },
      ...pageSocialMetadata(
        "Privacy Policy",
        "How Siwa Palace Ecolodges Houses handles account, booking, and contact information shared through siwapalace.com.",
      ),
    ],
    links: canonicalMetadata("/privacy", headLang(ctx?.match ?? {})).links,
    scripts: [breadcrumbJsonLd("/privacy", "Privacy Policy")],
  }),
  component: () => <LegalPage kind="privacy" />,
});
