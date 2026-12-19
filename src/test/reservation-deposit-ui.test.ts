import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("reservation and collect-balance card hierarchy", () => {
  it("keeps status, dates, room and money visually grouped on each reservation row", () => {
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page).toContain('className="reservation-list-table w-full min-w-[980px]');
    expect(page).toContain('className="reservation-row cursor-pointer align-top"');
    expect(page).toContain('bc("adm.res.filterStatus")');
    expect(page).toContain('className="grid grid-cols-2 gap-2 text-start"');
    expect(page).toContain('bc("bk.review.balance")');
    expect(page).toContain('const blocked = to === "confirmed" && balanceMinor > 0');
  });

  it("gives amount and method room, then note and submit full width", () => {
    const page = read("src/routes/_authenticated/admin.deposits.tsx");
    expect(page).toContain("sm:grid-cols-2");
    expect(page).toContain("sm:col-span-2");
    expect(page).toContain("min-h-11 w-full");
    expect(page).toContain("min-[420px]:grid-cols-3");
    expect(page).toContain("apiCollectDepositBalance");
  });
});
