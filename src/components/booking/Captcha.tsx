import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCaptchaConfig } from "@/lib/backend/captcha.functions";
import { independentApiEnabled } from "@/lib/api/config";
import { useReservationCopy } from "@/lib/booking/reservation-copy";
import { useI18n } from "@/lib/i18n";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      remove: (id: string) => void;
      reset: (id: string) => void;
    };
  }
}

export function useCaptchaConfig() {
  return useQuery({
    queryKey: ["captcha-config"],
    queryFn: async () => {
      // Cutover mode: the site key is public and build-time configured;
      // the secret lives only on the independent backend.
      if (independentApiEnabled()) {
        const siteKey = import.meta.env["VITE_TURNSTILE_SITE_KEY"] as string | undefined;
        return { siteKey: siteKey || null, configured: !!siteKey };
      }
      return getCaptchaConfig();
    },
    staleTime: 3_600_000,
  });
}

let scriptPromise: Promise<void> | null = null;
function loadScript() {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** Cloudflare Turnstile widget. `resetKey` changes force a fresh single-use token after each submission. */
export function Captcha({
  siteKey,
  action,
  onToken,
  resetKey = 0,
}: {
  siteKey: string;
  action: string;
  onToken: (token: string) => void;
  resetKey?: number;
}) {
  const rc = useReservationCopy();
  const { lang } = useI18n();
  const labelId = useId();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onToken);
  cb.current = onToken;
  useEffect(() => {
    let id: string | undefined;
    let cancelled = false;
    cb.current("");
    setState("loading");
    loadScript()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        ref.current.replaceChildren();
        let failed = false;
        id = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          action,
          theme: "auto",
          language: lang === "ar" ? "ar" : lang,
          size: window.innerWidth < 340 ? "compact" : "flexible",
          callback: (t: string) => {
            setState("ready");
            cb.current(t);
          },
          "before-interactive-callback": () => setState("ready"),
          "expired-callback": () => cb.current(""),
          "timeout-callback": () => {
            failed = true;
            setState("error");
            cb.current("");
          },
          "unsupported-callback": () => {
            failed = true;
            setState("error");
            cb.current("");
          },
          "error-callback": () => {
            failed = true;
            setState("error");
            cb.current("");
          },
        });
        if (!failed) setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
        cb.current("");
      });
    return () => {
      cancelled = true;
      if (id && window.turnstile) window.turnstile.remove(id);
      ref.current?.replaceChildren();
    };
  }, [siteKey, action, resetKey, lang]);
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-busy={state === "loading"}
      className="max-w-full rounded-xl border border-border bg-muted/30 p-3"
    >
      <p id={labelId} className="mb-2 text-sm font-medium">
        {rc("captchaLabel")}
      </p>
      <div
        ref={ref}
        className={
          state === "loading"
            ? "min-h-[65px] max-w-full animate-pulse overflow-hidden rounded-lg bg-muted"
            : "min-h-[65px] max-w-full overflow-hidden rounded-lg"
        }
      />
      {state === "error" && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {rc("captcha_unavailable")}
        </p>
      )}
    </div>
  );
}
