import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The server caps checkout guest fields (name 120, email 254, special
// requests 1,000). The form declared none of those limits, so an
// over-long value passed the client, burned the single-use captcha,
// and came back as a generic error: guest.requests had no field-error
// mapping at all. A restored draft can also exceed the requests cap
// (the draft schema allows 4,000), so the length is checked on the
// field before submit as well as capped while typing.
const checkout = readFileSync(join(process.cwd(), "src/routes/book.checkout.tsx"), "utf8");

describe("checkout field limits match the server caps", () => {
  it("name, email, and requests stop typing at the server maximum", () => {
    expect(checkout).toContain("maxLength={120}");
    expect(checkout).toContain("maxLength={254}");
    expect(checkout).toContain("maxLength={1000}");
  });

  it("over-long requests fail on the field before the captcha is spent", () => {
    expect(checkout).toContain("g.requests.trim().length > 1000");
    expect(checkout).toContain('field.path === "guest.requests"');
    expect(checkout).toContain('aria-describedby={fieldErrors.requests ? "g-req-error"');
  });

  it("every booking locale carries the requests error copy", () => {
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"]) {
      const dict = readFileSync(
        join(process.cwd(), `src/lib/booking/copy-dicts/${lang}.ts`),
        "utf8",
      );
      expect(dict, lang).toContain('"bk.details.errRequests"');
    }
  });
});
