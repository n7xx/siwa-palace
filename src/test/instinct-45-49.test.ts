import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { ownerLabel } from "@/lib/interface-copy";

const read = (path: string) => readFileSync(path, "utf8");

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("Instinct 45-49", () => {
  it("#45 settings shows the one applied room deposit source, no editable second value", () => {
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).not.toContain('t("admin.depositPercent")');
    expect(settings).toContain('dc("depositSingleSourceHint")');
    expect(settings).toContain("canonicalRoomCategories(bookingData.categories).map");
    expect(settings).toContain("category.depositPercent ?? 0");
  });

  it("#46 empty contact fields warn in settings and footer reads the same fields", () => {
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).toContain("missingContact");
    expect(settings).toContain('role="alert"');
    expect(settings).toContain('t("admin.contactMissingTitle")');
    const chrome = read("src/components/SiteChrome.tsx");
    expect(chrome).toContain("const ct = data.settings.contact");
    expect(chrome).toContain("ct.phone");
    expect(chrome).toContain("ct.email");
    expect(chrome).toContain("ct.address");
  });

  it("#47 offline creation ends on a success step with reference and clear actions", () => {
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    expect(modal).toContain("created.reference");
    expect(modal).toContain('o("viewReservation")');
    expect(modal).toContain('o("done")');
    expect(modal).toContain("onCreated(created.id)");
  });

  it("#48 each booking card has one availability disclosure", () => {
    const book = read("src/routes/book.index.tsx");
    expect(book.match(/<AvailabilityDetails/g)).toHaveLength(1);
    expect(book.match(/bk\.results\.seeAvailability/g)).toHaveLength(1);
    expect(book).toContain('bc("bk.results.viewRoom")');
  });

  it("#49 Arabic visitor copy localizes beds, hides honeypot, and does not leak photo alt", () => {
    expect(ownerLabel("ar", "1 queen bed")).toBe("سرير كوين واحد");
    const contact = read("src/components/ContactForm.tsx");
    expect(contact).toContain('aria-hidden="true" hidden');
    expect(contact).toContain("tabIndex={-1}");
    const gallery = read("src/routes/gallery.tsx");
    expect(gallery).toContain("photoCaptionText(");
    expect(gallery).toContain('lang === "en" && g.alt');
    const roomGallery = read("src/components/RoomPhotoGallery.tsx");
    expect(roomGallery).toContain('(lang === "en" ? photo.alt : "")');
  });
});
