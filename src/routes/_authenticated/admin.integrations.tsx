import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useBooking } from "@/lib/booking/db";
import { loadErrorMessage } from "@/lib/load-errors";
import { useQuery } from "@tanstack/react-query";
import { useOpsCopy } from "@/lib/ops-copy";
import { independentApiEnabled } from "@/lib/api/config";
import { apiOpsStatus } from "@/lib/api/contracts";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { PageHeader } from "@/components/admin/DashboardUI";

export const Route = createFileRoute("/_authenticated/admin/integrations")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Integrations — Siwa Palace owner workspace" },
      {
        name: "description",
        content:
          "Connection status of the Siwa Palace database, payments, spam protection and email.",
      },
      { property: "og:title", content: "Integrations — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content:
          "Connection status of the Siwa Palace database, payments, spam protection and email.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

  component: AdminIntegrations,
});

interface IntegrationSpec {
  provider: string;
  syncs: string[];
  requires: string[];
}

/**
 * Integration adapter interface (future):
 *   interface ChannelAdapter {
 *     readonly provider: string;
 *     connect(credentials: unknown): Promise<void>;
 *     pushAvailability(rooms: Room[]): Promise<void>;
 *     pullBookings(since: Date): Promise<Booking[]>;
 *   }
 * Adapters must run server-side with verified webhooks; credentials never
 * enter browser code. No adapter is implemented in this phase.
 */
const SPECS: IntegrationSpec[] = [
  {
    provider: "Channel manager / PMS",
    syncs: ["admin.integration.rooms", "admin.integration.bookings"],
    requires: [
      "Provider selection by owner",
      "Account eligibility verification",
      "API credentials (server-side only)",
    ],
  },
];

function AdminIntegrations() {
  const ui = useInterfaceCopy();
  const { t, lang } = useI18n();
  const dc = useDashboardCopy();
  const { ready, error } = useBooking();
  const o = useOpsCopy();
  const apiMode = independentApiEnabled();
  const st = useQuery({
    queryKey: ["integration-status", apiMode ? "api" : "offline"],
    queryFn: async () => {
      if (apiMode) {
        const ops = await apiOpsStatus();
        return {
          captcha: ops.turnstileConfigured,
          email: ops.emailConfigured,
          // Backend refuses to boot without APP_ORIGIN, its link origin.
          publicSiteUrl: true,
          paymentGateway: false,
        };
      }
      return null;
    },
  }).data;
  const live = [
    {
      name: dc("intDatabase"),
      status: ready && !error ? dc("connected") : loadErrorMessage(lang, error),
      ok: ready && !error,
      note: "",
    },
    { name: dc("intPayments"), status: dc("notConfigured"), ok: false, note: o("paymentsNeeds") },
    {
      name: dc("intCaptcha"),
      status: st?.captcha ? o("configured") : o("missing"),
      ok: !!st?.captcha,
      note: st?.captcha ? "" : o("captchaNeeds"),
    },
    {
      name: dc("intEmail"),
      status: st?.email ? o("configured") : o("missing"),
      ok: !!st?.email,
      note: st?.email ? "" : o("emailNeeds"),
    },
    {
      name: o("publicSiteUrl"),
      status: st?.publicSiteUrl ? o("configured") : o("missing"),
      ok: !!st?.publicSiteUrl,
      note: st?.publicSiteUrl ? "" : o("siteUrlNeeds"),
    },
  ];
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <PageHeader
        title={t("admin.integrations")}
        actions={
          <AdminExportButtons
            section="integrations"
            title={t("admin.integrations")}
            filename="siwa-palace-integrations"
            dateRange={false}
            sheets={() => [
              {
                name: t("admin.integrations"),
                columns:
                  lang === "ar"
                    ? ["الخدمة", "الحالة", "متصلة", "ملاحظة"]
                    : ["Service", "Status", "Connected", "Note"],
                rows: live.map((item) => [item.name, item.status, item.ok, item.note]),
              },
            ]}
          />
        }
      />
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {live.map((i) => (
          <li
            key={i.name}
            className="admin-card relative overflow-hidden p-5 transition duration-300 hover:-translate-y-0.5 hover:border-copper/45 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold">{i.name}</h2>
              <span
                className={`inline-flex min-h-8 items-center rounded-full border px-3 py-1 text-xs font-extrabold shadow-sm ${i.ok ? "border-emerald-600/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200" : "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-100"}`}
              >
                {i.status}
              </span>
            </div>
            {i.note && <p className="mt-2 text-sm text-muted-foreground">{i.note}</p>}
          </li>
        ))}
      </ul>
      <p className="rounded-[1.5rem] border border-copper/25 bg-gradient-to-br from-copper/10 via-card to-background px-5 py-4 text-sm font-semibold leading-6 text-muted-foreground shadow-inner">
        {t("admin.integration.note")}
      </p>
      <div className="grid gap-4">
        {SPECS.map((s) => (
          <div key={s.provider} className="admin-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-extrabold">{ui(s.provider)}</h2>
              <span className="inline-flex min-h-8 items-center rounded-full border border-border bg-secondary px-3 py-1 text-xs font-extrabold text-muted-foreground shadow-sm">
                {t("admin.integration.notConnected")}
              </span>
            </div>
            <ul className="mt-4 grid gap-2 text-sm font-semibold text-muted-foreground sm:grid-cols-3 [&>li]:rounded-2xl [&>li]:border [&>li]:border-border/80 [&>li]:bg-background/60 [&>li]:px-4 [&>li]:py-3 [&>li]:shadow-sm">
              {s.requires.map((r) => (
                <li key={r}>{ui(r)}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
