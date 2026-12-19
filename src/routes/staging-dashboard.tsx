import { createFileRoute, notFound } from "@tanstack/react-router";
import { PageShell } from "@/components/SiteChrome";
import { StagingDashboardLogin } from "@/components/StagingDashboardLogin";
import { explicitReturnPath } from "@/lib/auth-rules";

// Staging-only internal sign-in, kept off the guest /auth page. The
// build-time gate below is inlined by Vite: in a production build the
// staging strings and form are dead-code eliminated, client navigation
// lands on the styled 404, and the web server independently answers a
// real 404 outside APP_ENV=staging (src/server.ts). In staging the
// private staging gate protects this page before it renders.
const isStagingBuild =
  import.meta.env.VITE_APP_ENV === "staging" ||
  import.meta.env.VITE_SITE_URL === "https://staging.siwapalace.com";

export const Route = createFileRoute("/staging-dashboard")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => {
    const next = explicitReturnPath(search["next"]);
    return next ? { next } : {};
  },
  beforeLoad: () => {
    if (!isStagingBuild) throw notFound();
  },
  head: () => ({
    meta: [
      {
        title: isStagingBuild ? "Staging dashboard sign-in — Siwa Palace" : "Siwa Palace",
      },
      {
        name: "description",
        content: isStagingBuild
          ? "Internal staging dashboard sign-in for Siwa Palace staff."
          : "Siwa Palace",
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
