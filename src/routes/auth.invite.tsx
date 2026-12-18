import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { PageShell } from "@/components/SiteChrome";
import { Button } from "@/components/ui/button";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { independentApiEnabled } from "@/lib/api/config";
import { apiAcceptInvitation } from "@/lib/api/contracts";

/**
 * Explicit staff/admin invitation acceptance (independent backend).
 * The role is granted only after the invited, verified account accepts
 * here; signing in alone never grants it. The token arrives in the
 * invitation link the admin delivers and is sent once to the backend,
 * which stores only its hash.
 */
export const Route = createFileRoute("/auth/invite")({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search["token"] === "string" && search["token"].length <= 512
      ? { token: search["token"] }
      : {},
  head: () => ({
    meta: [
      { title: "Staff invitation — Siwa Palace" },
      { name: "description", content: "Accept your Siwa Palace staff invitation." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: InvitePage,
});

function InvitePage() {
  const { token } = Route.useSearch();
  const { user, loading, refreshIdentity } = useGuestAuth();
  const ac = useGuestCopy();
  const dc = useDashboardCopy();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  const accept = async () => {
    if (!token || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await apiAcceptInvitation(token);
      await refreshIdentity();
      setDone(true);
      await navigate({ href: "/admin", replace: true });
    } catch {
      setFailed(true);
      requestAnimationFrame(() => document.getElementById("invite-failure")?.focus());
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell footerBookingCta={false}>
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <h1 className="font-display text-4xl">{dc("invite")}</h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{dc("inviteHint")}</p>
        {!independentApiEnabled() || !token ? (
          <p role="alert" className="mt-6 text-sm text-destructive">
            {ac("error")}
          </p>
        ) : done ? (
          <p role="status" className="mt-6">
            {dc("saved")}
          </p>
        ) : loading ? (
          <p role="status" className="mt-6">
            {ac("busy")}
          </p>
        ) : !user ? (
          <Button asChild variant="hospitality" className="mt-6">
            <Link to="/auth" search={{ next: `/auth/invite?token=${encodeURIComponent(token)}` }}>
              {ac("signIn")}
            </Link>
          </Button>
        ) : (
          <>
            <p className="mt-6 break-all text-sm text-muted-foreground">{user.email}</p>
            <Button
              type="button"
              variant="hospitality"
              disabled={busy}
              onClick={() => void accept()}
              className="mt-6"
            >
              {busy ? ac("busy") : dc("invite")}
            </Button>
          </>
        )}
        {failed && (
          <p
            id="invite-failure"
            tabIndex={-1}
            role="alert"
            className="mt-4 text-sm text-destructive outline-none"
          >
            {dc("failed")}
          </p>
        )}
      </div>
    </PageShell>
  );
}
