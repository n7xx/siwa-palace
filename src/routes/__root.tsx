import { useInterfaceCopy } from "@/lib/interface-copy";
import { LocalizedPageMetadata } from "@/components/LocalizedPageMetadata";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import displayFont from "../assets/fonts/cormorant-garamond-normal-500-latin.woff2?url";
import bodyFont from "../assets/fonts/jost-normal-400-latin.woff2?url";
import {
  installStaleChunkReload,
  isStaleChunkError,
  reloadForStaleChunk,
} from "../lib/stale-chunk-reload";
import { I18nProvider } from "../lib/i18n";
import { StoreProvider } from "../lib/store-context";
import { ThemeProvider } from "../lib/theme";
import { BookingProvider } from "../lib/booking/db";
import { GuestAuthProvider } from "@/lib/auth-context";
import { independentApiEnabled } from "@/lib/api/config";
import { getSsrIdentity } from "@/lib/api/identity.functions";

function NotFoundComponent() {
  const ui = useInterfaceCopy();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{ui("Page not found")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{ui("Missing page note")}</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {ui("Go home")}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const ui = useInterfaceCopy();
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    // A page file from an older version: reload once instead of leaving a blank screen.
    if (isStaleChunkError(error) && reloadForStaleChunk()) return;
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {ui("This page didn’t load")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{ui("This page didn’t load")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {ui("Try again")}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {ui("Go home")}
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#531e0e" },
      { title: "Siwa Palace — Eco-lodge in Siwa Oasis, Egypt" },
      {
        name: "description",
        content:
          "Siwa Palace is an eco-lodge in Siwa Oasis, Egypt. Palm groves, salt lakes and earthen architecture — request your stay.",
      },
      { property: "og:title", content: "Siwa Palace — Eco-lodge in Siwa Oasis" },
      { property: "og:description", content: "An eco-lodge in the heart of Siwa Oasis, Egypt." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // Preload the two latin faces used above the fold (display +
      // body) so text paints in the real fonts instead of swapping
      // and relaying out the page. Other subsets load on demand.
      {
        rel: "preload",
        href: displayFont,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "preload", href: bodyFont, as: "font", type: "font/woff2", crossOrigin: "anonymous" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "icon", href: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  // SSR identity (independent API mode only): seed the auth provider so
  // the first HTML renders with the real user/roles. Legacy mode skips
  // the server call entirely and keeps its browser-owned session.
  loader: async () => ({
    identity: independentApiEnabled() ? await getSsrIdentity().catch(() => null) : null,
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <I18nProvider>
          <LocalizedPageMetadata />
          {children}
        </I18nProvider>
        <Scripts />
      </body>
    </html>
  );
}

// Toasts only appear after a visitor action (a refused save, an admin
// edit), so the sonner chunk loads on first interaction instead of
// blocking first paint on every public page.
const LazyToaster = lazy(() =>
  import("@/components/ui/sonner").then((m) => ({ default: m.Toaster })),
);

function DeferredToaster() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Toasts follow a visitor action, so mounting on first
    // interaction is always early enough and keeps the chunk out of
    // the initial load entirely.
    const arm = () => setReady(true);
    window.addEventListener("pointerdown", arm, { once: true });
    window.addEventListener("keydown", arm, { once: true });
    return () => {
      window.removeEventListener("pointerdown", arm);
      window.removeEventListener("keydown", arm);
    };
  }, []);
  if (!ready) return null;
  return (
    <Suspense fallback={null}>
      <LazyToaster richColors position="bottom-right" />
    </Suspense>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { identity } = Route.useLoaderData();
  useEffect(() => installStaleChunkReload(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <GuestAuthProvider initialIdentity={identity}>
        <ThemeProvider>
          <BookingProvider>
            <StoreProvider>
              {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
              <Outlet />
              <DeferredToaster />
            </StoreProvider>
          </BookingProvider>
        </ThemeProvider>
      </GuestAuthProvider>
    </QueryClientProvider>
  );
}
