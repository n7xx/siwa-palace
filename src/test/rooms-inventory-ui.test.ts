import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rooms = readFileSync("src/routes/_authenticated/admin.rooms.tsx", "utf8");
const visibility = readFileSync("src/components/admin/BookingVisibilityNote.tsx", "utf8");

describe("website rooms inventory UI", () => {
  it("shows a readable room name and no hex reference (Instinct #29)", () => {
    expect(rooms).toContain("pickAdminName(r.name, lang");
    expect(rooms).not.toContain("shortId(r.id)");
    expect(rooms).not.toContain('<td className="px-3 py-2 font-mono text-xs">{r.id}</td>');
  });

  it("uses cards below xl and a wide status column in the table", () => {
    expect(rooms).toContain("md:grid-cols-2 xl:hidden");
    expect(rooms).toContain("hidden overflow-x-auto");
    expect(rooms).toContain("min-w-[1040px] table-fixed");
    expect(rooms).toContain('className="min-w-64 px-3 py-3"');
  });

  it("keeps Arabic visibility reasons readable instead of one word per line", () => {
    expect(visibility).toContain("max-w-72");
    expect(visibility).toContain("leading-5");
    expect(visibility).toContain("break-words");
  });

  it("uses RTL-safe action spacing", () => {
    expect(rooms).toContain("flex justify-end gap-2");
    expect(rooms).not.toContain("space-x-2 px-3 py-2 text-end");
  });
});
