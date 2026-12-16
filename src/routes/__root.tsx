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
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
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
import { Toaster } from "@/components/ui/sonner";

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
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "icon", href: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Jost:wght@400;500;600&family=Tajawal:wght@400;500;700&display=swap",
      },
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
              <Toaster richColors position="bottom-right" />
            </StoreProvider>
          </BookingProvider>
        </ThemeProvider>
      </GuestAuthProvider>
    </QueryClientProvider>
  );
}
