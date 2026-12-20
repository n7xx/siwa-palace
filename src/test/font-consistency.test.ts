import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("site font consistency", () => {
  it("defines one direction-aware site font", () => {
    const styles = read("src/styles.css");

    expect(styles).toContain("--font-site: var(--font-body);");
    expect(styles).toContain('html[dir="rtl"] {\n  --font-site: "Tajawal", var(--font-body);');
    expect(styles).toContain("font-family: var(--font-site);");
  });

  it("forces portalled popup surfaces onto the site font", () => {
    const styles = read("src/styles.css");

    for (const selector of [
      "[data-sonner-toaster]",
      "[data-sonner-toast]",
      "[data-radix-popper-content-wrapper]",
      "[data-radix-menu-content]",
      "[data-radix-select-viewport]",
      "[cmdk-root]",
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[role="menu"]',
      '[role="listbox"]',
      '[role="tooltip"]',
      ".premium-toast",
      ".premium-admin-toast",
      ".premium-dialog",
      ".premium-popover",
      ".admin-notification-panel",
      ".admin-export-panel",
    ]) {
      expect(styles, selector).toContain(selector);
    }

    expect(styles).toContain(
      ":where(button, input, select, textarea, optgroup, option, h1, h2, h3, h4, h5, h6)",
    );
    expect(styles).toContain("):not(\n    .font-display\n  ):not(.font-mono)");
  });

  it("does not let Sonner or admin headings fall back to another stack", () => {
    expect(read("src/components/ui/sonner.tsx")).toContain('fontFamily: "var(--font-site)"');
    expect(read("src/admin.css")).not.toContain("font-family: var(--font-body);");
    expect(read("src/admin.css")).toContain("font-family: var(--font-site);");
  });
});
