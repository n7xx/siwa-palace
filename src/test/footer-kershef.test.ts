import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { copyFor } from "@/lib/site-copy";
import * as ar from "@/lib/tuple-copy/ar";

const read = (path: string) => readFileSync(path, "utf8");

describe("footer headings and kershef photography", () => {
  it("keeps display type on the booking call-to-action only", () => {
    const css = read("src/styles.css");
    const chrome = read("src/components/SiteChrome.tsx");

    expect(css).not.toContain(".public-page-shell footer h2");
    expect(css).toContain(".public-page-shell footer .footer-plan-title");
    expect(css).toContain(".public-page-shell footer .footer-heading");
    expect(css).toContain("word-break: normal");
    expect(chrome.match(/className="footer-heading"/g)).toHaveLength(3);
    expect(chrome).toContain('className="footer-plan-title');
  });

  it("shows credited kershef walls in the craft sections", () => {
    const editorial = read("src/components/Editorial.tsx");
    const about = read("src/routes/about.tsx");
    const home = read("src/routes/index.tsx");
    const sources = read("src/routes/image-sources.tsx");

    expect(editorial).toContain("siwa-kershef-clear-540.webp");
    expect(editorial).toContain("siwa-kershef-clear-720.webp");
    expect(editorial).toContain("siwa-kershef-clear.webp");
    expect(editorial).toContain("width={900}");
    expect(editorial).toContain("height={1200}");
    expect(about).toContain("<KershefFigure");
    expect(home).toContain("<KershefFigure");
    expect(about).not.toContain("const storyPhoto");
    expect(sources).toContain("Shali_Fortress001.jpg");
    expect(ar.siteData["home.storyPhotoCaption"]).toContain("جدران الكرشيف");
    expect(ar.siteData["home.storyPhotoCaption"]).toContain("ملكية عامة");
    expect(copyFor("en", "home.storyPhotoCaption")).toContain("public domain");
    expect(ar.interfaceData["Images are resized and converted to WebP."]).toContain("WebP");
    expect(ar.interfaceData["Images are resized and converted to WebP."]).not.toContain(
      "الترجمة مش متاحة",
    );
  });
});
