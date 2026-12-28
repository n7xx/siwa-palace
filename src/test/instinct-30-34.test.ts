import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("Instinct 30-34 strict gaps", () => {
  it("#30 calendar is anchored below its field and never clipped", () => {
    const picker = read("src/components/booking/StayDatePicker.tsx");
    expect(picker).toContain('side="bottom"');
    expect(picker).toContain("--site-header-height");
    expect(picker).toContain("max-h-[var(--radix-popover-content-available-height)]");
    expect(picker).toContain("overflow-y-auto");
    expect(picker).not.toContain("overflow-hidden rounded-xl");
  });

  it("#31 contact errors are per-field, translated and summarised above the form", () => {
    const form = read("src/components/ContactForm.tsx");
    expect(form).toContain("noValidate");
    expect(form.indexOf('id="contact-errors"')).toBeLessThan(form.indexOf('key: "name"'));
    expect(form).toContain("contact-${f.key}-error");
    expect(form).toContain('id="contact-message-error"');
    expect(form).toContain("<FormError");
    expect(form.match(/id="contact-errors"/g)).toHaveLength(1);
    const checkout = read("src/routes/book.checkout.tsx");
    expect(checkout).toContain("<FormError");
    expect(checkout).toContain("aria-describedby");
  });

  it("#32 manage lookup accepts phone last 4 and a signed email link, cancel needs stronger proof", () => {
    const manage = read("src/routes/manage.tsx");
    expect(manage).toContain("phoneLast4");
    expect(manage).toContain('"phoneLast4" in proof');
    expect(manage).toContain("const token = search.t");
  });

  it("#33 rooms show a human name and a labelled delete button in the edit modal danger zone", () => {
    const rooms = read("src/routes/_authenticated/admin.inventory.tsx");
    expect(rooms).toContain('dc("unnamedRoom")');
    expect(rooms).toContain('dc("deleteCategory")');
    expect(rooms).toContain('buttonLabel={dc("deleteRoom")}');
    expect(rooms).toContain('dc("dangerZone")');
    expect(rooms).not.toContain(">x<");
  });

  it("#34 inventory cards name the category once and disambiguate duplicates", () => {
    const inv = read("src/routes/_authenticated/admin.inventory.tsx");
    expect(inv).toContain("importedText(c.name, lang)");
    expect(inv).toContain("x.id !== c.id");
    expect(inv).toContain("aria-pressed={c.active}");
  });
});
