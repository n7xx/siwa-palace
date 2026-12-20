import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createXlsx, inExportRange, printReportHtml } from "@/lib/admin-export";
import { adminPageAccess } from "@/lib/admin-access";

describe("admin Excel and PDF exports", () => {
  it("creates a real xlsx zip with workbook and worksheet parts", () => {
    const bytes = createXlsx([
      {
        name: "الحجوزات",
        columns: ["المرجع", "الإجمالي"],
        rows: [
          ["SP-1", 126.54],
          ["=formula", 1],
        ],
      },
      { name: "الحجوزات", columns: ["x"], rows: [] },
    ]);
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("xl/workbook.xml");
    expect(text).toContain("xl/worksheets/sheet1.xml");
    expect(text).toContain("SP-1");
    expect(text).toContain("&apos;=formula");
    expect(text).toContain("الحجوزات 2");
  });

  it("prints an Arabic RTL report with escaped cells and Cairo time", () => {
    const html = printReportHtml(
      "الحجوزات",
      [{ name: "الحجوزات", columns: ["الضيف"], rows: [["<script>alert(1)</script>"]] }],
      "ar",
      { from: "2026-12-01", to: "2026-12-31" },
    );
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("بتوقيت القاهرة");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>alert");
  });

  it("filters inclusive date ranges", () => {
    expect(inExportRange("2026-12-01T10:00:00Z", { from: "2026-12-01", to: "2026-12-31" })).toBe(
      true,
    );
    expect(inExportRange("2027-01-01", { from: "2026-12-01", to: "2026-12-31" })).toBe(false);
    expect(inExportRange(null, { from: "", to: "" })).toBe(true);
  });

  it("separates closures from inventory in nav, route and access", () => {
    const admin = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
    const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
    const closures = readFileSync("src/routes/_authenticated/admin.closures.tsx", "utf8");
    expect(admin).toContain('to: "/admin/closures"');
    expect(admin).not.toContain('hash: "room-closures"');
    expect(closures).toContain('<InventoryPage mode="closures" />');
    expect(inventory).toContain("{closuresMode && (");
    expect(inventory).toContain("{!closuresMode && (");
    expect(adminPageAccess("/admin/closures", ["staff"])).toBe("allowed");
    expect(adminPageAccess("/admin/closures", ["viewer"])).toBe("allowed");
  });

  it("puts export controls on every dashboard section and audits exports server-side", () => {
    for (const file of [
      "admin.index",
      "admin.reservations",
      "admin.deposits",
      "admin.inventory",
      "admin.rates",
      "admin.payments",
      "admin.messages",
      "admin.support",
      "admin.gallery",
      "admin.settings",
      "admin.users",
      "admin.emails",
      "admin.integrations",
      "admin.audit",
    ]) {
      expect(readFileSync(`src/routes/_authenticated/${file}.tsx`, "utf8"), file).toContain(
        "AdminExportButtons",
      );
    }
    const exportUi = readFileSync("src/components/admin/AdminExportButtons.tsx", "utf8");
    expect(exportUi).toContain('data-export-premium="true"');
    expect(exportUi).toContain("from-copper to-primary");
    expect(exportUi).toContain("excelDesc");
    expect(exportUi).toContain("pdfDesc");
    // Regression: the premium button/panel must not clip or overlap in RTL
    // headers or on narrow screens. Mobile alone uses a bottom sheet;
    // desktop gets a wider panel measured from and anchored to the button,
    // and date/format grids stack before squeezing.
    expect(exportUi).toContain("inline-block max-w-full align-top");
    expect(exportUi).toContain("h-11 w-fit max-w-full shrink-0");
    expect(exportUi).toContain("whitespace-nowrap");
    expect(exportUi).toContain('data-export-panel="true"');
    expect(exportUi).toContain("summary.getBoundingClientRect()");
    expect(exportUi).toContain("window.innerWidth < 768");
    expect(exportUi).toContain("Math.min(544, window.innerWidth - margin * 2)");
    expect(exportUi).not.toContain("sm:w-[26rem]");
    const adminCss = readFileSync("src/admin.css", "utf8");
    expect(adminCss).toContain(".admin-export-panel");
    expect(adminCss).toContain("bottom: 0.75rem");
    expect(adminCss).toContain("@media (min-width: 768px)");
    expect(adminCss).toContain("width: min(34rem, calc(100vw - 2rem))");
    expect(adminCss).toContain("bottom: auto");
    expect(exportUi).toContain("grid-cols-1 gap-3 min-[440px]:grid-cols-2");
    expect(exportUi).toContain("grid-cols-1 gap-2.5 min-[380px]:grid-cols-2");
    expect(exportUi).not.toContain("w-[21rem]");
    const support = readFileSync("src/routes/_authenticated/admin.support.tsx", "utf8");
    const thread = readFileSync("src/components/SupportChatThread.tsx", "utf8");
    expect(support).toContain('data-support-premium="true"');
    expect(thread).toContain('data-support-thread-premium="true"');
    const backend = readFileSync("backend/src/routes/admin-crud.ts", "utf8");
    expect(backend).toContain('app.post("/api/admin/exports/audit"');
    expect(backend).toContain("requireStaff(ctx.auth, ctx.pool, req, reply)");
    expect(backend).toContain('"dashboard.exported"');
  });
});
