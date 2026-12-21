import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Landmark, PiggyBank, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputCls } from "@/components/admin/AdminUI";
import { apiJson } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n";
import { SubTabs } from "@/components/admin/SubTabs";

export const Route = createFileRoute("/_authenticated/admin/accounts")({
  head: () => ({
    meta: [{ title: "Accounts — Siwa Palace" }, { name: "robots", content: "noindex" }],
  }),
  component: AccountsPage,
});

const CHANNEL_LABELS: Record<string, { ar: string; en: string }> = {
  website: { ar: "الموقع", en: "Website" },
  whatsapp: { ar: "واتساب", en: "WhatsApp" },
  messenger: { ar: "ماسنجر", en: "Messenger" },
  instagram: { ar: "إنستجرام", en: "Instagram" },
  walk_in: { ar: "دايركت في الفندق", en: "Walk-in" },
  phone: { ar: "تليفون", en: "Phone" },
  email: { ar: "إيميل", en: "Email" },
  booking_com: { ar: "Booking.com", en: "Booking.com" },
  expedia: { ar: "Expedia", en: "Expedia" },
  other: { ar: "أخرى", en: "Other" },
};

type Setting = {
  channel: string;
  commission_percent: number | null;
  collection_method: string;
  payout_days: number | null;
  currency: string;
};
type Summary = {
  channel: string;
  bookings: number;
  gross_minor: number;
  commission_minor: number;
  net_minor: number;
  collected_minor: number;
};
type Receivable = {
  id: string;
  reference: string;
  guest_name: string;
  channel: string;
  external_reference: string | null;
  check_in: string;
  total_minor: number;
  commission_minor: number;
  net_minor: number;
  collected_minor: number;
  collection_method: string;
  payout_received_at: string | null;
};
type AccountsData = { settings: Setting[]; summary: Summary[]; receivables: Receivable[] };

const money = (minor: number) => `$${(Number(minor) / 100).toFixed(2)}`;

