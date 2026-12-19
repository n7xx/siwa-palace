import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCaptchaConfig } from "@/lib/backend/captcha.functions";
import { independentApiEnabled } from "@/lib/api/config";
import { useReservationCopy } from "@/lib/booking/reservation-copy";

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
  const labelId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onToken);
  cb.current = onToken;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let id: string | undefined;
    let cancelled = false;
    cb.current("");
    setFailed(false);
    loadScript()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        id = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          action,
          size: "flexible",
          appearance: "always",
          callback: (t: string) => cb.current(t),
          "expired-callback": () => cb.current(""),
          "error-callback": () => {
            cb.current("");
            setFailed(true);
          },
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
        cb.current("");
      });
    return () => {
      cancelled = true;
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [siteKey, action, resetKey]);
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="w-full max-w-full overflow-hidden rounded-xl border border-border bg-muted/30 p-3"
    >
      <p id={labelId} className="mb-2 text-sm font-medium">
        {rc("captchaLabel")}
      </p>
      <div
        ref={ref}
        className="min-h-[65px] w-full max-w-full overflow-hidden [&_iframe]:max-w-full"
      />
      {failed && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {rc("captcha_unavailable")}
        </p>
      )}
    </div>
  );
}
