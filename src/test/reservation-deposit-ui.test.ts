import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("reservation and collect-balance card hierarchy", () => {
  it("keeps status, dates, room and money visually grouped on each reservation row", () => {
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page).toContain('role="list"');
    expect(page).not.toContain("min-w-[980px]");
    expect(page).toContain(
      "reservation-row group relative cursor-pointer overflow-hidden rounded-[1.75rem]",
    );
    expect(page).toContain('bc("adm.res.filterStatus")');
    expect(page).toContain("grid min-w-0 grid-cols-2");
    expect(page).not.toContain("whitespace-nowrap text-base font-bold");
    expect(page).toContain('r.status === "cancelled" ? "—"');
    expect(page).toContain('bc("bk.review.balance")');
    expect(page).toContain('const blocked = to === "confirmed" && confirmBlocked');
  });

  it("gives amount and method room, then note and submit full width", () => {
    const page = read("src/routes/_authenticated/admin.deposits.tsx");
    expect(page).toContain("sm:grid-cols-2");
    expect(page).toContain("sm:col-span-2");
    expect(page).toContain("min-h-12 w-full rounded-full");
    expect(page).toContain("min-[420px]:grid-cols-3");
    expect(page).toContain("apiCollectDepositBalance");
  });
});
