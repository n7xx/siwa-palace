import { describe, expect, it } from "vitest";
import { isStaleChunkError, shouldReloadForStaleChunk } from "@/lib/stale-chunk-reload";

describe("blank page after a new version", () => {
  it("recognises a page file that no longer exists", () => {
    expect(
      isStaleChunkError(
        new TypeError(
          "Failed to fetch dynamically imported module: /src/routes/book.checkout.tsx?tsr-split=component",
        ),
      ),
    ).toBe(true);
    expect(isStaleChunkError(new Error("Guest authentication provider is missing"))).toBe(false);
  });
  it("reloads once, then not again within 30 seconds", () => {
    expect(shouldReloadForStaleChunk(null, 1_000_000)).toBe(true);
    expect(shouldReloadForStaleChunk(1_000_000, 1_020_000)).toBe(false);
    expect(shouldReloadForStaleChunk(1_000_000, 1_031_000)).toBe(true);
  });
});
