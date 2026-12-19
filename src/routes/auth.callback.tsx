import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { PageShell } from "@/components/SiteChrome";
import { Button } from "@/components/ui/button";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { explicitReturnPath, postSignInPath, AUTH_RETURN_KEY } from "@/lib/auth-rules";

export const Route = createFileRoute("/auth/callback")({
  validateSearch: (search: Record<string, unknown>): { next?: string; error?: string } => {
    const next = explicitReturnPath(search["next"]);
    return {
      ...(next ? { next } : {}),
      // Provider failures land here with ?error= instead of a session.
      ...(typeof search["error"] === "string" ? { error: search["error"].slice(0, 80) } : {}),
    };
  },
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

const MAX_IDENTITY_ATTEMPTS = 3;

function CallbackPage() {
  const { next, error } = Route.useSearch();
  const { user, roles, loading, refreshIdentity } = useGuestAuth();
  const ac = useGuestCopy();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(!!error);
  const [attempt, setAttempt] = useState(0);
  const navigatedRef = useRef(false);
  const returnTarget =
    next ?? (typeof window === "undefined" ? null : sessionStorage.getItem(AUTH_RETURN_KEY));
  const explicitNext = explicitReturnPath(returnTarget);

  useEffect(() => {
    if (error || navigatedRef.current) return;
    if (user && !user.emailVerified) {
      setFailed(true);
      return;
    }
    if (user) {
      // SSR identity already carries the user and roles. Do not keep the
      // callback spinning behind a second /api/me refresh: that refresh
      // is only a re-verification and was the visible production hang.
      navigatedRef.current = true;
      const target = postSignInPath(returnTarget, roles.length > 0);
      sessionStorage.removeItem(AUTH_RETURN_KEY);
      void navigate({ href: target, replace: true });
      return;
    }
    if (loading) return;
    if (attempt >= MAX_IDENTITY_ATTEMPTS) {
      setFailed(true);
      return;
    }
    // The session cookie is set on the OAuth redirect immediately before
    // this page. Re-check identity a few times with a short bounded
    // timeout instead of waiting one long 15s timer with no progress.
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        void refreshIdentity(4_000).finally(() => {
          if (!cancelled) setAttempt((value) => value + 1);
        });
      },
      attempt === 0 ? 0 : 750,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user, roles, loading, attempt, navigate, returnTarget, error, refreshIdentity]);

  return (
    <PageShell footerBookingCta={false}>
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <p role={failed ? "alert" : "status"}>
          {ac(failed ? (error && /disabled/i.test(error) ? "accountDisabled" : "error") : "busy")}
        </p>
        {failed && (
          <Button asChild variant="outline" className="mt-6">
            <Link to="/auth" search={explicitNext ? { next: explicitNext } : {}}>
              {ac("back")}
            </Link>
          </Button>
        )}
      </div>
    </PageShell>
  );
}
