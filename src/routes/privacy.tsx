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
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "سياسة الخصوصية | سيوة بالاس"
            : "Privacy Policy | Siwa Palace Ecolodges Houses",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "إزاي سيوة بالاس بيتعامل مع معلومات الحساب والحجز والتواصل اللي بتتشارك من خلال siwapalace.com."
            : "How Siwa Palace Ecolodges Houses handles account, booking, and contact information shared through siwapalace.com.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar" ? "سياسة الخصوصية" : "Privacy Policy",
        headLang(ctx?.match ?? {}) === "ar"
          ? "إزاي سيوة بالاس بيتعامل مع معلومات الحساب والحجز والتواصل."
          : "How Siwa Palace Ecolodges Houses handles account, booking, and contact information shared through siwapalace.com.",
      ),
    ],
    links: canonicalMetadata("/privacy", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd(
        "/privacy",
        headLang(ctx?.match ?? {}) === "ar" ? "سياسة الخصوصية" : "Privacy Policy",
      ),
    ],
  }),
  component: () => <LegalPage kind="privacy" />,
});
