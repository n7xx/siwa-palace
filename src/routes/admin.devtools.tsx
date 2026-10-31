import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useBooking, exportBooking, importBooking, resetBooking, BOOKING_KEY } from "@/lib/booking/db";
import { useStore } from "@/lib/store-context";
import { seedBookingData } from "@/lib/booking/seed";
import { enrichBookingDemo, enrichEditorialDemo } from "@/lib/dashboard-demo";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useBc } from "@/lib/booking/copy";
import { ConfirmDialog, btnPrimary, btnOutline, btnDanger, useToast, Toast } from "@/components/admin/AdminUI";

export const Route = createFileRoute("/admin/devtools")({
  head: () => ({ meta: [
      ...brandImageMetadata(),{"title": "Development tools — Siwa Palace owner workspace"}, {"name": "description", "content": "Manage development tools in the local Siwa Palace demonstration workspace."}, {"property": "og:title", "content": "Development tools — Siwa Palace owner workspace"}, {"property": "og:description", "content": "Manage development tools in the local Siwa Palace demonstration workspace."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary_large_image"}, {"name": "robots", "content": "noindex"}] }),
  
  component: DevToolsPage,
});

const EMAIL_TEMPLATES = [
  "Reservation received",
  "Reservation confirmed",
  "Simulated payment received",
  "Simulated payment failed",
  "Reservation cancelled",
  "Simulated refund initiated",
  "Simulated refund completed",
];

function DevToolsPage() {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const dc = useDashboardCopy();
  const { data: site, update: updateSite } = useStore();
  const { data, update } = useBooking();
  const [confirm, setConfirm] = useState<"reset" | "sample" | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { msg, show } = useToast();

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({format:"siwa-workspace-v1",booking:data,editorial:site},null,2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "siwa-palace-booking-data.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const onImport = async (file: File) => {
    const text = await file.text();
    let result: { ok: boolean; error?: string };
    try {
      const parsed = JSON.parse(text);
      if (parsed.format === 'siwa-workspace-v1') {
        if (!Array.isArray(parsed.editorial?.rooms) || !Array.isArray(parsed.editorial?.content) || !Array.isArray(parsed.editorial?.gallery) || !Array.isArray(parsed.editorial?.faqs) || !parsed.editorial?.settings) throw new Error('Invalid workspace');
        result = importBooking(JSON.stringify(parsed.booking));
        if (result.ok) updateSite(() => parsed.editorial);
      } else result = importBooking(text);
    } catch { result = {ok:false}; }
    show(bc(result.ok ? "adm.dev.importOk" : "adm.dev.importBad"));
    if (result.ok) update((d) => d); // refresh context
  };

  // localStorage is browser-only: measure after mount to avoid SSR hydration mismatch.
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => {
    try {
      setBytes(new Blob([localStorage.getItem(BOOKING_KEY) ?? ""]).size);
    } catch {
      setBytes(0);
    }
  }, [data]);

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">{bc("adm.dev.title")}</h1>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button variant="ghost" className={btnPrimary} onClick={() => setConfirm("sample")}>{dc("demoLoad")}</Button>
        <Button variant="ghost" className={btnOutline} onClick={download}>{bc("adm.dev.export")}</Button>
        <Button variant="ghost" className={btnOutline} onClick={() => fileRef.current?.click()}>{bc("adm.dev.import")}</Button>
        <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ""; }} />
        <Button variant="ghost" className={btnDanger} onClick={() => setConfirm("reset")}>{bc("adm.dev.reset")}</Button>
      </div>

      <section className="mt-8 max-w-md rounded-md border border-border bg-card p-4 text-sm">
        <h2 className="font-medium">{bc("adm.dev.storage")}</h2>
        <dl className="mt-2 space-y-1 text-muted-foreground">
          <div className="flex justify-between"><dt>{ui('Key')}</dt><dd className="font-mono text-xs">{BOOKING_KEY}</dd></div>
          <div className="flex justify-between"><dt>{ui('Size')}</dt><dd>{bytes === null ? "…" : `${(bytes / 1024).toFixed(1)} ${ui("KB")}`}</dd></div>
          <div className="flex justify-between"><dt>{ui('Categories / rooms')}</dt><dd>{data.categories.length} / {data.rooms.length}</dd></div>
          <div className="flex justify-between"><dt>{ui('Reservations')}</dt><dd>{data.reservations.length}</dd></div>
          <div className="flex justify-between"><dt>{ui('Payments')}</dt><dd>{data.payments.length}</dd></div>
          <div className="flex justify-between"><dt>{ui('Audit events')}</dt><dd>{data.audit.length}</dd></div>
        </dl>
      </section>

      <section className="mt-8 max-w-2xl">
        <h2 className="font-display text-xl">{bc("adm.dev.emails")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{bc("adm.dev.emailNote")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {EMAIL_TEMPLATES.map((t) => (
            <Button variant="ghost" key={t} className={btnOutline} onClick={() => setEmail(t)}>{ui(t)}</Button>
          ))}
        </div>
        {email && (
          <div className="mt-4 rounded-md border border-dashed border-copper/50 bg-accent/30 p-4 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-accent-foreground">{ui('UNSENT PREVIEW — development only')}</p>
            <p className="mt-2 font-medium">{ui("Subject")}: {ui(email)} — {ui("Siwa Palace")}</p>
            <p className="mt-2 text-muted-foreground">
              {ui("Email preview body")}
            </p>
            <Button variant="ghost" className={btnOutline + " mt-3"} onClick={() => setEmail(null)}>✕</Button>
          </div>
        )}
      </section>

      {confirm && (
        <ConfirmDialog
          message={confirm === "reset" ? bc("adm.dev.confirmReset") : dc("demoConfirm")}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            try {
              if (confirm === 'sample') {
                const seed = seedBookingData();
                update(d => enrichBookingDemo({...d,
                  categories:[...d.categories,...seed.categories.filter(x=>!d.categories.some(y=>y.id===x.id))],
                  rooms:[...d.rooms,...seed.rooms.filter(x=>!d.rooms.some(y=>y.id===x.id))],
                  ratePlans:[...d.ratePlans,...seed.ratePlans.filter(x=>!d.ratePlans.some(y=>y.id===x.id))]}));
                updateSite(d=>enrichEditorialDemo(d));
              } else resetBooking(false);
            } catch { show(dc('failed')); setConfirm(null); return; }
            setConfirm(null);
            update((d) => d);
            show("✓");
          }}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}
