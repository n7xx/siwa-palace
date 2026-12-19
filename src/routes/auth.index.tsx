import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { PageShell, BrandLogo } from "@/components/SiteChrome";
import { AuthForm } from "@/components/AuthForm";
import { useGuestAuth } from "@/lib/auth-context";
import { AUTH_RETURN_KEY, postSignInPath, safeReturnPath } from "@/lib/auth-rules";
import { useStaffRole } from "@/lib/backend/roles";
import { GuestPropertyBackdrop } from "@/components/GuestPropertyBackdrop";
import { Button } from "@/components/ui/button";
import { useCopy } from "@/lib/site-copy";
import { useGuestCopy } from "@/lib/guest-copy";
import { ArrowLeft, MapPin } from "lucide-react";

interface AuthSearch {
  next?: string;
  mode?: "forgot" | "signin" | "signup";
}
export const Route = createFileRoute("/auth/")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    next: safeReturnPath(search["next"]),
    mode: search["mode"] === "forgot" || search["mode"] === "signup" ? search["mode"] : "signin",
  }),
  head: () => ({
    meta: [
      { title: "Guest sign-in — Siwa Palace" },
      {
        name: "description",
        content:
          "Sign in or create your private Siwa Palace guest account with Google, Apple or email.",
      },
      { property: "og:title", content: "Guest sign-in — Siwa Palace" },
      { property: "og:description", content: "Your Siwa Palace guest account and saved details." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});
function AuthPage() {
  const c = useCopy();
  const ac = useGuestCopy();
  const search = Route.useSearch();
  const next = search.next ?? "/account";
  const mode = search.mode ?? "signin";
  const { user, loading } = useGuestAuth();
  const role = useStaffRole();
  const navigate = useNavigate();
  useEffect(() => {
    if (
      !loading &&
      user &&
      !user.mustChangePassword &&
      (user.emailVerified || role.isStaff) &&
      !role.loading
    ) {
      sessionStorage.removeItem(AUTH_RETURN_KEY);
      void navigate({ href: postSignInPath(next, role.isStaff), replace: true });
    }
  }, [user, loading, role.loading, role.isStaff, next, navigate]);
  const checkingSession =
    loading ||
    (!!user && !user.mustChangePassword && (role.loading || user.emailVerified || role.isStaff));
  return (
    <PageShell footerBookingCta={false}>
      <section className="guest-auth-scene relative isolate overflow-hidden bg-ink">
        <GuestPropertyBackdrop />
        <div className="relative mx-auto flex max-w-7xl flex-col items-center px-5 py-6 lg:min-h-[calc(100svh-var(--site-header-height,0px))] lg:px-10 lg:py-10">
          <div className="mb-6 grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-4 text-ink-foreground">
            <Button
              asChild
              variant="ghost"
              className="h-11 w-fit justify-self-start rounded-lg border border-ink-foreground/25 bg-ink/30 px-4 text-ink-foreground backdrop-blur-md hover:bg-ink-foreground/10 hover:text-ink-foreground"
            >
              <Link to="/">
                <ArrowLeft aria-hidden className="rtl:rotate-180" />
                {c("nav.home")}
              </Link>
            </Button>
            <span className="hidden min-w-0 items-center justify-self-end gap-2 text-end text-xs leading-relaxed text-ink-foreground/90 sm:flex lg:hidden">
              <MapPin className="size-4 shrink-0" aria-hidden />
              {c("hero.eyebrow")}
            </span>
          </div>
          <div className="grid w-full flex-1 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_480px] xl:gap-20">
            <div className="hidden max-w-xl text-ink-foreground lg:block">
              <span className="inline-flex items-center gap-2 rounded-full border border-ink-foreground/25 bg-ink/30 px-4 py-2 text-xs font-medium tracking-wide backdrop-blur-md">
                <MapPin className="size-4 shrink-0" aria-hidden />
                {c("hero.eyebrow")}
              </span>
              <h2 className="mt-6 font-display text-5xl leading-[1.05] xl:text-6xl">
                {c("hero.title")}
              </h2>
              <div className="mt-6 h-px w-24 bg-accent" />
              <p className="mt-6 max-w-lg text-base leading-relaxed text-ink-foreground/85 xl:text-lg">
                {c("hero.lead")}
              </p>
            </div>
            <div className="guest-auth-panel mx-auto w-full max-w-[480px] rounded-2xl border border-border/70 bg-card/95 px-6 py-7 text-card-foreground shadow-2xl backdrop-blur-xl sm:px-9 lg:mx-0 lg:py-9">
              <div className="mb-5 flex justify-center">
                <BrandLogo className="h-14 w-14" />
              </div>
              {checkingSession ? (
                <p role="status" className="py-10 text-center text-sm text-muted-foreground">
                  {ac("busy")}
                </p>
              ) : (
                <AuthForm next={next} initialMode={mode} />
              )}
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
