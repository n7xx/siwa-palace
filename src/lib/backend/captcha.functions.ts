import { createServerFn } from "@tanstack/react-start";

/** The Turnstile site key is public by design; the secret never leaves the server. */
export const getCaptchaConfig = createServerFn({ method: "GET" }).handler(async () => ({
  siteKey: process.env["TURNSTILE_SITE_KEY"] ?? null,
  configured: !!process.env["TURNSTILE_SITE_KEY"] && !!process.env["TURNSTILE_SECRET_KEY"],
}));
