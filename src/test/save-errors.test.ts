import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { backendErrorKey } from "@/lib/site-defaults";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { clientSaveError, saveErrorInfo, showSaveErrorToast } from "@/lib/save-errors";

const read = (path: string) => readFileSync(path, "utf8");

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("exact localized dashboard save errors", () => {
  it("blames the exact duplicate category language field in Arabic", () => {
    const info = saveErrorInfo(
      new ApiError(409, "duplicate_category_name", "duplicate_category_name", [
        { path: "name.ar", code: "duplicate" },
      ]),
      "ar",
      { context: "inventory-category" },
    );
    expect(info.code).toBe("duplicate_category_name");
    expect(info.fieldErrors["name.ar"]).toContain("الاسم");
    expect(info.fieldErrors["name.ar"]).toContain("العربية");
    expect(info.fieldErrors["name.ar"]).toContain("مستخدم بالفعل");
    expect(info.message).toBe(info.fieldErrors["name.ar"]);
    expect(info.message).not.toContain("Could not save");
  });

  it("blames the room label for a duplicate physical room", () => {
    const info = saveErrorInfo(
      new ApiError(409, "duplicate_room_label", "duplicate_room_label", [
        { path: "label", code: "duplicate" },
      ]),
      "en",
    );
    expect(info.fieldErrors["label"]).toContain("Room label:");
    expect(info.fieldErrors["label"]).toContain("already used by another physical room");
    expect(info.fieldErrors["label"]).toContain("different room label");
  });

  it("explains display-rate, percent, email and URL fields separately", () => {
    const info = saveErrorInfo(
      new ApiError(400, "invalid_body", "invalid_body", [
        { path: "displayRates.USD", code: "too_small" },
        { path: "taxPercent", code: "too_big" },
        { path: "contactEmail", code: "invalid_string" },
        { path: "contactMapUrl", code: "custom" },
      ]),
      "en",
    );
    expect(info.fieldErrors["displayRates.USD"]).toContain("Display rates (USD)");
    expect(info.fieldErrors["displayRates.USD"]).toContain("zero or above");
    expect(info.fieldErrors["taxPercent"]).toContain("0 to 100");
    expect(info.fieldErrors["contactEmail"]).toContain("complete email address");
    expect(info.fieldErrors["contactMapUrl"]).toContain("complete HTTPS URL");
    expect(info.message).toContain("Tax percentage");
  });

  it("keeps EGP base-rate zero distinct from an unconfigured currency", () => {
    const egp = clientSaveError("en", "invalid_body", "displayRates.EGP");
    const usd = clientSaveError("en", "invalid_body", "displayRates.USD");
    expect(egp.fieldErrors["displayRates.EGP"]).toContain("must be above zero");
    expect(usd.fieldErrors["displayRates.USD"]).toContain("Zero leaves this currency unconfigured");
  });

  it("names cause and action for permission, network and unknown refusals", () => {
    expect(
      saveErrorInfo(new ApiError(403, "admin_required", "admin_required"), "en").message,
    ).toContain("Admin role required");
    expect(saveErrorInfo(new TypeError("Failed to fetch"), "en").message).toContain(
      "did not reach the server",
    );
    const unknown = saveErrorInfo(new ApiError(500, "boom", "internal_error"), "en");
    expect(unknown.message).toContain("HTTP 500");
    expect(unknown.message).toContain("internal_error");
    expect(unknown.message).toContain("Nothing was saved");
  });

  it("localizes the duplicate cause in every hand-written dashboard language", () => {
    const english = clientSaveError("en", "duplicate_category_name", "name.en").message;
    for (const lang of ["ar", "fr", "de", "it", "es", "ru"] as const) {
      const message = clientSaveError(lang, "duplicate_category_name", "name.en").message;
      expect(message.trim(), lang).not.toBe("");
      expect(message, lang).not.toBe(english);
      expect(message, lang).not.toContain("{field}");
      expect(message, lang).not.toContain("{cause}");
    }
  });

  it("dedupes the same refusal toast by deterministic id", () => {
    toastError.mockClear();
    const error = new ApiError(409, "duplicate_room_label", "duplicate_room_label", [
      { path: "label", code: "duplicate" },
    ]);
    showSaveErrorToast(error, "en", { context: "inventory-room" });
    showSaveErrorToast(error, "en", { context: "inventory-room" });
    expect(toastError).toHaveBeenCalledTimes(2);
    expect(toastError.mock.calls[0]?.[1]).toEqual(toastError.mock.calls[1]?.[1]);
    expect(toastError.mock.calls[0]?.[1]).toMatchObject({
      id: "save-error:inventory-room:duplicate_room_label:label",
    });
  });

  it("reads structured backend codes before message text", () => {
    expect(backendErrorKey(new ApiError(409, "anything", "duplicate_category_name", []))).toBe(
      "duplicate_category_name",
    );
  });
});

