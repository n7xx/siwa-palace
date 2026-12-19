import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const callback = readFileSync("src/routes/auth.callback.tsx", "utf8");
const authForm = readFileSync("src/components/AuthForm.tsx", "utf8");
const contracts = readFileSync("src/lib/api/contracts.ts", "utf8");
const contractsCore = readFileSync("src/lib/api/contracts-core.ts", "utf8");

describe("production Google sign-in callback", () => {
  it("preserves the return target through the provider callback", () => {
    expect(authForm).toContain("/auth/callback?next=${encodeURIComponent(next)}");
    // Error callback appends with & when next is present, ? when absent.
    expect(authForm).toContain(
      'const errorCallback = `${callback}${next ? "&" : "?"}error=provider`;',
    );
  });

  it("does not wait behind a second identity refresh when SSR identity exists", () => {
    expect(callback).toContain("if (user) {");
    expect(callback).not.toContain("user && !loading");
    expect(callback).not.toContain("15_000");
  });

  it("retries session identity with bounded timeouts before failing", () => {
    expect(callback).toContain("MAX_IDENTITY_ATTEMPTS = 3");
    expect(callback).toContain("refreshIdentity(4_000)");
    expect(contractsCore).toContain("boundedTimeoutMs");
  });

  it("bounds starting the provider redirect", () => {
    expect(contracts).toContain('"/auth/sign-in/social"');
    expect(contracts).toContain("timeoutMs: 10_000");
  });
});
