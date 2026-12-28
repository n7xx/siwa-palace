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
    expect(css).toMatch(/@layer base \{\s*@media \(max-width: 767px\)/);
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
  it("keeps every admin header action inside phone widths", () => {
    const admin = read("src/routes/_authenticated/admin.tsx");
    // Text labels on back-to-site/sign-out pushed the language switcher
    // past the screen edge on phones; icons stay, labels return at 640px.
    expect(admin).toContain('hidden min-[640px]:inline">{t("admin.backToSite")}');
    expect(admin).toContain('hidden min-[640px]:inline">{dc("signOut")}');
    expect(admin).toContain("flex min-w-0 items-center gap-1.5 sm:gap-2");
  });
});
