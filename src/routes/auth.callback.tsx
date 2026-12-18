import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageShell } from "@/components/SiteChrome";
import { Button } from "@/components/ui/button";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { postSignInPath, safeReturnPath, AUTH_RETURN_KEY } from "@/lib/auth-rules";
import { useStaffRole } from "@/lib/backend/roles";

export const Route = createFileRoute("/auth/callback")({
  validateSearch: (search: Record<string, unknown>): { next?: string; error?: string } => ({
    ...(typeof search["next"] === "string" ? { next: safeReturnPath(search["next"]) } : {}),
    // Provider failures land here with ?error= instead of a session.
    ...(typeof search["error"] === "string" ? { error: search["error"].slice(0, 80) } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Completing sign-in — Siwa Palace" },
      { name: "description", content: "Complete your secure Siwa Palace guest sign-in." },
      { property: "og:title", content: "Completing sign-in — Siwa Palace" },
      { property: "og:description", content: "Return to your Siwa Palace stay after signing in." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CallbackPage,
});
function CallbackPage() {
  const { next, error } = Route.useSearch();
  const { user, loading } = useGuestAuth();
  const role = useStaffRole();
  const ac = useGuestCopy();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(!!error);
  useEffect(() => {
    if (error) return;
    if (user && !loading && !user.emailVerified) {
      setFailed(true);
      return;
    }
    if (user && !loading && !role.loading) {
      const target = postSignInPath(next ?? sessionStorage.getItem(AUTH_RETURN_KEY), role.isStaff);
      sessionStorage.removeItem(AUTH_RETURN_KEY);
      void navigate({ href: target, replace: true });
      return;
    }
    const timer = window.setTimeout(() => setFailed(true), 15_000);
    return () => window.clearTimeout(timer);
  }, [user, loading, role.loading, role.isStaff, navigate, next, error]);
  return (
    <PageShell footerBookingCta={false}>
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <p role={failed ? "alert" : "status"}>{ac(failed ? "error" : "busy")}</p>
        {failed && (
          <Button asChild variant="outline" className="mt-6">
            <Link to="/auth" search={{ next: "/account" }}>
              {ac("back")}
            </Link>
          </Button>
        )}
      </div>
    </PageShell>
  );
}
