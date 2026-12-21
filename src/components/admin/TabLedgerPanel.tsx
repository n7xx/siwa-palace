import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, Landmark, ReceiptText, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AdminDataGate, inputCls } from "@/components/admin/AdminUI";
import { useI18n } from "@/lib/i18n";
import { formatMinor } from "@/lib/booking/copy";
import { apiCreateTabReceipt, apiTabReceipts, apiVoidTabReceipt } from "@/lib/api/contracts";
import { useStaffRole } from "@/lib/backend/roles";
import { tabLedgerCopy, type TabLedgerCopyKey } from "@/lib/tab-ledger-copy";
import { minorToInput, moneyToMinor } from "@/lib/tab-ledger-money";
import { toCsv } from "@/lib/csv";
import { showSaveErrorToast } from "@/lib/save-errors";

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
  const [grossTouched, setGrossTouched] = useState(false);
  const [grossAutoFilled, setGrossAutoFilled] = useState(false);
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
      setGrossTouched(false);
      setGrossAutoFilled(false);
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
  if (query.isLoading) return <AdminDataGate state="loading" />;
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
  const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(receivedOn);
  const grossValid = Number.isSafeInteger(grossMinor) && grossMinor > 0;
  const feeValid =
    Number.isSafeInteger(feeMinor) && feeMinor >= 0 && (!grossValid || feeMinor <= grossMinor);
  const allocationsValid = Object.entries(selected).every(([id, value]) => {
    const row = eligible.find((payment) => payment.payment_id === id);
    const amount = moneyToMinor(value);
    return !amount || (row && amount <= Number(row.remaining_minor));
  });
  const allocationsExceedGross = grossValid && allocatedMinor > grossMinor;
  const valid =
    dateValid &&
    grossValid &&
    feeValid &&
    reference.trim().length > 0 &&
    !allocationsExceedGross &&
    allocationsValid;
  const saveBlockers: TabLedgerCopyKey[] = [
    ...(!grossValid ? (["needGross"] as const) : []),
    ...(reference.trim().length === 0 ? (["needReference"] as const) : []),
    ...(allocationsExceedGross ? (["allocationsExceedGross"] as const) : []),
    ...(!dateValid || !feeValid || !allocationsValid ? (["needValidAmounts"] as const) : []),
  ];
  const showSaveBlockers =
    !valid && (allocatedMinor > 0 || gross.trim().length > 0 || reference.trim().length > 0);

  const updateSelected = (next: Record<string, string>) => {
    setSelected(next);
    if (!grossTouched) {
      const total = Object.values(next).reduce((sum, value) => sum + (moneyToMinor(value) || 0), 0);
      if (total > 0) {
        const fee = Number.isSafeInteger(feeMinor) && feeMinor > 0 ? feeMinor : 0;
        setGross(minorToInput(total + fee));
        setGrossAutoFilled(true);
      } else {
        setGross("");
        setGrossAutoFilled(false);
      }
    }
  };

  const autoAllocate = () => {
    const sorted = [...eligible].sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (!grossValid) {
      // No receipt amount typed yet: match everything eligible and fill the
      // gross from the matched total so the button visibly does its job.
      // The amount stays editable and the reference is still required.
      const next: Record<string, string> = {};
      for (const row of sorted) next[row.payment_id] = minorToInput(Number(row.remaining_minor));
      setGrossTouched(false);
      updateSelected(next);
      return;
    }
    let left = grossMinor;
    const next: Record<string, string> = {};
    for (const row of sorted) {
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
              lang="ar-EG"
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
              onChange={(e) => {
                setGross(e.target.value);
                setGrossTouched(true);
                setGrossAutoFilled(false);
              }}
              placeholder="0.00"
              required
              data-tab-gross
            />
            {grossAutoFilled && (
              <span className="mt-1 block text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                {copy("grossAutoFilled")}
              </span>
            )}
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
        <div className="relative mt-6 overflow-hidden rounded-[1.5rem] border border-copper/30 bg-gradient-to-br from-secondary/70 via-card to-copper/10 p-3 shadow-[0_20px_50px_-36px_rgba(0,0,0,0.8)] sm:p-4">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-copper via-amber-400 to-emerald-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 pb-3 pt-1">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-md">
                <ReceiptText size={21} aria-hidden />
              </span>
              <div className="min-w-0">
                <h4 className="text-base font-extrabold leading-6">{copy("allocations")}</h4>
                <p className="text-xs leading-5 text-muted-foreground">{copy("selectPayments")}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-selected-count
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-extrabold text-emerald-700 dark:text-emerald-300"
              >
                <Check size={15} aria-hidden />
                <bdi className="tabular-nums">{Object.keys(selected).length}</bdi>{" "}
                {copy("selected")} ·{" "}
                <bdi className="tabular-nums">{formatMinor(allocatedMinor, lang, "USD")}</bdi>
              </span>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full border-copper/50 bg-card px-4 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper hover:shadow-md focus-visible:ring-2"
                onClick={autoAllocate}
                disabled={!eligible.length}
              >
                <Sparkles size={16} aria-hidden /> {copy("autoAllocate")}
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            {eligible.map((row) => {
              const isSelected = row.payment_id in selected;
              const checkboxId = `tab-match-${row.payment_id}`;
              const amountId = `tab-match-amount-${row.payment_id}`;
              return (
                <div
                  key={row.payment_id}
                  data-tab-allocation-card
                  data-selected={isSelected ? "true" : "false"}
                  className={`group relative overflow-hidden rounded-[1.15rem] border bg-card/90 shadow-sm transition duration-200 hover:-translate-y-px hover:shadow-md ${
                    isSelected
                      ? "border-emerald-500/70 ring-2 ring-emerald-500/25"
                      : "border-border/80 hover:border-copper/60"
                  }`}
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: "0.75rem",
                    padding: "0.75rem",
                    backgroundImage: isSelected
                      ? "linear-gradient(135deg, rgba(16,185,129,0.13), transparent 55%)"
                      : undefined,
                  }}
                >
                  <span
                    aria-hidden
                    className={`absolute inset-y-0 start-0 w-1 ${isSelected ? "bg-emerald-500" : "bg-copper/45 group-hover:bg-copper"}`}
                  />
                  <label
                    htmlFor={checkboxId}
                    className={`grid size-11 shrink-0 cursor-pointer place-items-center rounded-2xl border shadow-inner transition focus-within:ring-4 focus-within:ring-copper/35 ${
                      isSelected
                        ? "border-emerald-500 bg-emerald-500 text-white shadow-emerald-500/30"
                        : "border-border bg-secondary/70 text-transparent hover:border-copper hover:bg-copper/10"
                    }`}
                    aria-label={`${copy("allocations")} ${row.reservation_reference}`}
                  >
                    <input
                      id={checkboxId}
                      type="checkbox"
                      className="peer sr-only"
                      checked={isSelected}
                      onChange={(event) => {
                        const next = { ...selected };
                        if (event.target.checked)
                          next[row.payment_id] = minorToInput(Number(row.remaining_minor));
                        else delete next[row.payment_id];
                        updateSelected(next);
                      }}
                    />
                    <Check size={21} strokeWidth={3} aria-hidden />
                  </label>

                  <label
                    htmlFor={checkboxId}
                    className="cursor-pointer"
                    style={{ flex: "1 1 15rem", minWidth: 0 }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[15px] font-extrabold leading-5">
                        <UserRound size={16} className="shrink-0 text-copper" aria-hidden />
                        <bdi className="break-words">{row.guest_name}</bdi>
                      </span>
                      <span
                        dir="ltr"
                        className="rounded-full border border-border bg-secondary/80 px-2.5 py-1 font-mono text-[11px] font-extrabold tracking-wide"
                      >
                        {row.reservation_reference}
                      </span>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm">
                          <Check size={12} strokeWidth={3} aria-hidden /> {copy("selected")}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span dir="ltr" className="font-mono font-semibold">
                        {row.payment_reference.replace(/^TAB:/, "Tab ")}
                      </span>
                      <span aria-hidden className="size-1 rounded-full bg-muted-foreground/50" />
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 font-bold text-amber-700 dark:text-amber-300">
                        {copy("remaining")}{" "}
                        <bdi className="tabular-nums">
                          {formatMinor(Number(row.remaining_minor), lang, "USD")}
                        </bdi>
                      </span>
                    </div>
                  </label>

                  <div style={{ flex: "0 1 13rem", minWidth: "10.5rem" }}>
                    <label
                      htmlFor={amountId}
                      className="mb-1 flex items-center justify-between gap-2 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground"
                    >
                      <span>{copy("matchAmount")}</span>
                      <span dir="ltr">USD</span>
                    </label>
                    <input
                      id={amountId}
                      className={`${inputCls} !min-h-11 !rounded-xl text-end font-extrabold tabular-nums shadow-inner transition focus:!ring-emerald-500/40 disabled:cursor-not-allowed disabled:bg-secondary/50 disabled:opacity-55`}
                      style={{ height: "2.75rem" }}
                      inputMode="decimal"
                      aria-label={`${copy("matchAmount")} ${row.reservation_reference}`}
                      disabled={!isSelected}
                      placeholder="0.00"
                      value={selected[row.payment_id] ?? ""}
                      onChange={(event) =>
                        updateSelected({ ...selected, [row.payment_id]: event.target.value })
                      }
                    />
                  </div>
                </div>
              );
            })}
            {!eligible.length && (
              <p className="rounded-[1.15rem] border border-dashed border-border bg-card/70 px-4 py-8 text-center text-sm font-semibold text-muted-foreground">
                {copy("selectPayments")}
              </p>
            )}
          </div>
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
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            {showSaveBlockers && (
              <p
                data-save-blockers
                role="status"
                className="max-w-md rounded-2xl border border-amber-500/50 bg-amber-500/10 px-4 py-2 text-sm font-bold text-amber-800 dark:text-amber-200"
              >
                {saveBlockers.map((key) => copy(key)).join(" ")}
              </p>
            )}
            <Button
              type="submit"
              className="min-h-11 rounded-full px-6 font-extrabold shadow-md transition hover:-translate-y-0.5 focus-visible:ring-2"
              disabled={!valid || create.isPending}
            >
              {create.isPending ? copy("saving") : copy("save")}
            </Button>
          </div>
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
