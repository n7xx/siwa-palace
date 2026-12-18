import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useI18n, pick } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { uploadSiteMedia } from "@/lib/backend/media";
import { PlaceholderImage } from "@/components/PlaceholderImage";
import { GalleryMediaPreview } from "@/components/admin/GalleryMediaPreview";
import type { GalleryItem } from "@/lib/types";
import { importedText } from "@/lib/booking-listing-copy";
import { classifyPersistedMedia } from "@/lib/legacy-media";
import {
  FieldError,
  Modal,
  ConfirmDialog,
  LocalizedField,
  Toast,
  useToast,
  emptyL,
  inputCls,
  btnPrimary,
  btnOutline,
  btnDanger,
} from "@/components/admin/AdminUI";
import { clientSaveError, showSaveErrorToast, type SaveResult } from "@/lib/save-errors";

export const Route = createFileRoute("/_authenticated/admin/gallery")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Gallery — Siwa Palace owner workspace" },
      { name: "description", content: "Manage gallery for Siwa Palace." },
      { property: "og:title", content: "Gallery — Siwa Palace owner workspace" },
      { property: "og:description", content: "Manage gallery for Siwa Palace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

  component: AdminGallery,
});

function AdminGallery() {
  const ui = useInterfaceCopy();
  const { t, lang } = useI18n();
  const { data, update } = useStore();
  const toast = useToast();
  const [editing, setEditing] = useState<GalleryItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [toDelete, setToDelete] = useState<GalleryItem | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // One in-flight write at a time; success toast only after it lands.
  const guarded = async (
    fn: () => Promise<SaveResult>,
    onOk?: () => void,
    context = "gallery",
    modal = false,
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await fn();
      if (result.ok) onOk?.();
      else if (modal && Object.keys(result.error.fieldErrors).length) {
        setFieldErrors(result.error.fieldErrors);
      } else {
        showSaveErrorToast(result.error, lang, { context });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const items = [...data.gallery].sort((a, b) => a.order - b.order);
  const dc = useDashboardCopy();
  const [uploading, setUploading] = useState(false);
  const onUpload = async (file: File) => {
    if (!editing) return;
    setUploading(true);
    try {
      const url = await uploadSiteMedia(file);
      setEditing((cur) =>
        cur
          ? {
              ...cur,
              url,
              isPlaceholder: false,
              type: file.type.startsWith("video/") ? "video" : "image",
            }
          : cur,
      );
    } catch (e) {
      const info = showSaveErrorToast(e, lang, { context: "gallery-upload", fieldPath: "file" });
      setFieldErrors((prev) => ({ ...prev, file: info.fieldErrors["file"] ?? info.message }));
    } finally {
      setUploading(false);
    }
  };

  const move = (id: string, dir: -1 | 1) => {
    const idx = items.findIndex((g) => g.id === id);
    const j = idx + dir;
    if (j < 0 || j >= items.length) return;
    const arr = [...items];
    const a = arr[idx],
      b = arr[j];
    if (!a || !b) return;
    arr[idx] = b;
    arr[j] = a;
    const reordered = arr.map((g, i) => ({ ...g, order: i + 1 }));
    void guarded(() => update((d) => ({ ...d, gallery: reordered })));
  };

  const save = () => {
    if (!editing) return;
    if (
      !editing.url ||
      !(editing.url.startsWith("https://") || editing.url.startsWith("storage://"))
    ) {
      setFieldErrors({
        url: clientSaveError(lang, "api_gallery_url_not_persistable", "url").fieldErrors["url"]!,
      });
      document.getElementById("gallery-url")?.focus();
      return;
    }
    setFieldErrors({});
    void guarded(
      () =>
        update((d) => ({
          ...d,
          gallery: isNew
            ? [...d.gallery, editing]
            : d.gallery.map((g) => (g.id === editing.id ? editing : g)),
        })),
      () => {
        setEditing(null);
        toast.show(t("admin.settingsSaved"));
      },
      "gallery-save",
      true,
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{t("admin.gallery")}</h1>
        <Button
          variant="ghost"
          className={btnPrimary}
          onClick={() => {
            setEditing({
              id: crypto.randomUUID(),
              url: "",
              type: "image",
              category: "rooms",
              caption: emptyL(),
              alt: "",
              visible: true,
              order: items.length + 1,
              isPlaceholder: true,
            });
            setIsNew(true);
          }}
        >
          + {t("admin.newGalleryItem")}
        </Button>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((g) => (
          <div key={g.id} className="overflow-hidden rounded-md border border-border bg-card">
            <div className="aspect-video">
              {g.url && !g.isPlaceholder ? (
                <GalleryMediaPreview
                  url={g.url}
                  type={g.type}
                  alt={importedText(g.caption, lang)}
                  placeholderLabel={pick(g.caption, lang)}
                />
              ) : (
                <PlaceholderImage className="h-full w-full" label={pick(g.caption, lang)} />
              )}
            </div>
            <div className="p-3">
              <p className="text-sm font-medium">{importedText(g.caption, lang) || "—"}</p>
              <p className="text-xs capitalize text-muted-foreground">
                {ui(g.category)} · #{g.order} · {g.visible ? t("admin.visible") : "—"}
                {g.isPlaceholder ? ` · ${t("common.placeholderPhoto")}` : ""}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Button
                  variant="ghost"
                  className={btnOutline}
                  onClick={() => move(g.id, -1)}
                  aria-label={ui("Move up")}
                >
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  className={btnOutline}
                  onClick={() => move(g.id, 1)}
                  aria-label={ui("Move down")}
                >
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  className={btnOutline}
                  disabled={busy}
                  aria-pressed={g.visible}
                  aria-label={`${dc(g.visible ? "hideItem" : "showItem")}: ${importedText(g.caption, lang) || g.id}`}
                  title={`${dc(g.visible ? "hideItem" : "showItem")}: ${importedText(g.caption, lang) || g.id}`}
                  onClick={() =>
                    void guarded(
                      () =>
                        update((d) => ({
                          ...d,
                          gallery: d.gallery.map((x) =>
                            x.id === g.id ? { ...x, visible: !x.visible } : x,
                          ),
                        })),
                      undefined,
                      "gallery-visibility",
                    )
                  }
                >
                  {g.visible ? "👁" : "○"}
                </Button>
                <Button
                  variant="ghost"
                  className={btnOutline}
                  aria-label={`${t("common.edit")}: ${importedText(g.caption, lang) || g.id}`}
                  onClick={() => {
                    setEditing(structuredClone(g));
                    setIsNew(false);
                    setFieldErrors({});
                  }}
                >
                  {t("common.edit")}
                </Button>
                <Button variant="ghost" className={btnDanger} onClick={() => setToDelete(g)}>
                  {t("common.delete")}
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <Modal title={t("admin.newGalleryItem")} onClose={() => setEditing(null)}>
          <div className="space-y-4">
            <label className="block text-sm">
              {dc("upload")}
              <input
                type="file"
                aria-invalid={fieldErrors["file"] ? true : undefined}
                aria-describedby={fieldErrors["file"] ? "gallery-file-error" : undefined}
                accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm"
                disabled={uploading}
                className={inputCls + " mt-1"}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUpload(f);
                  e.target.value = "";
                }}
              />
              <FieldError id="gallery-file-error" message={fieldErrors["file"]} />
            </label>
            {uploading && (
              <p role="status" className="text-xs text-muted-foreground">
                {dc("uploading")}
              </p>
            )}
            {editing.url && !editing.isPlaceholder && (
              <GalleryMediaPreview
                url={editing.url}
                type={editing.type}
                alt=""
                className="max-h-40 rounded-md object-cover"
                placeholderClassName="h-40 max-w-64 rounded-md"
              />
            )}
            {editing.isPlaceholder && (
              <p className="text-xs text-muted-foreground">{t("common.placeholderPhoto")}</p>
            )}
            <label className="block text-sm">
              {t("admin.imageUrl")}
              <input
                id="gallery-url"
                type="url"
                aria-invalid={fieldErrors["url"] ? true : undefined}
                aria-describedby={fieldErrors["url"] ? "gallery-url-error" : undefined}
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                maxLength={2048}
                className={inputCls}
                value={editing.url}
                onChange={(e) => {
                  const media = classifyPersistedMedia(e.target.value, !e.target.value);
                  setEditing({ ...editing, url: media.url, isPlaceholder: media.isPlaceholder });
                }}
              />
              <FieldError id="gallery-url-error" message={fieldErrors["url"]} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">
                {ui("Type")}
                <select
                  className={inputCls}
                  value={editing.type}
                  onChange={(e) =>
                    setEditing({ ...editing, type: e.target.value as "image" | "video" })
                  }
                >
                  <option value="image">{ui("Image")}</option>
                  <option value="video">{ui("Video")}</option>
                </select>
              </label>
              <label className="text-sm">
                {t("admin.category")}
                <select
                  className={inputCls}
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                >
                  {[
                    "hero",
                    "experience",
                    "about-story",
                    "architecture",
                    "rooms",
                    "grounds",
                    "surroundings",
                  ].map((c) => (
                    <option key={c} value={c}>
                      {ui(c)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block text-sm">
              {ui("Alt text")}
              <input
                autoComplete="off"
                maxLength={300}
                className={inputCls}
                value={editing.alt}
                onChange={(e) => setEditing({ ...editing, alt: e.target.value })}
                aria-invalid={fieldErrors["alt"] ? true : undefined}
                aria-describedby={fieldErrors["alt"] ? "gallery-alt-error" : undefined}
              />
              <FieldError id="gallery-alt-error" message={fieldErrors["alt"]} />
            </label>
            <LocalizedField
              label={t("admin.caption")}
              error={
                fieldErrors[Object.keys(fieldErrors).find((key) => key.startsWith("caption")) ?? ""]
              }
              errorLang={
                Object.keys(fieldErrors)
                  .find((key) => key.startsWith("caption"))
                  ?.split(".")[1] as never
              }
              value={editing.caption}
              onChange={(v) => setEditing({ ...editing, caption: v })}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editing.visible}
                onChange={(e) => setEditing({ ...editing, visible: e.target.checked })}
              />
              {t("admin.visible")}
            </label>
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button variant="ghost" className={btnOutline} onClick={() => setEditing(null)}>
                {t("common.cancel")}
              </Button>
              <Button variant="ghost" className={btnPrimary} disabled={busy} onClick={save}>
                {t("common.save")}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {toDelete && (
        <ConfirmDialog
          message={t("admin.deleteConfirm")}
          busy={busy}
          onCancel={() => setToDelete(null)}
          onConfirm={() =>
            void guarded(
              () =>
                update((d) => ({ ...d, gallery: d.gallery.filter((g) => g.id !== toDelete.id) })),
              () => setToDelete(null),
              "gallery-delete",
            )
          }
        />
      )}
      <Toast message={toast.msg} />
    </div>
  );
}
