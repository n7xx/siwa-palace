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
import { formatNumber } from "@/lib/locales";
import type { CSSProperties } from "react";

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
  const connectedCount = live.filter((item) => item.ok).length;
  const health = live.length ? Math.round((connectedCount / live.length) * 100) : 0;
  return (
    <div className="premium-page max-w-7xl">
      <div className="premium-hero flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0">
          <span className="premium-eyebrow">{dc("workspace")}</span>
          <h1 className="mt-4 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
            {t("admin.integrations")}
          </h1>
          <p className="mt-3 max-w-xl text-sm font-semibold leading-7 text-muted-foreground">
            {t("admin.integration.note")}
          </p>
        </div>
        <div
          className="integration-health"
          style={{ "--health": `${health}%` } as CSSProperties}
          aria-label={`${formatNumber(lang, connectedCount)} / ${formatNumber(lang, live.length)} ${o("configured")}`}
        >
          <span>
            <strong className="block text-3xl font-black tabular-nums">
              {formatNumber(lang, health)}%
            </strong>
            <small className="font-extrabold text-muted-foreground">{o("configured")}</small>
          </span>
        </div>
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
      </div>
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {live.map((i) => (
          <li
            key={i.name}
            className={`premium-panel integration-card p-6 ps-7 transition hover:-translate-y-1 ${i.ok ? "" : "is-missing"}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">{i.name}</h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-extrabold shadow-sm ${i.ok ? "border-emerald-600 bg-emerald-100 text-emerald-900" : "border-border bg-muted text-muted-foreground"}`}
              >
                {i.status}
              </span>
            </div>
            {i.note && <p className="mt-2 text-sm text-muted-foreground">{i.note}</p>}
          </li>
        ))}
      </ul>
      <p className="premium-panel p-5 text-sm font-semibold leading-7 text-muted-foreground">
        {t("admin.integration.note")}
      </p>
      <div className="grid gap-4">
        {SPECS.map((s) => (
          <div key={s.provider} className="premium-panel p-6 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">{ui(s.provider)}</h2>
              <span className="rounded-full border border-border bg-muted px-3 py-1.5 text-xs font-extrabold text-muted-foreground shadow-sm">
                {t("admin.integration.notConnected")}
              </span>
            </div>
            <ul className="mt-3 list-disc ps-4 text-sm text-muted-foreground">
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
