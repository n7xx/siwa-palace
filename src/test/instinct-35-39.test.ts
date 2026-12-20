import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Instinct #35-39 (88-item list): deposit rows, dark stepper contrast,
// footer credit, category save truthfulness, 43-language editor.
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("instinct 35-39", () => {
  it("#35 deposit row: room name, percent label, always a computed example", () => {
    const rates = src("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain('pickAdminName(c.name, lang) || dc("unnamedRoom")');
    expect(rates).toContain('bc("bk.rate.roomDeposit")} %');
    expect(rates).toContain("examplePlan ? planHeadlineMinor(examplePlan) : 10000");
    expect(rates).not.toContain("examplePlan && pct > 0");
  });
  it("#36 stepper: active prominent, inactive dark-mode contrast classes", () => {
    const j = src("src/components/booking/BookingJourney.tsx");
    expect(j).toContain("bg-copper text-copper-foreground");
    expect(j).toContain("dark:border-foreground/75");
    expect(j).toContain("dark:bg-foreground/75");
    expect(j).toContain('aria-current={state === "current" ? "step" : undefined}');
  });
  it("#37 footer names 4 Creative with its link, no dangling credit", () => {
    const chrome = src("src/components/SiteChrome.tsx");
    expect(chrome).toContain("https://www.facebook.com/4crevtive");
    expect(chrome).toContain(">4 Creative</span>");
    expect(chrome).not.toContain("Crafted with love and passion by</");
  });
  it("#38 category save closes modal, confirms, recovered refresh is named", () => {
    const inv = src("src/routes/_authenticated/admin.inventory.tsx");
    expect(inv).toContain("if (r?.ok) setEditCat(null)");
    expect(inv).toContain('r.recovered ? dc("categorySavedRefresh") : (success ?? o("saved"))');
  });
  it("#39 primary languages only by default, missing warning after save/open", () => {
    const ui = src("src/components/admin/AdminUI.tsx");
    expect(ui).toContain("const [showAllLangs, setShowAllLangs] = useState(false)");
    expect(ui).toContain("showAllLangs ? LANGUAGES : primaryLangs");
    expect(ui).toContain("missing.includes(l.code) && (showAllLangs || error)");
  });
});
