import { useState } from "react";
import {
  ArrowUpRight,
  Mail,
  MessageSquare,
  UserRound,
  Phone,
  PenLine,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/FormError";
import { useCopy } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { contactMessageSchema } from "@/lib/contact-message";
import { Captcha, useCaptchaConfig } from "@/components/booking/Captcha";
import { useReservationCopy } from "@/lib/booking/reservation-copy";
import { independentApiEnabled } from "@/lib/api/config";
import { ApiError } from "@/lib/api/client";
import { apiSubmitContact } from "@/lib/api/contracts";

const EMPTY = { name: "", email: "", phone: "", subject: "", message: "" };

export function ContactForm() {
  const c = useCopy();
  const rc = useReservationCopy();
  const ct = useStore().data.settings.contact;
  const captchaConfig = useCaptchaConfig();
  const siteKey = captchaConfig.data?.configured ? captchaConfig.data.siteKey : null;
  const captchaOffline = captchaConfig.isError || (captchaConfig.isSuccess && !siteKey);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [token, setToken] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const update = (key: keyof typeof form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors([]);
    setFailure(null);
  };
  // Captcha and send failures are not tied to one field, so focus moves
  // to the alert itself instead of staying on the submit button.
  const fail = (message: string) => {
    setFailure(message);
    requestAnimationFrame(() => document.getElementById("contact-failure")?.focus());
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const parsed = contactMessageSchema.safeParse(form);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((i) => String(i.path[0]));
      setErrors(fields);
      document.getElementById(`contact-${fields[0]}`)?.focus();
      return;
    }
    if (captchaOffline) {
      fail(rc("captcha_unavailable"));
      return;
    }
    if (!token) {
      fail(rc("captcha"));
      return;
    }
    setSending(true);
    try {
      if (independentApiEnabled()) {
        // Honeypot submissions are silently dropped, as on the legacy path.
        if (!honeypot) {
          await apiSubmitContact({
            ...parsed.data,
            captchaToken: token,
            clientRequestId: requestId,
          });
        }
        setSent(true);
        setForm(EMPTY);
        setRequestId(crypto.randomUUID());
        return;
      }
      fail(c("contact.sendFailed"));
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      fail(
        code === "captcha_not_configured"
          ? rc("captcha_unavailable")
          : code === "captcha_failed"
            ? rc("captcha")
            : code === "rate_limited"
              ? rc("rate_limited")
              : c("contact.sendFailed"),
      );
    } finally {
      setSending(false);
      setCaptchaReset((n) => n + 1);
    }
  };

  return (
    <div className="contact-form pt-7">
      <span className="grid size-12 place-items-center rounded-lg bg-secondary/50 text-primary">
        <MessageSquare size={24} strokeWidth={1.5} aria-hidden />
      </span>
      <h2 className="mt-5 font-display text-3xl leading-tight sm:text-4xl">
        {c("contact.formTitle")}
      </h2>
      <p className="mt-3 max-w-xl text-muted-foreground">{c("contact.formNote")}</p>
      {sent ? (
        <div className="mt-8" role="status">
          <h3 className="flex items-center gap-3 font-display text-2xl">
            <CheckCircle2 className="shrink-0 text-primary" aria-hidden />
            {c("contact.ready")}
          </h3>
          <p className="mt-3 text-muted-foreground">{c("contact.receivedNote")}</p>
          <Button className="mt-5" variant="outline" onClick={() => setSent(false)}>
            {c("contact.another")}
          </Button>
        </div>
      ) : (
        <form
          noValidate
          className="relative mt-8 grid gap-5 sm:grid-cols-2"
          onSubmit={(e) => void submit(e)}
        >
          {errors.length > 0 && (
            <p id="contact-errors" role="alert" className="text-sm text-destructive sm:col-span-2">
              {c("contact.invalid")}
            </p>
          )}
          {(
            [
              {
                key: "name",
                label: "req.name",
                type: "text",
                max: 100,
                auto: "name",
                icon: UserRound,
              },
              {
                key: "email",
                label: "req.email",
                type: "email",
                max: 254,
                auto: "email",
                icon: Mail,
              },
              { key: "phone", label: "req.phone", type: "tel", max: 30, auto: "tel", icon: Phone },
              {
                key: "subject",
                label: "contact.subject",
                type: "text",
                max: 120,
                auto: "off",
                icon: PenLine,
              },
            ] as const
          ).map((f) => (
            <div key={f.key} className="min-w-0">
              <label htmlFor={`contact-${f.key}`} className="mb-2 block text-sm font-medium">
                {c(f.label)}{" "}
                {f.key === "phone" ? (
                  <span className="font-normal text-muted-foreground">
                    ({c("contact.optional")})
                  </span>
                ) : (
                  <span aria-hidden className="text-destructive">
                    *
                  </span>
                )}
              </label>
              <div className="relative">
                <f.icon
                  className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                  aria-hidden
                />
                <input
                  id={`contact-${f.key}`}
                  className="public-form-field ps-11"
                  type={f.type}
                  autoComplete={f.auto}
                  maxLength={f.max}
                  value={form[f.key]}
                  required={f.key !== "phone"}
                  aria-required={f.key !== "phone"}
                  aria-invalid={errors.includes(f.key)}
                  aria-describedby={errors.includes(f.key) ? `contact-${f.key}-error` : undefined}
                  onChange={(e) => update(f.key, e.target.value)}
                />
              </div>
              <FormError
                id={`contact-${f.key}-error`}
                message={errors.includes(f.key) ? c("contact.invalid") : undefined}
              />
            </div>
          ))}
          <div className="sm:col-span-2">
            <label htmlFor="contact-message" className="mb-2 block text-sm font-medium">
              {c("contact.message")}{" "}
              <span aria-hidden className="text-destructive">
                *
              </span>
            </label>
            <textarea
              id="contact-message"
              rows={6}
              required
              maxLength={2000}
              className="public-form-field resize-y"
              value={form.message}
              onChange={(e) => update("message", e.target.value)}
              aria-invalid={errors.includes("message")}
              aria-describedby={
                errors.includes("message") ? "contact-count contact-message-error" : "contact-count"
              }
            />
            <FormError
              id="contact-message-error"
              message={errors.includes("message") ? c("contact.invalid") : undefined}
            />
            <p id="contact-count" className="mt-2 text-end text-xs text-muted-foreground">
              {form.message.length} / 2,000
            </p>
          </div>
          <div aria-hidden="true" hidden className="hidden">
            <label htmlFor="contact-website">Website</label>
            <input
              id="contact-website"
              name="website"
              type="text"
              data-honeypot="true"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            {siteKey ? (
              <Captcha
                siteKey={siteKey}
                action="contact"
                resetKey={captchaReset}
                onToken={setToken}
              />
            ) : captchaOffline ? (
              <p
                role="status"
                className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground"
              >
                {rc("captcha_unavailable")}
                {ct.email ? (
                  <>
                    {" "}
                    <a className="underline" href={`mailto:${ct.email}`}>
                      {ct.email}
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
          {failure && (
            <p
              id="contact-failure"
              tabIndex={-1}
              role="alert"
              className="text-sm text-destructive outline-none sm:col-span-2"
            >
              {failure}
            </p>
          )}
          <div className="border-t border-border pt-5 sm:col-span-2">
            <Button
              type="submit"
              variant="hospitality"
              disabled={sending || captchaOffline}
              className="h-auto min-h-12 w-full justify-between whitespace-normal px-5 py-3 sm:w-auto sm:gap-8"
            >
              {sending ? c("contact.sending") : c("contact.prepare")}
              <ArrowUpRight className="rtl:-scale-x-100" aria-hidden />
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
