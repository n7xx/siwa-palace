import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");
const route = (name: string) => read(`src/routes/_authenticated/admin.${name}.tsx`);

describe("dashboard loading/error/retry gate", () => {
  it("shell gates store-backed sections until first load, with retry on failure", () => {
    const s = read("src/routes/_authenticated/admin.tsx");
    expect(s).toContain("AdminDataGate");
    expect(s).toContain("gateLoading");
    expect(s).toContain("gateError");
    expect(s).toContain("booking.loaded");
    expect(s).toContain("store.loaded");
  });

  it("query-backed sections carry their own loading/error/retry", () => {
    for (const page of ["emails", "messages", "users"]) {
      const s = route(page);
      expect(s, page).toContain('AdminDataGate state="loading"');
      expect(s, page).toContain('AdminDataGate state="error"');
      expect(s, page).toContain("refetch()");
    }
  });
});

describe("dangerous actions require confirmation", () => {
  it("reservation cancel/expire/refund transitions and refund record confirm first", () => {
    const s = route("reservations");
    expect(s).toContain("pendingStatus");
    expect(s).toContain("pendingRefund");
    expect(s).toContain('"cancelled"');
    expect(s).toContain('"expired"');
    expect(s).toContain('"refund_pending"');
    expect(s).not.toContain("onClick={() => void recordRefund()}");
  });

  it("inventory block delete and invitation revoke confirm first", () => {
    expect(route("inventory")).toContain("pendingDeleteBlock");
    expect(route("users")).toContain("pendingInviteRevoke");
  });
});

describe("dirty forms survive realtime refresh", () => {
  it("settings, rates, emails and reservation notes use the synced form", () => {
    for (const page of ["settings", "rates", "emails", "reservations"]) {
      expect(route(page), page).toContain("useSyncedForm");
    }
    // The old clobbering effects are gone.
    expect(route("settings")).not.toContain("setS(structuredClone(data.settings))");
    expect(route("rates")).not.toContain("setS(structuredClone(data.settings))");
    expect(route("emails")).not.toContain("if (settingsQ.data) setForm(settingsQ.data)");
    expect(route("reservations")).not.toContain("useEffect(() => setNotes(res.notes)");
  });
});
