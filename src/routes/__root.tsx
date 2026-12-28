import { pageSocialMetadata } from "@/lib/social-metadata";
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
import { I18nProvider, loadBaseLang, ALL_LANGUAGES, type SiteLang } from "../lib/i18n";
import { StoreProvider } from "../lib/store-context";
import { ThemeProvider } from "../lib/theme";
import { BookingProvider } from "../lib/booking/db";
import { GuestAuthProvider } from "@/lib/auth-context";
import { SupportChatEntry } from "@/components/SupportChatEntry";
import { independentApiEnabled } from "@/lib/api/config";
import { getSsrIdentity } from "@/lib/api/identity.functions";
import { getSsrPublicData } from "@/lib/api/public-data.functions";
import { parseApiPublicRoomsData, parseApiSiteData } from "@/lib/api/public-data";

function SiwanErrorShell({
  code,
  title,
  note,
  children,
}: {
  code: string;
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#2b140d] px-4 py-12 text-[#fff7e8]">
      <div
        aria-hidden
        className="absolute inset-0 opacity-20 [background-image:repeating-linear-gradient(45deg,transparent_0_22px,#d99a5b_22px_24px,transparent_24px_46px),repeating-linear-gradient(-45deg,transparent_0_22px,#7fb3a3_22px_24px,transparent_24px_46px)]"
      />
      <div
        aria-hidden
        className="absolute -top-24 start-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-[#d99a5b]/20 blur-3xl rtl:translate-x-1/2"
      />
      <section className="relative w-full max-w-2xl overflow-hidden rounded-[2rem] border border-[#d99a5b]/40 bg-[#3a1c11]/90 px-6 py-10 text-center shadow-2xl backdrop-blur sm:px-12">
        <div
          aria-hidden
          className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full border border-[#d99a5b]/60 bg-[#531e0e] text-5xl text-[#f2b879]"
        >
          ⵣ
        </div>
        <p className="text-sm font-semibold tracking-[.35em] text-[#f2b879]">
          SIWA PALACE · {code}
        </p>
        <h1 className="mt-4 font-display text-4xl leading-tight sm:text-5xl">{title}</h1>
        <p className="mx-auto mt-4 max-w-lg text-base leading-7 text-[#f7e3c8]">{note}</p>
        <div aria-hidden className="mx-auto my-7 flex max-w-xs items-center gap-3 text-[#d99a5b]">
          <span className="h-px flex-1 bg-current/50" />
          <span>◆ ⵣ ◆</span>
          <span className="h-px flex-1 bg-current/50" />
        </div>
        {children}
      </section>
    </main>
  );
}

function NotFoundComponent() {
  const ui = useInterfaceCopy();
  return (
    <SiwanErrorShell code="404" title={ui("Lost among palms")} note={ui("Missing page note")}>
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          to="/"
          className="rounded-full bg-[#e8a15c] px-6 py-3 font-semibold text-[#2b140d] transition hover:bg-[#f2b879] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f2b879]"
        >
          {ui("Go home")}
        </Link>
        <Link
          to="/rooms"
          className="rounded-full border border-[#d99a5b]/60 px-6 py-3 font-semibold transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f2b879]"
        >
          {ui("Explore rooms")}
        </Link>
      </div>
    </SiwanErrorShell>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const ui = useInterfaceCopy();
  const router = useRouter();
  useEffect(() => {
    if (isStaleChunkError(error) && reloadForStaleChunk()) return;
  }, [error]);
  return (
    <SiwanErrorShell code="502" title={ui("Oasis gate resting")} note={ui("Server resting note")}>
      <div className="flex flex-wrap justify-center gap-3">
        <button
          onClick={() => {
            router.invalidate();
            reset();
          }}
          className="rounded-full bg-[#e8a15c] px-6 py-3 font-semibold text-[#2b140d] transition hover:bg-[#f2b879] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f2b879]"
        >
          {ui("Try again")}
        </button>
        <a
          href="/"
          className="rounded-full border border-[#d99a5b]/60 px-6 py-3 font-semibold transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f2b879]"
        >
          {ui("Go home")}
        </a>
      </div>
    </SiwanErrorShell>
  );
}

function searchVerificationMetadata() {
  const values = [
    ["google-site-verification", import.meta.env["VITE_GOOGLE_SITE_VERIFICATION"]],
    ["msvalidate.01", import.meta.env["VITE_BING_SITE_VERIFICATION"]],
    ["yandex-verification", import.meta.env["VITE_YANDEX_SITE_VERIFICATION"]],
  ] as const;
  return values.flatMap(([name, content]) =>
    content?.trim() ? [{ name, content: content.trim() }] : [],
  );
}
function rootLang(search: Record<string, unknown>): SiteLang {
  const lang = search["lang"];
  return typeof lang === "string" && ALL_LANGUAGES.some((l) => l.code === lang)
    ? (lang as SiteLang)
    : "en";
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: (search: Record<string, unknown>): { lang?: string } =>
    typeof search["lang"] === "string" ? { lang: search["lang"] } : {},
  loaderDeps: ({ search }) => ({ lang: rootLang(search as Record<string, unknown>) }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#531e0e" },
      { title: "Siwa Palace — Eco-lodge in Siwa Oasis, Egypt" },
      {
        name: "description",
        content:
          "Siwa Palace is an eco-lodge in Siwa Oasis, Egypt. Palm groves, salt lakes and earthen architecture — request your stay.",
      },
      ...searchVerificationMetadata(),
      ...pageSocialMetadata(
        "Siwa Palace — Eco-lodge in Siwa Oasis",
        "An eco-lodge in the heart of Siwa Oasis, Egypt.",
      ),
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
  loader: async ({ deps }) => {
    // Preload the requested language catalog before SSR render so the
    // first HTML is already in that language, not English swapped
    // after hydration. Extra locales keep their client-side load.
    if (deps.lang !== "en" && ["ar", "fr", "de", "it", "es", "ru"].includes(deps.lang)) {
      await loadBaseLang(deps.lang as "ar").catch(() => {});
    }
    const [identity, rawPublicData] = await Promise.all([
      independentApiEnabled() ? getSsrIdentity().catch(() => null) : Promise.resolve(null),
      getSsrPublicData().catch(() => null),
    ]);
    let publicData = null;
    if (rawPublicData) {
      try {
        publicData = {
          site: parseApiSiteData(JSON.parse(rawPublicData.siteJson)),
          booking: parseApiPublicRoomsData(JSON.parse(rawPublicData.roomsJson)),
        };
      } catch {
        publicData = null;
      }
    }
    return { lang: deps.lang, identity, publicData };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const { lang } = Route.useLoaderData();
  const dir = ALL_LANGUAGES.find((l) => l.code === lang)?.dir ?? "ltr";
  return (
    <html lang={lang} dir={dir}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('siwapalace.theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}",
          }}
        />
        <HeadContent />
      </head>
      <body>
        <I18nProvider initialLang={lang}>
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
  const { identity, publicData } = Route.useLoaderData();
  useEffect(() => installStaleChunkReload(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <GuestAuthProvider initialIdentity={identity}>
        <ThemeProvider>
          <BookingProvider initialData={publicData?.booking ?? null}>
            <StoreProvider initialData={publicData?.site ?? null}>
              {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
              <Outlet />
              <SupportChatEntry />
              <DeferredToaster />
            </StoreProvider>
          </BookingProvider>
        </ThemeProvider>
      </GuestAuthProvider>
    </QueryClientProvider>
  );
}
