import type { Pool } from "pg";
import type { Auth } from "../auth.js";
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
  captchaVerifier?: CaptchaVerifier;
  /** Official dummy-token mode; only ever set on explicit staging. */
  captchaTestMode?: boolean;
}
