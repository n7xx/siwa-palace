import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("dialog scrolling", () => {
  it("caps every shared dialog inside the dynamic viewport and keeps close visible", () => {
    const dialog = read("src/components/ui/dialog.tsx");
    expect(dialog).toContain("max-h-[calc(100dvh-1rem)]");
    expect(dialog).toContain("sm:max-h-[calc(100dvh-2rem)]");
    expect(dialog).toContain("flex-col");
    expect(dialog).toContain("overflow-hidden");
    expect(dialog).toContain("absolute end-3 top-3 z-20 grid size-11");
  });

  it("scrolls only the admin modal body below a fixed header", () => {
    const admin = read("src/components/admin/AdminUI.tsx");
    expect(admin).toContain("max-h-[calc(100dvh-1rem)]");
    expect(admin).toContain("relative z-10 shrink-0 overflow-hidden border-b");
    expect(admin).toContain("admin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain");
    expect(admin).not.toContain("max-h-[92svh]");
    expect(admin).not.toContain("sticky top-0");
  });

  it("gives language, room photo, command and popover surfaces bounded scroll regions", () => {
    expect(read("src/components/LanguagePickerDialog.tsx")).toContain(
      "min-h-0 flex-1 overflow-y-auto overscroll-contain",
    );
    expect(read("src/components/RoomPhotoGallery.tsx")).toContain(
      "min-h-0 flex-1 overflow-y-auto overscroll-contain",
    );
    expect(read("src/components/ui/command.tsx")).toContain("max-h-[calc(100dvh-1rem)]");
    expect(read("src/components/ui/popover.tsx")).toContain(
      "max-h-[var(--radix-popover-content-available-height)]",
    );
  });
});
