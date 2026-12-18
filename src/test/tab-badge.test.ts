import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTabBadge, stripTabBadge, tabBadgeLabel, titleWithTabBadge } from "@/lib/tab-badge";
import { notificationCategory } from "@/lib/admin-notifications";

afterEach(() => {
  document.head.innerHTML = "<title>Siwa Palace</title>";
  document.title = "Siwa Palace";
  vi.restoreAllMocks();
});

describe("dashboard tab badge", () => {
  it("formats, caps and strips the unread count", () => {
    expect(tabBadgeLabel(0)).toBe("");
    expect(tabBadgeLabel(3)).toBe("3");
    expect(tabBadgeLabel(120)).toBe("99+");
    expect(titleWithTabBadge("Dashboard · Siwa Palace", 2, "New booking")).toBe(
      "(2) 🔔 New booking · Dashboard · Siwa Palace",
    );
    expect(stripTabBadge("(99+) 🔔 New booking · Siwa Palace")).toBe("New booking · Siwa Palace");
  });

  it("updates title and favicon, then restores both when read or unmounted", async () => {
    document.head.innerHTML =
      '<title>Dashboard · Siwa Palace</title><link rel="icon" href="/favicon.png">';
    const context = {
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 0,
      font: "",
      textAlign: "",
      textBaseline: "",
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/png;base64,badge",
    );
    class LoadedImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", LoadedImage);

    const badge = createTabBadge();
    badge.update(3, "New booking");
    expect(document.title).toBe("(3) 🔔 New booking · Dashboard · Siwa Palace");
    await vi.waitFor(() =>
      expect(document.querySelector('link[rel~="icon"]')?.getAttribute("href")).toBe(
        "data:image/png;base64,badge",
      ),
    );
    expect(context.fillText).toHaveBeenCalledWith("3", expect.any(Number), expect.any(Number));

    badge.update(0);
    expect(document.title).toBe("Dashboard · Siwa Palace");
    expect(document.querySelector('link[rel~="icon"]')?.getAttribute("href")).toBe("/favicon.png");

    badge.update(1, "Payment updated");
    badge.dispose();
    expect(document.title).toBe("Dashboard · Siwa Palace");
    expect(document.querySelector('link[rel~="icon"]')?.getAttribute("href")).toBe("/favicon.png");
    vi.unstubAllGlobals();
  });

  it("covers every dashboard resource except derived duplicates", () => {
    expect(notificationCategory("future_dashboard_table")).toBe("website");
    expect(notificationCategory("audit_events")).toBeNull();
    expect(notificationCategory("occupancy")).toBeNull();
    const bell = readFileSync("src/components/admin/AdminNotifications.tsx", "utf8");
    expect(bell).toContain("createTabBadge()");
    expect(bell).toContain("tabBadgeRef.current?.update(unread, latestUnreadTitle)");
    expect(bell).toContain("/api/admin/events");
  });
});
