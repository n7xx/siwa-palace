import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { PageShell } from "@/components/SiteChrome";
import { Button } from "@/components/ui/button";
import { useGuestCopy } from "@/lib/guest-copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { independentApiEnabled } from "@/lib/api/config";
import { apiConfirmEmailChange } from "@/lib/api/contracts";

/**
 * Landing page for the verified email-change link (Instinct 68).
 * Confirmation is an explicit POST on button press, never on page
 * load, so mail scanners prefetching the link cannot spend the token.
 */
export const Route = createFileRoute("/auth/email-change")({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search["token"] === "string" && search["token"].length <= 512
      ? { token: search["token"] }
      : {},
  head: () => ({
    meta: [
      { title: "Confirm new email — Siwa Palace" },
      { name: "description", content: "Confirm the new email for your Siwa Palace account." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EmailChangePage,
});

function EmailChangePage() {
  const { token } = Route.useSearch();
  const ac = useGuestCopy();
  const dc = useDashboardCopy();
  const [busy, setBusy] = useState(false);
  const [doneEmail, setDoneEmail] = useState("");
  const [failed, setFailed] = useState(false);

  const confirm = async () => {
    if (!token || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = await apiConfirmEmailChange(token);
      setDoneEmail(result.email);
    } catch {
      setFailed(true);
      requestAnimationFrame(() => document.getElementById("email-change-failure")?.focus());
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell footerBookingCta={false}>
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <h1 className="font-display text-4xl">{dc("emailChangeTitle")}</h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          {dc("emailChangeConfirmHint")}
        </p>
        {!independentApiEnabled() || !token ? (
          <p role="alert" className="mt-6 text-sm text-destructive">
            {dc("emailChangeConfirmFailed")}
          </p>
        ) : doneEmail ? (
          <>
            <p role="status" className="mt-6">
              {dc("emailChangeConfirmed")}
            </p>
            <bdi className="mt-2 block break-all text-sm">{doneEmail}</bdi>
            <Button asChild variant="hospitality" className="mt-6">
              <Link to="/auth">{ac("signIn")}</Link>
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="hospitality"
            disabled={busy}
            onClick={() => void confirm()}
            className="mt-6"
          >
            {busy ? ac("busy") : dc("emailChangeConfirmButton")}
          </Button>
        )}
        {failed && (
          <p
            id="email-change-failure"
            tabIndex={-1}
            role="alert"
            className="mt-4 text-sm text-destructive outline-none"
          >
            {dc("emailChangeConfirmFailed")}
          </p>
        )}
      </div>
    </PageShell>
  );
}
