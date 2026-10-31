import { useState } from "react";
import { ArrowUpRight, Copy, Mail, MessageSquare, UserRound, Phone, PenLine, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCopy } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { contactMessageSchema } from "@/lib/contact-message";

export function ContactForm() {
  const c = useCopy();
  const ct = useStore().data.settings.contact;
  const [form, setForm] = useState({ name: "", email: "", phone: "", subject: "", message: "" });
  const [errors, setErrors] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const update = (key: keyof typeof form, value: string) => { setForm(f => ({ ...f, [key]: value })); setErrors([]); };
  const summary = `${form.subject}\n\n${c("req.name")}: ${form.name}\n${c("req.email")}: ${form.email}${form.phone ? `\n${c("contact.phone")}: ${form.phone}` : ""}\n\n${form.message}`;
  return <div className="contact-form pt-7">
    <span className="grid size-12 place-items-center rounded-lg bg-secondary/50 text-primary"><MessageSquare size={24} strokeWidth={1.5} aria-hidden /></span>
    <h2 className="mt-5 font-display text-3xl leading-tight sm:text-4xl">{c("contact.formTitle")}</h2>
    <p className="mt-3 max-w-xl text-muted-foreground">{c("contact.formNote")}</p>
    {ready ? <div className="mt-8">
      <h3 tabIndex={-1} className="flex items-center gap-3 font-display text-2xl" role="status"><CheckCircle2 className="shrink-0 text-primary" aria-hidden />{c("contact.ready")}</h3>
      <pre className="mt-5 whitespace-pre-wrap break-words rounded-lg border border-border bg-card p-5 font-body text-base">{summary}</pre>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button onClick={async () => { try { await navigator.clipboard.writeText(summary); setCopyState("copied"); } catch { setCopyState("failed"); } }}><Copy aria-hidden />{copyState === "copied" ? c("req.copied") : c("req.copy")}</Button>
        {ct.email && <Button asChild variant="outline"><a href={`mailto:${encodeURIComponent(ct.email)}?subject=${encodeURIComponent(form.subject)}&body=${encodeURIComponent(summary)}`}><Mail aria-hidden />{c("req.emailLodge")}</a></Button>}
        <Button variant="ghost" onClick={() => { setReady(false); setCopyState("idle"); }}>{c("req.edit")}</Button>
      </div>
      {copyState === "failed" && <p role="alert" className="mt-3 text-sm text-destructive">{c("contact.copyFailed")}</p>}
    </div> : <form noValidate className="mt-8 grid gap-5 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); const parsed = contactMessageSchema.safeParse(form); if (!parsed.success) { setErrors(parsed.error.issues.map(i => String(i.path[0]))); return; } setForm(parsed.data); setReady(true); }}>
      {([{ key: "name", label: "req.name", type: "text", max: 100, auto: "name", icon: UserRound }, { key: "email", label: "req.email", type: "email", max: 254, auto: "email", icon: Mail }, { key: "phone", label: "req.phone", type: "tel", max: 30, auto: "tel", icon: Phone }, { key: "subject", label: "contact.subject", type: "text", max: 120, auto: "off", icon: PenLine }] as const).map(f => <div key={f.key} className="min-w-0">
        <label htmlFor={`contact-${f.key}`} className="mb-2 block text-sm font-medium">{c(f.label)}</label>
        <div className="relative"><f.icon className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground" aria-hidden /><input id={`contact-${f.key}`} className="public-form-field ps-11" type={f.type} autoComplete={f.auto} maxLength={f.max} value={form[f.key]} required={f.key !== "phone"} aria-invalid={errors.includes(f.key)} aria-describedby={errors.includes(f.key) ? "contact-errors" : undefined} onChange={e => update(f.key, e.target.value)} /></div>
      </div>)}
      <div className="sm:col-span-2"><label htmlFor="contact-message" className="mb-2 block text-sm font-medium">{c("contact.message")}</label><textarea id="contact-message" rows={6} required maxLength={2000} className="public-form-field resize-y" value={form.message} onChange={e => update("message", e.target.value)} aria-invalid={errors.includes("message")} aria-describedby="contact-count contact-errors" /><p id="contact-count" className="mt-2 text-end text-xs text-muted-foreground">{form.message.length} / 2,000</p></div>
      {errors.length > 0 && <p id="contact-errors" role="alert" className="text-sm text-destructive sm:col-span-2">{c("contact.invalid")}</p>}
      <div className="border-t border-border pt-5 sm:col-span-2"><Button type="submit" variant="hospitality" className="h-auto min-h-12 w-full justify-between whitespace-normal px-5 py-3 sm:w-auto sm:gap-8">{c("contact.prepare")}<ArrowUpRight className="rtl:-scale-x-100" aria-hidden /></Button></div>
    </form>}
  </div>;
}