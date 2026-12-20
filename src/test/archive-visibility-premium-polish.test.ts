import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
const dashboardUi = readFileSync("src/components/admin/DashboardUI.tsx", "utf8");
const overview = readFileSync("src/routes/_authenticated/admin.index.tsx", "utf8");
const settings = readFileSync("src/routes/_authenticated/admin.settings.tsx", "utf8");
const adminUi = readFileSync("src/components/admin/AdminUI.tsx", "utf8");

describe("archive visibility and premium polish", () => {
  it("keeps the rooms and categories archive closed by default at the bottom", () => {
    expect(inventory).toContain("const [showArchive, setShowArchive] = useState(false)");
    expect(inventory).not.toContain("const [showArchive, setShowArchive] = useState(true)");
    expect(inventory).toContain('href="#rooms-categories-archive"');
    expect(inventory.indexOf('id="rooms-categories-archive"')).toBeGreaterThan(
      inventory.indexOf('id="room-categories"'),
    );
    expect(inventory.indexOf('id="rooms-categories-archive"')).toBeGreaterThan(
      inventory.indexOf('id="physical-rooms"'),
    );
    expect(inventory).toContain("onClick={() => setShowArchive(true)}");
    expect(inventory).toContain("onClick={() => setShowArchive((value) => !value)}");
    expect(inventory).toContain('dc("archiveRoomsCategories")');
    expect(inventory).toContain("archivedCategories.map");
    expect(inventory).toContain("archivedRooms.map");
  });

  it("keeps one close-rooms action in closures mode", () => {
    expect(inventory.match(/onClick=\{openNewBlock\}/g)).toHaveLength(1);
  });

  it("uses compact filled stat cards without obvious shadows", () => {
    expect(dashboardUi).toContain('data-stat-card="compact"');
    expect(dashboardUi).toContain("min-h-32");
    expect(dashboardUi).toContain("mt-auto min-w-0 pt-3");
    expect(dashboardUi).not.toContain("shadow-[0_18px_45px");
    expect(dashboardUi).not.toContain("shadow-[0_22px_60px");
  });

  it("gives overview charts flat bars, readable axes and premium surfaces", () => {
    expect(overview).toContain('fill="var(--primary)"');
    expect(overview).toContain('fill="var(--muted)"');
    expect(overview).toContain('boxShadow: "none"');
    expect(overview).not.toContain("bg-gradient");
  });

  it("reserves scroll space so the settings sticky bar cannot cover fields", () => {
    expect(settings).toContain("pb-32");
    expect(settings).toContain("[&>section]:scroll-mb-36");
    expect(settings).toContain("sticky bottom-3 z-20");
  });

  it("renders a premium skeleton loading state", () => {
    expect(adminUi).toContain('data-premium-loading="true"');
    expect(adminUi).toContain("animate-pulse");
    expect(adminUi).toContain("motion-reduce:animate-none");
    expect(adminUi).toContain('aria-label={d("liveConnecting")}');
  });
});
