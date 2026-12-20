import { describe, expect, it } from "vitest";
import { INDEXNOW_KEY, INDEXNOW_KEY_PATH } from "@/lib/indexnow";
import { crawlerResponse } from "@/lib/security-headers.server";
describe("IndexNow", () => {
  it("serves key only on indexable production", async () => {
    expect(INDEXNOW_KEY).toMatch(/^[A-Za-z0-9-]{8,128}$/);
    const prod = crawlerResponse(new Request(`https://siwapalace.com${INDEXNOW_KEY_PATH}`), {
      APP_ENV: "production",
    });
    expect(prod?.status).toBe(200);
    expect(await prod?.text()).toBe(INDEXNOW_KEY);
    const staging = crawlerResponse(
      new Request(`https://staging.siwapalace.com${INDEXNOW_KEY_PATH}`),
      { APP_ENV: "staging" },
    );
    expect(staging?.status).toBe(404);
  });
});