describe("settings rates zero persistence", () => {
  it("allows zero as unconfigured in the page, API payload and backend schema", () => {
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).not.toContain("Object.values(s.demoRates).some");
    expect(settings).toContain('currency === "EGP" && value <= 0');
    expect(settings).toContain("value < 0");
    const adminData = read("src/lib/api/admin-data.ts");
    expect(adminData).toContain("displayRates: after.settings.demoRates");
    const backend = read("backend/src/routes/admin-crud.ts");
    expect(backend).toContain("z.number().nonnegative()");
    expect(backend).not.toContain(
      "displayRates: z.record(z.string().max(8), z.number().positive())",
    );
  });
});

describe("dashboard save surfaces", () => {
  it("has no generic save toast left in dashboard routes or providers", () => {
    const files = [
      "src/lib/booking/db.ts",
      "src/lib/store-context.tsx",
      "src/routes/_authenticated/admin.inventory.tsx",
      "src/routes/_authenticated/admin.rates.tsx",
      "src/routes/_authenticated/admin.rooms.tsx",
      "src/routes/_authenticated/admin.gallery.tsx",
      "src/routes/_authenticated/admin.messages.tsx",
      "src/routes/_authenticated/admin.emails.tsx",
      "src/routes/_authenticated/admin.users.tsx",
      "src/routes/_authenticated/admin.reservations.tsx",
      "src/routes/_authenticated/admin.settings.tsx",
    ];
    for (const file of files) {
      const source = read(file);
      expect(source, file).not.toContain('o("failedSave")');
      expect(source, file).not.toContain('t("error.generic")');
      expect(source, file).not.toContain("The change could not be saved");
      expect(source, file).not.toContain("saveErrorMessage");
    }
  });

  it("names pencil buttons as edit actions for the exact record", () => {
    const inventory = read("src/routes/_authenticated/admin.inventory.tsx");
    expect(inventory).toContain('dc("editCategory")');
    expect(inventory).toContain('dc("editRoom")');
    expect(inventory).not.toContain('aria-label={bc("adm.inv.category")}');
    expect(inventory).not.toContain('aria-label={bc("adm.inv.label")}');
    expect(inventory).not.toContain('aria-label={bc("adm.pay.status")}');
    const rates = read("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain('dc("editRatePlan")');
    expect(rates).not.toContain('aria-label={bc("adm.rates.name")}');
    expect(rates).not.toContain('aria-label={bc("adm.pay.status")}');
  });

  it("renders duplicate errors under the blamed field with aria wiring", () => {
    const inventory = read("src/routes/_authenticated/admin.inventory.tsx");
    expect(inventory).toContain("duplicateCategory");
    expect(inventory).toContain("errorLang={nameError.lang as never}");
    expect(inventory).toContain('id="inventory-room-label-error"');
    const adminUi = read("src/components/admin/AdminUI.tsx");
    expect(adminUi).toContain('"aria-invalid": error ? true : undefined');
    expect(adminUi).toContain('"aria-describedby": error ? errorId : undefined');
    expect(adminUi).toContain("<FieldError id={errorId} message={error} />");
  });
});
