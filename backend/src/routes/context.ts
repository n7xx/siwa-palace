import type { Pool } from "pg";
import type { Auth, Mailer } from "../auth.js";
import type { BackendConfig } from "../config.js";
import type { Db } from "../db/index.js";
import type { OutboxMailer } from "../email.js";
import type { EventHub } from "../events.js";
import type { StorageService } from "../storage.js";

/** Returns true only when the captcha token is valid; absent = fail closed. */
export type CaptchaVerifier = (token: string, remoteIp: string) => Promise<boolean>;

export interface RouteContext {
  config: BackendConfig;
  pool: Pool;
  db: Db;
  auth: Auth;
  storage: StorageService;
  events: EventHub;
  /** Direct provider mailer for token-bearing mail that must never enter the outbox. */
  outboxMailer: OutboxMailer;
  /**
   * Direct auth mailer (verify/reset/change-email). Token URLs go to
   * the recipient only; any outbox record it writes carries no token.
   */
  authMailer: Mailer;
  /**
   * False when no real provider is configured and authMailer only
   * records intent. Flows that must actually deliver a token (email
   * change) refuse up front instead of pretending mail was sent.
   */
  authMailerConfigured: boolean;
  captchaVerifier?: CaptchaVerifier;
  /** Official dummy-token mode; only ever set on explicit staging. */
  captchaTestMode?: boolean;
}
