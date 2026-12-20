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

  it("explains percent, email and URL fields separately", () => {
    const info = saveErrorInfo(
      new ApiError(400, "invalid_body", "invalid_body", [
        { path: "taxPercent", code: "too_big" },
        { path: "contactEmail", code: "invalid_string" },
        { path: "contactMapUrl", code: "custom" },
      ]),
      "en",
    );
    expect(info.fieldErrors["taxPercent"]).toContain("0 to 100");
    expect(info.fieldErrors["contactEmail"]).toContain("complete email address");
    expect(info.fieldErrors["contactMapUrl"]).toContain("complete HTTPS URL");
    expect(info.message).toContain("Tax percentage");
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

describe("USD-only settings persistence", () => {
  it("has no display-rate settings in the page, API payload or backend schema", () => {
    const settings = read("src/routes/_authenticated/admin.settings.tsx");
    expect(settings).not.toContain("demoRates");
    expect(settings).not.toContain("displayRates");
    const adminData = read("src/lib/api/admin-data.ts");
    expect(adminData).not.toContain("displayRates");
    const backend = read("backend/src/routes/admin-crud.ts");
    expect(backend).not.toContain("displayRates");
  });
});

describe("dashboard save surfaces", () => {
  it("has no generic save toast left in dashboard routes or providers", () => {
    const files = [
      "src/lib/booking/db.ts",
      "src/lib/store-context.tsx",
      "src/routes/_authenticated/admin.inventory.tsx",
      "src/routes/_authenticated/admin.rates.tsx",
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
    expect(inventory).toContain('dc("fixedCategoriesHint")');
    expect(inventory).toContain('id="inventory-room-label-error"');
    const adminUi = read("src/components/admin/AdminUI.tsx");
    // shownError is the server refusal, or the local over-limit flag
    // (Instinct #53) when there is no server refusal yet. The counter
    // stays in aria-describedby alongside the error.
    expect(adminUi).toContain("const shownError = error ?? overLimitError;");
    expect(adminUi).toContain('"aria-invalid": shownError ? true : undefined');
    expect(adminUi).toContain("shownError ? errorId : null");
    expect(adminUi).toContain("maxLength ? counterId : null");
    expect(adminUi).toContain("<FieldError id={errorId} message={shownError} />");
  });
});

describe("exact conflict causes", () => {
  it("never calls an unknown 409 a database constraint", () => {
    const info = saveErrorInfo({ code: "some_new_conflict", status: 409 }, "ar");
    expect(info.message).not.toContain("بيكسر قاعدة");
    expect(info.message).toContain("some_new_conflict");
  });

  it("names Google reauth and discount-window causes exactly", () => {
    const google = saveErrorInfo({ code: "google_account_not_linked", status: 409 }, "ar");
    expect(google.message).not.toContain("بيكسر قاعدة");
    expect(google.message).toContain("Google");
    expect(google.message).toContain("مش محتاج كلمة مرور محلية");
    expect(google.message).not.toContain("اكتب كلمة مرورك الحالية");
    expect(saveErrorInfo({ code: "admin_reauth_required", status: 403 }, "ar").message).toContain(
      "Google",
    );
    expect(
      saveErrorInfo({ code: "admin_reauth_required", status: 403 }, "ar").message,
    ).not.toContain("اكتب كلمة مرورك الحالية");
    expect(saveErrorInfo({ code: "password_not_set", status: 409 }, "ar").message).toContain(
      "معندوش كلمة مرور محلية",
    );
    expect(saveErrorInfo({ code: "passkey_stepup_failed", status: 403 }, "ar").message).toContain(
      "Passkey",
    );
    const discount = saveErrorInfo(
      {
        code: "invalid_discount_window",
        status: 409,
        fields: [{ path: "discountPercent", code: "invalid" }],
      },
      "ar",
    );
    expect(discount.message).not.toContain("بيكسر قاعدة");
    expect(discount.fieldErrors["discountPercent"]).toBeTruthy();
  });
});
