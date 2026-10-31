import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/admin/integrations")({
  head: () => ({ meta: [
      ...brandImageMetadata(),{"title": "Integrations — Siwa Palace owner workspace"}, {"name": "description", "content": "Manage integrations in the local Siwa Palace demonstration workspace."}, {"property": "og:title", "content": "Integrations — Siwa Palace owner workspace"}, {"property": "og:description", "content": "Manage integrations in the local Siwa Palace demonstration workspace."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary_large_image"}, {"name": "robots", "content": "noindex"}] }),
  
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
  { provider: "Channel manager / PMS", syncs: ["admin.integration.rooms", "admin.integration.bookings"], requires: ["Provider selection by owner", "Account eligibility verification", "API credentials (server-side only)"] },
];

function AdminIntegrations() {
  const ui = useInterfaceCopy();
  const { t } = useI18n();
  return (
    <div className="max-w-3xl">
      <h1 className="font-display text-3xl font-semibold">{t("admin.integrations")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t("admin.integration.note")}</p>
      <div className="mt-6 space-y-4">
        {SPECS.map((s) => (
          <div key={s.provider} className="rounded-md border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">{ui(s.provider)}</h2>
              <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                {t("admin.integration.notConnected")}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{t("admin.integration.lastSync")}</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide">{ui('Syncs')}</h3>
                <ul className="mt-1 list-disc ps-4 text-sm text-muted-foreground">
                  {s.syncs.map((k) => <li key={k}>{t(k)}</li>)}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide">{ui('Required configuration')}</h3>
                <ul className="mt-1 list-disc ps-4 text-sm text-muted-foreground">
                  {s.requires.map((r) => <li key={r}>{ui(r)}</li>)}
                </ul>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
