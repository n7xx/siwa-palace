import type { FastifyInstance } from "fastify";
import { parseProviderEmailEvent, type EmailOutboxDispatcher } from "../email.js";
import { verifyResendWebhookSignature } from "../email-webhook.js";
import { deny } from "../identity.js";
import type { RouteContext } from "./context.js";

export interface WebhookRouteContext extends RouteContext {
  emailOutbox: EmailOutboxDispatcher;
}

/**
 * Provider webhooks. The Resend endpoint is authenticated by its Svix
 * signature over the raw body instead of a session or Origin (the origin
 * guard in app.ts exempts exactly this path). Without a configured signing
 * secret the route fails closed with 503, so deploying this code records
 * nothing until the owner creates the Resend endpoint and sets
 * RESEND_WEBHOOK_SECRET. Unknown event types (opens, clicks) are acked and
 * ignored so the provider stops retrying them.
 */
export function registerWebhookRoutes(app: FastifyInstance, ctx: WebhookRouteContext): void {
  // Encapsulated context: the raw-string JSON parser applies only here, so
  // signature verification sees the exact bytes Resend signed. Every other
  // route keeps Fastify's parsed-JSON behavior.
  void app.register(async (instance) => {
    instance.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) =>
      done(null, body),
    );
    instance.post("/api/webhooks/resend", async (req, reply) => {
      const secret = ctx.config.email?.resendWebhookSecret;
      if (!secret) return deny(reply, 503, "webhook_not_configured");
      const rawBody = typeof req.body === "string" ? req.body : "";
      const verified = verifyResendWebhookSignature({
        secret,
        rawBody,
        headers: {
          id: req.headers["svix-id"],
          timestamp: req.headers["svix-timestamp"],
          signature: req.headers["svix-signature"],
        },
      });
      if (!verified) return deny(reply, 401, "invalid_signature");
      let payload: unknown;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return deny(reply, 400, "invalid_payload");
      }
      const event = parseProviderEmailEvent(payload);
      if (!event) return { received: true, ignored: true };
      const result = await ctx.emailOutbox.recordProviderEvent(event);
      return { received: true, ...result };
    });
  });
}
