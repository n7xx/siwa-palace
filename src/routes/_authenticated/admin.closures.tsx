import { createFileRoute } from "@tanstack/react-router";
import { brandImageMetadata } from "@/lib/social-metadata";
import { InventoryPage } from "./admin.inventory";

export const Route = createFileRoute("/_authenticated/admin/closures")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Room closures — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Close and reopen rooms in the Siwa Palace owner workspace.",
      },
      { property: "og:title", content: "Room closures — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Close and reopen rooms in the Siwa Palace owner workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ClosuresPage,
});

function ClosuresPage() {
  return <InventoryPage mode="closures" />;
}
