import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { uploadValidationCode } from "@/lib/api/contracts";
import { ownerLabel } from "@/lib/interface-copy";
import { localizePhotoCredit, ownerAddressOrNull } from "@/lib/photo-credit";
import { ROOM_REFERENCES } from "@/lib/room-reference-media";
import { saveErrorInfo } from "@/lib/save-errors";
import { copyFor } from "@/lib/site-copy";

const read = (path: string) => readFileSync(path, "utf8");

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("upload size/format hints and distinct errors", () => {
  it("validates type, emptiness and size distinctly on the client", () => {
    expect(uploadValidationCode({ type: "image/gif", size: 10 })).toBe("unsupported_media_type");
    expect(uploadValidationCode({ type: "image/jpeg", size: 0 })).toBe("empty_file");
    expect(uploadValidationCode({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 })).toBe(
      "file_too_large",
    );
    expect(uploadValidationCode({ type: "video/mp4", size: 20 * 1024 * 1024 })).toBeNull();
    expect(uploadValidationCode({ type: "video/webm", size: 50 * 1024 * 1024 + 1 })).toBe(
      "file_too_large",
    );
    expect(uploadValidationCode({ type: "image/webp", size: 1024 })).toBeNull();
  });

  it("explains each server upload refusal differently in Arabic", () => {
    const messages = [
      "unsupported_media_type",
      "empty_file",
      "file_too_large",
      "content_type_mismatch",
    ].map(
      (code) =>
        saveErrorInfo(new ApiError(415, code, code), "ar", {
          context: "gallery-upload",
          fieldPath: "file",
        }).message,
    );
    expect(new Set(messages).size).toBe(4);
    expect(messages[0]).toContain("JPG");
    expect(messages[1]).toContain("فاضي");
    expect(messages[2]).toContain("10 MB");
    expect(messages[2]).toContain("50 MB");
    expect(messages[3]).toContain("مش مطابق");
    for (const message of messages) expect(message).not.toContain("غير صالح");
  });

  it("shows format/size hints tied to both upload inputs", () => {
    const gallery = read("src/routes/_authenticated/admin.gallery.tsx");
    expect(gallery).toContain('id="gallery-file-hint"');
    expect(gallery).toContain('dc("uploadHint")');
    expect(gallery).toContain('"gallery-file-hint gallery-file-error"');
    const users = read("src/routes/_authenticated/admin.users.tsx");
    expect(users).toContain('id="avatar-file-hint"');
    expect(users).toContain('dc("uploadAvatarHint")');
    expect(users).toContain('aria-describedby="avatar-file-hint"');
  });

  it("uses file_too_large for upload 413s on proxy and backend", () => {
    expect(read("src/lib/api/proxy.server.ts")).toContain(
      'proxyError(413, "file_too_large", "File too large")',
    );
    const app = read("backend/src/app.ts");
    expect(app).toContain('"/api/admin/storage/objects"');
    expect(app).toContain('"file_too_large"');
  });
});

describe("visible English translated in Arabic", () => {
  it("translates owner bed labels regardless of case or punctuation", () => {
    expect(ownerLabel("ar", "1 Double Bed")).toBe("سرير مزدوج واحد");
    expect(ownerLabel("ar", "king-bed")).toBe("سرير كينج");
    expect(ownerLabel("ar", "2 single beds")).toBe("سريران فرديان");
    expect(ownerLabel("ar", "Custom owner words")).toBe("Custom owner words");
  });

  it("localizes photo credits and known listing addresses", () => {
    const credit = localizePhotoCredit("Photo: Jane Doe, Pexels License, via Pexels", "ar");
    expect(credit).toContain("صورة: Jane Doe");
    expect(credit).toContain("رخصة Pexels");
    expect(credit).not.toContain("Photo:");
    expect(ownerAddressOrNull("Marsa Matrouh-Siwa Road 51714 Siwa Egypt")).toBeNull();
    expect(ownerAddressOrNull("شارع السوق، سيوة")).toBe("شارع السوق، سيوة");
  });

  it("gives every reference photo a localized alt/caption", () => {
    for (const photo of ROOM_REFERENCES) {
      const ar = copyFor("ar", photo.altKey);
      expect(ar).toContain("صورة توضيحية مؤقتة");
      expect(ar).not.toContain("Temporary");
      expect(copyFor("en", photo.altKey)).toBe(photo.alt);
    }
    const gallery = read("src/routes/gallery.tsx");
    expect(gallery).toContain("caption: importedText(g.caption, lang)");
    expect(gallery).not.toContain("caption: photo.alt");
    // Owner alt is English-only; other languages use the category label.
    expect(gallery).toContain('(lang === "en" ? g.alt : "")');
  });
});

describe("dark toggle label and support spacing", () => {
  it("does not duplicate the theme toggle label as a title", () => {
    const chrome = read("src/components/SiteChrome.tsx");
    const toggle = chrome.slice(
      chrome.indexOf("function ThemeToggle"),
      chrome.indexOf("BrandLogo"),
    );
    expect(toggle).toContain("aria-label={label}");
    expect(toggle).not.toContain("title={label}");
  });

  it("keeps the floating support button clear of the mobile dock and safe area", () => {
    expect(read("src/components/SupportChatEntry.tsx")).toContain("support-floating fixed end-4");
    expect(read("src/components/SupportChatWidget.tsx")).toContain("support-floating fixed end-4");
    const css = read("src/styles.css");
    expect(css).toContain(".support-floating");
    expect(css).toContain("calc(96px + env(safe-area-inset-bottom, 0px))");
    expect(css).toContain("calc(1rem + env(safe-area-inset-bottom, 0px))");
  });
});
