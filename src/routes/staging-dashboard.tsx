import { createFileRoute } from "@tanstack/react-router";
import { PageShell } from "@/components/SiteChrome";
import { StagingDashboardLogin } from "@/components/StagingDashboardLogin";
import { explicitReturnPath } from "@/lib/auth-rules";

export const Route = createFileRoute("/staging-dashboard")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => {
    const next = explicitReturnPath(search["next"]);
    return next ? { next } : {};
  },
  head: () => ({
    meta: [
      { title: "Staging dashboard sign-in — Siwa Palace" },
      {
        name: "description",
        content: "Internal staging dashboard sign-in for Siwa Palace staff.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: StagingDashboardPage,
});

function StagingDashboardPage() {
  const { next } = Route.useSearch();
  return (
    <PageShell footerBookingCta={false}>
      <StagingDashboardLogin {...(next ? { next } : {})} />
    </PageShell>
  );
}
