import type { Pool } from "pg";
import type { Auth } from "../auth.js";
import type { BackendConfig } from "../config.js";
import type { Db } from "../db/index.js";

/** Returns true only when the captcha token is valid; absent = fail closed. */
export type CaptchaVerifier = (token: string, remoteIp: string) => Promise<boolean>;

export interface RouteContext {
  config: BackendConfig;
  pool: Pool;
  db: Db;
  auth: Auth;
  captchaVerifier?: CaptchaVerifier;
}
