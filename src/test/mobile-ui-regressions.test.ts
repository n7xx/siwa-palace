import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("mobile UI regressions from iPhone screenshots", () => {
  it("keeps phone defaults in the base layer so image utilities win", () => {
    const css = read("src/styles.css");
    // Unlayered `img { height: auto }` on phones overrode h-full/h-11
    // utilities: card photos left empty space underneath and the
    // 4 Creative footer logo rendered at natural size.
    expect(css).not.toMatch(/img \{[^}]*height: auto;/);
    expect(css).toContain("@layer base {\n@media (max-width: 767px) {");
  });

  it("starts every new page at the top instantly", () => {
    const router = read("src/router.tsx");
    expect(router).toContain("scrollRestoration: true");
    expect(router).toContain('scrollRestorationBehavior: "instant"');
  });

  it("enables iOS safe-area insets", () => {
    expect(read("src/routes/__root.tsx")).toContain("viewport-fit=cover");
  });

  it("keeps the 4 Creative footer credit compact and wrapping cleanly", () => {
    const chrome = read("src/components/SiteChrome.tsx");
    expect(chrome).toContain("max-w-full flex-wrap items-center justify-center");
    expect(chrome).toContain("h-10 w-auto max-w-16 shrink-0 object-contain");
  });
});
