import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Landmark } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { inputCls } from "@/components/admin/AdminUI";
import { useI18n } from "@/lib/i18n";
import { formatMinor } from "@/lib/booking/copy";
import { apiCreateTabReceipt, apiTabReceipts, apiVoidTabReceipt } from "@/lib/api/contracts";
import { useStaffRole } from "@/lib/backend/roles";
import { tabLedgerCopy, type TabLedgerCopyKey } from "@/lib/tab-ledger-copy";
import { toCsv } from "@/lib/csv";
import { showSaveErrorToast } from "@/lib/save-errors";

function moneyToMinor(value: string): number {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  const [whole, fraction = ""] = normalized.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
function minorToInput(value: number): string {
  return (value / 100).toFixed(2);
}

export function TabLedgerPanel() {
  const { lang } = useI18n();
  const copy = (key: TabLedgerCopyKey) => tabLedgerCopy(lang, key);
  const role = useStaffRole();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["tab-receipts"],
    queryFn: apiTabReceipts,
    enabled: role.isAdmin,
  });
  const [receivedOn, setReceivedOn] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date()),
  );
  const [gross, setGross] = useState("");
  const [fee, setFee] = useState("0.00");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<Record<string, string>>({});
  const eligible = useMemo(
    () => (query.data?.eligiblePayments ?? []).filter((row) => Number(row.remaining_minor) > 0),
    [query.data],
  );
  const grossMinor = moneyToMinor(gross);
  const feeMinor = moneyToMinor(fee || "0");
  const allocatedMinor = Object.values(selected).reduce(
    (sum, value) => sum + (moneyToMinor(value) || 0),
    0,
  );

  const create = useMutation({
    mutationFn: () =>
      apiCreateTabReceipt({
        receivedOn,
        grossAmountMinor: grossMinor,
        feeAmountMinor: feeMinor,
        externalReference: reference.trim(),
        note: note.trim(),
        allocations: Object.entries(selected)
          .filter(([, value]) => moneyToMinor(value) > 0)
          .map(([paymentId, value]) => ({ paymentId, amountMinor: moneyToMinor(value) })),
      }),
    onSuccess: async () => {
      toast.success(copy("saved"));
      setGross("");
      setFee("0.00");
      setReference("");
      setNote("");
      setSelected({});
      await qc.invalidateQueries({ queryKey: ["tab-receipts"] });
    },
    onError: (error) => showSaveErrorToast(error, lang, { context: "tab-receipt" }),
  });
  const voidReceipt = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => apiVoidTabReceipt(id, reason),
    onSuccess: async () => qc.invalidateQueries({ queryKey: ["tab-receipts"] }),
    onError: (error) => showSaveErrorToast(error, lang, { context: "tab-receipt-void" }),
  });

  if (!role.isAdmin)
    return (
      <p className="rounded-[1.5rem] border border-border bg-card p-6 text-sm shadow-sm">
        {copy("adminOnly")}
      </p>
    );
  if (query.isLoading) return <p className="p-6 text-sm text-muted-foreground">…</p>;
  if (query.isError || !query.data) {
    return (
      <div className="rounded-[1.5rem] border border-destructive/40 bg-card p-6 shadow-sm">
        <p>{copy("loadError")}</p>
        <Button className="mt-3" variant="outline" onClick={() => void query.refetch()}>
          {copy("retry")}
        </Button>
      </div>
    );
  }
  const summary = query.data.summary;
  const cards = [
    ["verified", summary.verifiedMinor],
    ["allocated", summary.allocatedMinor],
    ["outstanding", summary.outstandingMinor],
    ["grossReceived", summary.grossReceivedMinor],
    ["fees", summary.feeMinor],
    ["netReceived", summary.netReceivedMinor],
    ["unallocated", summary.unallocatedReceiptMinor],
  ] as const;
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(receivedOn) &&
    Number.isSafeInteger(grossMinor) &&
    grossMinor > 0 &&
    Number.isSafeInteger(feeMinor) &&
    feeMinor >= 0 &&
    feeMinor <= grossMinor &&
    reference.trim().length > 0 &&
    allocatedMinor <= grossMinor &&
    Object.entries(selected).every(([id, value]) => {
      const row = eligible.find((payment) => payment.payment_id === id);
      const amount = moneyToMinor(value);
      return !amount || (row && amount <= Number(row.remaining_minor));
    });

  const autoAllocate = () => {
    if (!Number.isSafeInteger(grossMinor) || grossMinor <= 0) return;
    let left = grossMinor;
    const next: Record<string, string> = {};
    for (const row of [...eligible].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      if (left <= 0) break;
      const amount = Math.min(left, Number(row.remaining_minor));
      next[row.payment_id] = minorToInput(amount);
      left -= amount;
    }
    setSelected(next);
  };

  const download = () => {
    const rows = [
      [
        "received_on",
        "reference",
        "gross_usd_minor",
        "fee_usd_minor",
        "net_usd_minor",
        "status",
        "note",
      ],
      ...query.data.items.map((row) => [
        row.received_on,
        row.external_reference,
        row.gross_amount_minor,
        row.fee_amount_minor,
        row.net_amount_minor,
        row.voided_at ? "voided" : "active",
        row.note,
      ]),
    ];
    const csv = toCsv(rows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "siwa-palace-tab-receipts.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-6">
      <div className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-copper/20 via-transparent to-secondary/60"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg">
              <Landmark size={26} aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">Tab</p>
              <h2 className="mt-1">{copy("title")}</h2>
              <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{copy("hint")}</p>
            </div>
          </div>
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5 font-bold shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2"
            onClick={download}
            disabled={!query.data.items.length}
          >
            <Download /> {copy("export")}
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map(([key, amount]) => (
          <div
            key={key}
            className="relative overflow-hidden rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card to-secondary/50 p-5 shadow-[0_18px_45px_-30px_rgba(0,0,0,0.7)] transition hover:-translate-y-0.5"
          >
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {copy(key)}
            </p>
            <p className="mt-3 break-words text-2xl font-extrabold tabular-nums">
              <bdi className="tabular-nums">{formatMinor(amount, lang, "USD")}</bdi>
            </p>
          </div>
        ))}
      </div>

      <form
        className="rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-38px_rgba(0,0,0,0.7)] sm:p-7"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) create.mutate();
          else toast.error(copy("invalid"));
        }}
      >
        <h3 className="text-lg font-extrabold">{copy("add")}</h3>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <label className="text-sm">
            {copy("receivedOn")}
            <input
              className={inputCls + " mt-1"}
              type="date"
              value={receivedOn}
              onChange={(e) => setReceivedOn(e.target.value)}
              required
            />
          </label>
          <label className="text-sm">
            {copy("gross")}
            <input
              className={inputCls + " mt-1"}
              inputMode="decimal"
              value={gross}
              onChange={(e) => setGross(e.target.value)}
              placeholder="0.00"
              required
            />
          </label>
          <label className="text-sm">
            {copy("fee")}
            <input
              className={inputCls + " mt-1"}
              inputMode="decimal"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              placeholder="0.00"
            />
          </label>
          <label className="text-sm">
            {copy("reference")}
            <input
              className={inputCls + " mt-1"}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              required
            />
          </label>
          <label className="text-sm md:col-span-2 xl:col-span-4">
            {copy("note")}
            <input
              className={inputCls + " mt-1"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-medium">{copy("allocations")}</h4>
            <p className="text-xs text-muted-foreground">{copy("selectPayments")}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 rounded-full px-5 font-bold shadow-sm transition hover:-translate-y-0.5 focus-visible:ring-2"
            onClick={autoAllocate}
            disabled={!eligible.length}
          >
            {copy("autoAllocate")}
          </Button>
        </div>
        <div className="mt-3 space-y-2">
          {eligible.map((row) => (
            <label
              key={row.payment_id}
              className="grid items-center gap-3 rounded-[1.25rem] border border-border/80 bg-secondary/30 p-4 text-sm shadow-sm transition hover:border-copper/60 hover:bg-secondary/50 md:grid-cols-[auto_1fr_10rem]"
            >
              <input
                type="checkbox"
                checked={row.payment_id in selected}
                onChange={(event) =>
                  setSelected((current) => {
                    const next = { ...current };
                    if (event.target.checked)
                      next[row.payment_id] = minorToInput(Number(row.remaining_minor));
                    else delete next[row.payment_id];
                    return next;
                  })
                }
              />
              <span>
                <strong>{row.reservation_reference}</strong> · {row.guest_name}
                <span className="block text-xs text-muted-foreground">
                  {row.payment_reference.replace(/^TAB:/, "Tab ")} · {copy("remaining")}{" "}
                  <bdi className="tabular-nums">
                    {formatMinor(Number(row.remaining_minor), lang, "USD")}
                  </bdi>
                </span>
              </span>
              <input
                className={inputCls}
                inputMode="decimal"
                aria-label={`${copy("amount")} ${row.reservation_reference}`}
                disabled={!(row.payment_id in selected)}
                value={selected[row.payment_id] ?? ""}
                onChange={(event) =>
                  setSelected((current) => ({ ...current, [row.payment_id]: event.target.value }))
                }
              />
            </label>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm tabular-nums">
            {copy("net")}:{" "}
            {Number.isSafeInteger(grossMinor) && Number.isSafeInteger(feeMinor)
              ? formatMinor(Math.max(grossMinor - feeMinor, 0), lang, "USD")
              : "—"}
            {" · "}
            {copy("allocated")}:{" "}
            <bdi className="tabular-nums">{formatMinor(allocatedMinor, lang, "USD")}</bdi>
          </p>
          <Button
            type="submit"
            className="min-h-11 rounded-full px-6 font-extrabold shadow-md transition hover:-translate-y-0.5 focus-visible:ring-2"
            disabled={!valid || create.isPending}
          >
            {create.isPending ? copy("saving") : copy("save")}
          </Button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-[1.5rem] border border-border/80 bg-card shadow-[0_22px_60px_-38px_rgba(0,0,0,0.7)]">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr>
              <th>{copy("receivedOn")}</th>
              <th>{copy("reference")}</th>
              <th className="text-end">{copy("grossReceived")}</th>
              <th className="text-end">{copy("fees")}</th>
              <th className="text-end">{copy("netReceived")}</th>
              <th>{copy("status")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {query.data.items.map((row) => {
              const allocations = query.data.allocations.filter(
                (item) => item.receipt_id === row.id,
              );
              return (
                <tr key={row.id} className={row.voided_at ? "opacity-60" : ""}>
                  <td>{row.received_on}</td>
                  <td>
                    <span className="font-medium">{row.external_reference}</span>
                    {row.note && (
                      <span className="block text-xs text-muted-foreground">{row.note}</span>
                    )}
                    {allocations.map((item) => (
                      <span key={item.payment_id} className="block text-xs text-muted-foreground">
                        {item.reservation_reference} · {item.guest_name} ·{" "}
                        <bdi className="tabular-nums">
                          {formatMinor(Number(item.amount_minor), lang, "USD")}
                        </bdi>
                      </span>
                    ))}
                  </td>
                  <td className="text-end tabular-nums">
                    <bdi className="tabular-nums">
                      {formatMinor(Number(row.gross_amount_minor), lang, "USD")}
                    </bdi>
                  </td>
                  <td className="text-end tabular-nums">
                    <bdi className="tabular-nums">
                      {formatMinor(Number(row.fee_amount_minor), lang, "USD")}
                    </bdi>
                  </td>
                  <td className="text-end tabular-nums">
                    <bdi className="tabular-nums">
                      {formatMinor(Number(row.net_amount_minor), lang, "USD")}
                    </bdi>
                  </td>
                  <td>
                    {row.voided_at ? `${copy("voided")}: ${row.void_reason}` : copy("active")}
                  </td>
                  <td className="text-end">
                    {!row.voided_at && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-10 rounded-full px-4 font-bold shadow-sm transition hover:-translate-y-0.5 focus-visible:ring-2"
                        disabled={voidReceipt.isPending}
                        onClick={() => {
                          const reason = window.prompt(copy("voidReason"))?.trim();
                          if (reason) voidReceipt.mutate({ id: row.id, reason });
                        }}
                      >
                        {copy("void")}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!query.data.items.length && (
          <p className="p-10 text-center text-sm font-medium text-muted-foreground">
            {copy("empty")}
          </p>
        )}
      </div>
    </section>
  );
}