function AccountsPage() {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const [tab, setTab] = useState<"summary" | "settings" | "collection">("summary");
  const [data, setData] = useState<AccountsData | null>(null);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Setting>>({});

  const load = useCallback(async () => {
    try {
      const value = await apiJson<AccountsData>("/admin/channel-accounts");
      setData(value);
      setDrafts(Object.fromEntries(value.settings.map((s) => [s.channel, s])));
    } catch {
      setError(ar ? "مش قادر أحمّل الحسابات دلوقتي" : "Could not load accounts");
    }
  }, [ar]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSetting = async (channel: string) => {
    const draft = drafts[channel];
    if (!draft) return;
    await apiJson(`/admin/channel-settings/${channel}`, {
      method: "PATCH",
      json: {
        commissionPercent: draft.commission_percent,
        collectionMethod: draft.collection_method,
        payoutDays: draft.payout_days,
        currency: draft.currency,
      },
    });
    await load();
  };

  const togglePayout = async (row: Receivable) => {
    await apiJson(`/admin/reservations/${row.id}/payout-received`, {
      method: "PATCH",
      json: { received: !row.payout_received_at },
    });
    await load();
  };

  const totals = (data?.summary ?? []).reduce(
    (acc, row) => ({
      gross: acc.gross + Number(row.gross_minor),
      commission: acc.commission + Number(row.commission_minor),
      net: acc.net + Number(row.net_minor),
      collected: acc.collected + Number(row.collected_minor),
    }),
    { gross: 0, commission: 0, net: 0, collected: 0 },
  );
  const outstanding = Math.max(0, totals.net - totals.collected);

  return (
    <main className="mx-auto w-full max-w-7xl space-y-8 p-5 lg:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-copper">
          {ar ? "قنوات الحجز والتحصيل" : "Booking channels and collection"}
        </p>
        <h1 className="mt-2 font-display text-4xl">{ar ? "الحسابات" : "Accounts"}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          {ar
            ? "كل قناة لوحدها: الحجوزات والإجمالي والعمولة والصافي واللي اتحصل واللي لسه مستحق. الإعدادات فاضية وتتعدل يدوي في أي وقت."
            : "Every channel on its own: bookings, gross, commission, net, collected and outstanding. Settings start empty and stay editable."}
        </p>
      </header>

      <SubTabs
        tabs={[
          { id: "summary", label: ar ? "ملخص القنوات" : "Summary" },
          { id: "settings", label: ar ? "إعدادات العمولات" : "Commission settings" },
          { id: "collection", label: ar ? "التحصيل والمستحقات" : "Collection" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {error && <p className="rounded-2xl border border-destructive/40 p-4 text-sm">{error}</p>}

      {tab === "summary" && (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Wallet, label: ar ? "إجمالي الحجوزات" : "Gross", value: money(totals.gross) },
            {
              icon: Landmark,
              label: ar ? "العمولات" : "Commissions",
              value: money(totals.commission),
            },
            { icon: PiggyBank, label: ar ? "الصافي لينا" : "Net to us", value: money(totals.net) },
            {
              icon: BadgeCheck,
              label: ar ? "لسه مستحق" : "Outstanding",
              value: money(outstanding),
            },
          ].map(({ icon: Icon, label, value }) => (
            <article
              key={label}
              className="rounded-[1.75rem] border border-copper/25 bg-[linear-gradient(160deg,var(--card),color-mix(in_oklch,var(--sand)_24%,var(--card)))] p-6 shadow-[0_18px_40px_-20px_rgba(120,72,20,0.45)]"
            >
              <Icon className="text-copper" aria-hidden />
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {label}
              </p>
              <p className="mt-1 font-display text-3xl" dir="ltr">
                {value}
              </p>
            </article>
          ))}
        </section>
      )}
      {tab === "settings" && (
        <section className="overflow-hidden rounded-[1.75rem] border border-border bg-card">
          <h2 className="border-b border-border p-5 font-display text-2xl">
            {ar ? "ملخص كل قناة وإعداداتها" : "Channel summary and settings"}
          </h2>
          <div className="divide-y divide-border">
            {(data?.summary ?? []).map((row) => {
              const draft = drafts[row.channel];
              const label = CHANNEL_LABELS[row.channel] ?? { ar: row.channel, en: row.channel };
              return (
                <article
                  key={row.channel}
                  className="grid gap-4 p-5 lg:grid-cols-[1fr_auto] lg:items-center"
                >
                  <div>
                    <h3 className="font-display text-xl">{ar ? label.ar : label.en}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {row.bookings} {ar ? "حجز" : "bookings"} · {ar ? "إجمالي" : "gross"}{" "}
                      {money(row.gross_minor)} · {ar ? "عمولة" : "commission"}{" "}
                      {money(row.commission_minor)} · {ar ? "صافي" : "net"} {money(row.net_minor)} ·{" "}
                      {ar ? "اتحصل" : "collected"} {money(row.collected_minor)}
                    </p>
                  </div>
                  {draft && (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-xs">
                        {ar ? "العمولة %" : "Commission %"}
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          inputMode="decimal"
                          value={draft.commission_percent ?? ""}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [row.channel]: {
                                ...draft,
                                commission_percent:
                                  e.target.value === "" ? null : Number(e.target.value),
                              },
                            }))
                          }
                          className={inputCls + " mt-1 w-24"}
                        />
                      </label>
                      <label className="text-xs">
                        {ar ? "التحصيل" : "Collection"}
                        <select
                          value={draft.collection_method}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [row.channel]: { ...draft, collection_method: e.target.value },
                            }))
                          }
                          className={inputCls + " mt-1 w-44"}
                        >
                          <option value="property">{ar ? "في الفندق" : "At property"}</option>
                          <option value="platform">
                            {ar ? "المنصة تبعت" : "Platform pays out"}
                          </option>
                          <option value="virtual_card">
                            {ar ? "كارت افتراضي" : "Virtual card"}
                          </option>
                          <option value="bank_transfer">
                            {ar ? "تحويل بنكي" : "Bank transfer"}
                          </option>
                        </select>
                      </label>
                      <label className="text-xs">
                        {ar ? "التحويل بعد أيام" : "Payout days"}
                        <input
                          type="number"
                          min="0"
                          max="365"
                          inputMode="numeric"
                          value={draft.payout_days ?? ""}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [row.channel]: {
                                ...draft,
                                payout_days: e.target.value === "" ? null : Number(e.target.value),
                              },
                            }))
                          }
                          className={inputCls + " mt-1 w-24"}
                        />
                      </label>
                      <Button
                        type="button"
                        className="rounded-full"
                        onClick={() => void saveSetting(row.channel)}
                      >
                        {ar ? "حفظ" : "Save"}
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
      {tab === "collection" && (
        <section className="overflow-hidden rounded-[1.75rem] border border-border bg-card">
          <h2 className="border-b border-border p-5 font-display text-2xl">
            {ar ? "حجوزات القنوات والتحصيل" : "Channel bookings and collection"}
          </h2>
          <div className="divide-y divide-border">
            {(data?.receivables ?? []).map((row) => {
              const label = CHANNEL_LABELS[row.channel] ?? { ar: row.channel, en: row.channel };
              const due = Math.max(0, Number(row.net_minor) - Number(row.collected_minor));
              return (
                <article
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-5"
                >
                  <div>
                    <h3 className="font-semibold">
                      {row.guest_name} · {ar ? label.ar : label.en}
                      {row.external_reference ? ` · ${row.external_reference}` : ""}
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {row.reference} · {String(row.check_in).slice(0, 10)} · {ar ? "صافي" : "net"}{" "}
                      {money(row.net_minor)} · {ar ? "اتحصل" : "collected"}{" "}
                      {money(row.collected_minor)} · {ar ? "مستحق" : "due"} {money(due)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant={row.payout_received_at ? "outline" : "default"}
                    className="rounded-full"
                    onClick={() => void togglePayout(row)}
                  >
                    {row.payout_received_at
                      ? ar
                        ? "الاستلام متسجل، تراجع"
                        : "Received, undo"
                      : ar
                        ? "تسجيل الاستلام"
                        : "Mark received"}
                  </Button>
                </article>
              );
            })}
            {data && data.receivables.length === 0 && (
              <p className="p-5 text-sm text-muted-foreground">
                {ar ? "لسه مفيش حجوزات قنوات خارجية." : "No external channel bookings yet."}
              </p>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
