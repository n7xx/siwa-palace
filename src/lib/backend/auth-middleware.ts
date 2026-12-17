import { createMiddleware } from "@tanstack/react-start";

/**
 * Browser side of server-function calls. Identity is the independent
 * backend's httpOnly session cookie, which server functions read from
 * the request, so there is no bearer token to attach.
 */
export const attachSessionAuth = createMiddleware({ type: "function" }).client(async ({ next }) =>
  next({ headers: {} }),
);
