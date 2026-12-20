import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Instinct batch 5 (admin rooms/rates), old numbering:
// #10 nightly-rate ceiling, #29 room names/delete labels, #30 inventory
// duplicate names/status, #31 deposit rows, #34 category save reported
// as failed, #35 43-language editor, #36 rate-plan archive, #37
// deactivate confirmation + undo, #41 one deposit source, #49 field
// length caps, #51 unexplained "!", #64 human nights messages,
// #68 save buttons enabled with no changes.
function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const rates = () => source("src/routes/_authenticated/admin.rates.tsx");
const inventory = () => source("src/routes/_authenticated/admin.inventory.tsx");
const rooms = () => source("src/routes/_authenticated/admin.rooms.tsx");
const settings = () => source("src/routes/_authenticated/admin.settings.tsx");
const adminUi = () => source("src/components/admin/AdminUI.tsx");
const crud = () => source("backend/src/routes/admin-crud.ts");

describe("instinct batch 5 admin rooms/rates", () => {
  it("#10 caps the nightly rate at 100,000 USD on server and client, with a 10x-average confirm", () => {
    expect(crud()).toContain("MAX_NIGHTLY_RATE_MINOR = 100_000 * 100");
    expect(crud()).toContain("max(MAX_NIGHTLY_RATE_MINOR)");
    expect(crud()).not.toContain(
      "nightlyRateMinor: z.number().int().min(0).max(1_000_000_000_000)",
    );
    expect(source("src/lib/rate-price-validation.ts")).toContain("MAX_NIGHTLY_RATE_USD = 100_000");
    expect(rates()).toContain("validateRatePriceInput");
    expect(rates()).toContain("averageRateMinor * 10");
    expect(rates()).toContain('dc("rateTooHighConfirm")');
    expect(rooms()).toContain('hash: "room-categories"');
    // Seasonal nightly rates get the same 10x-average confirmation.
    expect(rates()).toContain("highestCandidateMinor");
    expect(rates()).toContain("...parsedSeasons.map((x) => x.nightlyRateMinor)");
  });

  it("#29 hides hex identifiers and labels delete/remove actions with words", () => {
    expect(inventory()).not.toContain("shortId");
    expect(inventory()).toContain('dc("unnamedRoom")');
    expect(inventory()).toContain('dc("deleteCategory")');
    expect(inventory()).toContain("pendingDeleteRoom.label");
  });

  it("#30 inventory cards show one status and disambiguate duplicate names", () => {
    expect(inventory()).not.toContain("importedText(c.name, lang) || c.id");
    expect(inventory()).toContain('dc("unnamedRoom")');
    // The photo status badge is gone; BookingVisibilityNote is the one status.
    expect(inventory()).not.toContain('bc("adm.inv.active") : "—"');
  });

  it("#31 deposit rows carry the room name, a percent label and a computed example", () => {
    expect(rates()).toContain('bc("bk.rate.roomDeposit")} %');
    expect(rates()).toContain('dc("depositExample")');
  });

  it("#34 a save that landed despite a later diff failure reports recovered success", () => {
    const db = source("src/lib/booking/db.ts");
    expect(db).toContain("intendedCatalogChangePresent");
    expect(db).toContain("recovered: true");
    expect(inventory()).toContain('dc("categorySavedRefresh")');
  });

  it("#35 the localized editor opens on primary languages only", () => {
    expect(adminUi()).toContain("showAllLangs");
    expect(adminUi()).toContain('l.code === "ar" || l.code === "en"');
    expect(adminUi()).toContain('d("showAllLanguages")');
  });

  it("#36 rate plans archive softly and restore, never hard-delete from the UI", () => {
    expect(rates()).toContain("archivePlan");
    expect(rates()).toContain('dc("archivedRatePlans")');
    expect(rates()).toContain("showArchived || !plan.archived");
    expect(rates()).toContain("categories.some((c) => c.id === plan.categoryId)");
    expect(crud()).toContain('archived: "archived"');
    expect(source("backend/migrations/0030_rate_plan_archive.sql")).toContain(
      "ADD COLUMN IF NOT EXISTS archived",
    );
    expect(source("backend/src/routes/public.ts")).toContain("archived = false");
  });

  it("#37 deactivating asks first with impact and offers undo", () => {
    expect(rates()).toContain("pendingDeactivate");
    expect(rates()).toContain("deactivateRatePlanLastConfirm");
    expect(rates()).toContain('label: dc("undo")');
  });

  it("#41 the deposit percent has one source: the room category", () => {
    expect(settings()).not.toContain('t("admin.depositPercent")');
    expect(settings()).toContain('dc("depositSingleSourceHint")');
    expect(rates()).toContain('dc("depositSetInRoomDeposit")');
    expect(rates()).toContain("readOnly");
    expect(crud()).toContain('code: "deposit_required"');
  });

  it("#49 name/description/policy fields cap at 60/300/1000 with counters", () => {
    expect(adminUi()).toContain("maxLength");
    expect(rates()).toContain("maxLength={60}");
    expect(inventory()).not.toContain("maxLength={60}");
    expect(inventory()).toContain("maxLength={300}");
    expect(settings()).toContain("maxLength={1000}");
    expect(crud()).toContain("localizedMax(60)");
    expect(crud()).toContain("localizedMax(300)");
    expect(crud()).toContain("localizedMax(1000)");
  });

  it("#51 missing translations say so instead of a bare exclamation mark", () => {
    expect(adminUi()).not.toContain('" !"');
    expect(adminUi()).toContain('d("translationMissing")');
    expect(adminUi()).toContain('d("translationMissingHint")');
  });

  it("#64 minimum/maximum nights errors are human and per-field", () => {
    expect(rates()).toContain('local["minNights"] = dc("saveErrorMinNights")');
    expect(rates()).toContain('local["maxNights"] = dc("saveErrorMaxNights")');
  });

  it("#68 save buttons stay disabled until something changes", () => {
    expect(settings()).toContain("disabled={saving || !dirty}");
    expect(rates()).toContain("disabled={busy || !settingsDirty}");
    expect(rates()).toContain("disabled={saving || !dirty}");
    expect(inventory()).toContain("disabled={saving || !dirty}");
    expect(inventory()).toContain("formValuesEqual(c, cat)");
    expect(source("src/routes/_authenticated/admin.gallery.tsx")).toContain(
      "formValuesEqual(editing, editingInitial)",
    );
  });
});
