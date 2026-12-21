import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { formValuesEqual } from "@/lib/admin-form-sync";
import { useI18n, pick, pickAdminName } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { uploadSiteMedia } from "@/lib/backend/media";
import { PlaceholderImage } from "@/components/PlaceholderImage";
import { GalleryMediaPreview } from "@/components/admin/GalleryMediaPreview";
import { SubTabs, useSubTab } from "@/components/admin/SubTabs";
import type { GalleryCategory, GalleryItem } from "@/lib/types";
import {
  GALLERY_CATEGORY_SLUG_PATTERN,
  galleryCategoryLabel,
  galleryItemCategory,
  moveOrdered,
  slugifyGalleryCategory,
  sortGalleryCategories,
} from "@/lib/gallery-categories";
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
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { ArrowDown, ArrowUp, Eye, EyeOff, FolderOpen, Images, Plus } from "lucide-react";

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
  const dc = useDashboardCopy();
  const [tab, setTab] = useSubTab<"categories" | "photos" | "visibility">("photos");
  const [editing, setEditing] = useState<GalleryItem | null>(null);
  const [editingInitial, setEditingInitial] = useState<GalleryItem | null>(null);
  const [categoryInitial, setCategoryInitial] = useState<GalleryCategory | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [toDelete, setToDelete] = useState<GalleryItem | null>(null);
  const [editingCategory, setEditingCategory] = useState<GalleryCategory | null>(null);
  const [categoryIsNew, setCategoryIsNew] = useState(false);
  const [categorySlugTouched, setCategorySlugTouched] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<GalleryCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [categoryFieldErrors, setCategoryFieldErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  // One in-flight write at a time; success toast only after it lands.
  const guarded = async (
    fn: () => Promise<SaveResult>,
    onOk?: () => void,
    context = "gallery",
    modal = false,
    onFieldErrors: (errors: Record<string, string>) => void = setFieldErrors,
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await fn();
      if (result.ok) onOk?.();
      else if (modal && Object.keys(result.error.fieldErrors).length) {
        onFieldErrors(result.error.fieldErrors);
      } else {
        showSaveErrorToast(result.error, lang, { context });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const categories = sortGalleryCategories(data.galleryCategories);
  const items = [...data.gallery].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const categoryOf = (item: GalleryItem) => galleryItemCategory(categories, item);
  const itemsIn = (categoryId: string | null) =>
    items.filter((item) => (categoryOf(item)?.id ?? null) === categoryId);
  // Dashboard groups mirror the website structure, plus inactive categories
  // and a trailing uncategorized group so nothing is ever unreachable.
  const categoryName = (category: GalleryCategory) =>
    pickAdminName(category.name, lang, galleryCategoryLabel(category, lang));
  // Photos tab groups by category; the featured & hidden tab groups the same
  // cards by visibility (visible items are the ones featured on the website,
  // there is no separate featured flag), so every card action stays identical.
  const groups: { category: GalleryCategory | null; title: string; items: GalleryItem[] }[] =
    tab === "visibility"
      ? [
          {
            category: null,
            title: t("admin.visible"),
            items: items.filter((item) => item.visible),
          },
          {
            category: null,
            title: dc("galleryHidden"),
            items: items.filter((item) => !item.visible),
          },
        ]
      : [
          ...categories.map((category) => ({
            category,
            title: categoryName(category),
            items: itemsIn(category.id),
          })),
          ...(itemsIn(null).length > 0
            ? [{ category: null, title: dc("galleryUncategorized"), items: itemsIn(null) }]
            : []),
        ];
  const itemCountLabel = (count: number) =>
    dc("galleryCategoryItemCount").replace("{count}", String(count));

  const onUpload = async (file: File) => {
    if (!editing) return;
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next["file"];
      return next;
    });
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

  const assignItem = (item: GalleryItem, categoryId: string | null): GalleryItem => {
    const currentId = categoryOf(item)?.id ?? null;
    return {
      ...item,
      categoryId,
      category: categories.find((c) => c.id === categoryId)?.slug ?? "",
      // A moved item joins the end of its new group instead of colliding
      // with the order it held in the old one.
      order:
        categoryId === currentId
          ? item.order
          : itemsIn(categoryId)
              .filter((entry) => entry.id !== item.id)
              .reduce((max, entry) => Math.max(max, entry.order), 0) + 1,
    };
  };

  const moveItem = (groupItems: GalleryItem[], id: string, dir: -1 | 1) => {
    const reordered = moveOrdered(groupItems, id, dir);
    if (reordered === groupItems) return;
    const byId = new Map(reordered.map((item) => [item.id, item]));
    void guarded(() =>
      update((d) => ({ ...d, gallery: d.gallery.map((g) => byId.get(g.id) ?? g) })),
    );
  };

  const moveCategory = (id: string, dir: -1 | 1) => {
    const reordered = moveOrdered(categories, id, dir);
    if (reordered === categories) return;
    void guarded(
      () => update((d) => ({ ...d, galleryCategories: reordered })),
      undefined,
      "gallery-category-order",
    );
  };

  const openNewItem = (categoryId?: string | null) => {
    const fallback =
      categories.find((c) => c.slug === "rooms" && c.active) ??
      categories.find((c) => c.active) ??
      null;
    const assigned =
      categoryId === undefined ? fallback : (categories.find((c) => c.id === categoryId) ?? null);
    const blank: GalleryItem = {
      id: crypto.randomUUID(),
      url: "",
      type: "image",
      categoryId: assigned?.id ?? null,
      category: assigned?.slug ?? "",
      caption: emptyL(),
      alt: "",
      visible: true,
      order: items.reduce((max, item) => Math.max(max, item.order), 0) + 1,
      isPlaceholder: true,
    };
    setEditing(structuredClone(blank));
    setEditingInitial(blank);
    setIsNew(true);
    setFieldErrors({});
  };

  const openEditItem = (item: GalleryItem) => {
    // Normalize a legacy slug-only assignment to its category id so the
    // select shows the real group and saving persists the id.
    const resolved = categoryOf(item);
    const initial = resolved
      ? { ...structuredClone(item), categoryId: resolved.id, category: resolved.slug }
      : structuredClone(item);
    setEditing(structuredClone(initial));
    setEditingInitial(initial);
    setIsNew(false);
    setFieldErrors({});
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

  const openNewCategory = () => {
    const blankCategory: GalleryCategory = {
      id: crypto.randomUUID(),
      slug: "",
      name: emptyL(),
      description: emptyL(),
      active: true,
      order: categories.reduce((max, c) => Math.max(max, c.order), 0) + 1,
    };
    setEditingCategory(structuredClone(blankCategory));
    setCategoryInitial(blankCategory);
    setCategoryIsNew(true);
    setCategorySlugTouched(false);
    setCategoryFieldErrors({});
  };

  const saveCategory = () => {
    if (!editingCategory) return;
    const errors: Record<string, string> = {};
    if (!Object.values(editingCategory.name).some((name) => name.trim())) {
      errors["name"] = dc("galleryCategoryNameRequired");
    }
    const slug = slugifyGalleryCategory(editingCategory.slug);
    if (categoryIsNew && editingCategory.slug.trim()) {
      // An empty slug is derived by the API from the name (with a stable
      // hash fallback for non-Latin names); a typed slug must be valid.
      if (!slug || !GALLERY_CATEGORY_SLUG_PATTERN.test(slug)) {
        errors["slug"] = dc("galleryCategorySlugInvalid");
      } else if (categories.some((c) => c.slug === slug)) {
        errors["slug"] = dc("galleryCategorySlugDuplicate");
      }
    }
    if (Object.keys(errors).length) {
      setCategoryFieldErrors(errors);
      return;
    }
    const category: GalleryCategory = {
      ...editingCategory,
      slug: categoryIsNew ? slug : editingCategory.slug,
      order: Number.isFinite(editingCategory.order) ? Math.trunc(editingCategory.order) : 0,
    };
    setCategoryFieldErrors({});
    void guarded(
      () =>
        update((d) => ({
          ...d,
          galleryCategories: categoryIsNew
            ? [...d.galleryCategories, category]
            : d.galleryCategories.map((c) => (c.id === category.id ? category : c)),
        })),
      () => {
        setEditingCategory(null);
        toast.show(t("admin.settingsSaved"));
      },
      "gallery-category-save",
      true,
      setCategoryFieldErrors,
    );
  };

  const categoryOptions = (selectedId: string | null) => (
    <>
      <option value="">{dc("galleryUncategorized")}</option>
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {categoryName(category)}
          {category.active ? "" : ` (${dc("galleryCategoryInactive")})`}
        </option>
      ))}
      {selectedId && !categories.some((c) => c.id === selectedId) && (
        <option value={selectedId}>{dc("galleryUncategorized")}</option>
      )}
    </>
  );

  return (
    <div className="min-w-0 space-y-4 sm:space-y-5">
      <header className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card px-4 py-4 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:px-6 sm:py-5">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-copper/20 via-transparent to-secondary/50"
        />
        <span
          aria-hidden
          className="absolute inset-y-0 start-0 w-1 bg-gradient-to-b from-primary via-copper to-primary"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg">
              <Images size={22} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">
                Siwa Palace
              </p>
              <h1 className="mt-0.5 font-display text-2xl font-semibold leading-tight sm:text-3xl">
                {t("admin.gallery")}
              </h1>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-bold">
                  <FolderOpen aria-hidden size={13} className="text-copper" />
                  {dc("galleryCategories")} · {categories.length}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-bold">
                  <Images aria-hidden size={13} className="text-copper" />
                  {dc("galleryItems")} · {items.length}
                </span>
                <span
                  style={{
                    backgroundColor: "#dcfce7",
                    borderColor: "#16a34a",
                    color: "#14532d",
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                >
                  <Eye aria-hidden size={13} />
                  {t("admin.visible")} · {items.filter((item) => item.visible).length}/
                  {items.length}
                </span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AdminExportButtons
              section="gallery"
              title={t("admin.gallery")}
              filename="siwa-palace-gallery"
              dateRange={false}
              sheets={() => [
                {
                  name: dc("galleryCategories"),
                  columns:
                    lang === "ar"
                      ? ["الفئة", "الرابط", "نشطة", "الترتيب", "عدد العناصر"]
                      : ["Category", "Slug", "Active", "Order", "Items"],
                  rows: categories.map((c) => [
                    categoryName(c),
                    c.slug,
                    c.active,
                    c.order,
                    itemsIn(c.id).length,
                  ]),
                },
                {
                  name: t("admin.gallery"),
                  columns:
                    lang === "ar"
                      ? ["النوع", "الفئة", "الوصف", "النص البديل", "ظاهر", "الترتيب", "الرابط"]
                      : ["Type", "Category", "Caption", "Alt", "Visible", "Order", "URL"],
                  rows: items.map((item) => [
                    item.type,
                    categoryOf(item) ? categoryName(categoryOf(item)!) : "",
                    pickAdminName(item.caption, lang),
                    item.alt,
                    item.visible,
                    item.order,
                    item.url,
                  ]),
                },
              ]}
            />
            <Button
              variant="ghost"
              className={`${btnPrimary} min-h-11 rounded-full px-5 font-bold shadow`}
              onClick={() => openNewItem()}
            >
              <Plus aria-hidden size={17} /> {t("admin.newGalleryItem")}
            </Button>
          </div>
        </div>
      </header>

      <SubTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "categories", label: dc("galleryCategories"), count: categories.length },
          { id: "photos", label: dc("galleryItems"), count: items.length },
          { id: "visibility", label: dc("galleryFeaturedHidden") },
        ]}
      />

      {tab === "categories" && (
        <section
          aria-labelledby="gallery-categories-heading"
          className="rounded-[1.75rem] border border-border/80 bg-card p-4 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-2xl min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="gallery-categories-heading" className="font-display text-xl font-semibold">
                  {dc("galleryCategories")}
                </h2>
                <span className="inline-flex items-center rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-xs font-bold tabular-nums">
                  {categories.filter((category) => category.active).length}/{categories.length} ·{" "}
                  {dc("galleryCategoryActive")}
                </span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{dc("galleryCategoriesHint")}</p>
            </div>
            <Button
              variant="ghost"
              className={`${btnPrimary} min-h-11 shrink-0 rounded-full px-5 font-bold shadow`}
              onClick={openNewCategory}
            >
              <Plus aria-hidden size={17} /> {dc("newGalleryCategory")}
            </Button>
          </div>
          {categories.length === 0 ? (
            <div className="mt-4 rounded-[1.5rem] border border-dashed border-border bg-secondary/30 p-7 text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-card text-copper shadow">
                <FolderOpen size={22} aria-hidden />
              </span>
              <p className="mt-3 text-sm font-medium text-muted-foreground">
                {dc("galleryNoCategories")}
              </p>
            </div>
          ) : (
            <ol className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {categories.map((category, index) => (
                <li
                  key={category.id}
                  className="group relative flex min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-border/80 bg-secondary/30 p-4 shadow-sm transition hover:-translate-y-px hover:border-copper/50 hover:shadow-md focus-within:border-copper/60 focus-within:ring-4 focus-within:ring-copper/15 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <span
                    aria-hidden
                    className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-copper to-primary"
                  />
                  <div className="flex items-start justify-between gap-3">
                    <span
                      aria-hidden
                      className="font-display text-3xl font-semibold leading-none tabular-nums text-copper"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span
                      style={
                        category.active
                          ? {
                              backgroundColor: "#dcfce7",
                              borderColor: "#16a34a",
                              color: "#14532d",
                            }
                          : {
                              backgroundColor: "#e5e7eb",
                              borderColor: "#9ca3af",
                              color: "#374151",
                            }
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                    >
                      {category.active
                        ? dc("galleryCategoryActive")
                        : dc("galleryCategoryInactive")}
                    </span>
                  </div>
                  <div
                    className="mb-3 mt-3 min-w-0"
                    title={`${dc("galleryCategorySlug")}: ${category.slug}`}
                  >
                    <p className="truncate text-base font-extrabold">{categoryName(category)}</p>
                    <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted-foreground shadow-sm">
                      <Images aria-hidden size={13} className="text-copper" />
                      {itemCountLabel(itemsIn(category.id).length)}
                    </p>
                    {pick(category.description, lang) && (
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {pick(category.description, lang)}
                      </p>
                    )}
                  </div>
                  <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border/70 pt-3">
                    <Button
                      variant="ghost"
                      className={`${btnOutline} min-h-11 min-w-11 rounded-full px-3 font-bold`}
                      disabled={busy || index === 0}
                      onClick={() => moveCategory(category.id, -1)}
                      aria-label={`${ui("Move up")}: ${categoryName(category)}`}
                    >
                      <ArrowUp aria-hidden size={16} />
                    </Button>
                    <Button
                      variant="ghost"
                      className={`${btnOutline} min-h-11 min-w-11 rounded-full px-3 font-bold`}
                      disabled={busy || index === categories.length - 1}
                      onClick={() => moveCategory(category.id, 1)}
                      aria-label={`${ui("Move down")}: ${categoryName(category)}`}
                    >
                      <ArrowDown aria-hidden size={16} />
                    </Button>
                    <Button
                      variant="ghost"
                      className={`${btnOutline} min-h-11 rounded-full px-3.5 font-bold`}
                      disabled={busy}
                      aria-pressed={category.active}
                      aria-label={`${dc(category.active ? "deactivate" : "activate")}: ${categoryName(category)}`}
                      onClick={() =>
                        void guarded(
                          () =>
                            update((d) => ({
                              ...d,
                              galleryCategories: d.galleryCategories.map((c) =>
                                c.id === category.id ? { ...c, active: !c.active } : c,
                              ),
                            })),
                          undefined,
                          "gallery-category-active",
                        )
                      }
                    >
                      {dc(category.active ? "deactivate" : "activate")}
                    </Button>
                    <Button
                      variant="ghost"
                      className={`${btnOutline} min-h-11 rounded-full px-3.5 font-bold`}
                      aria-label={`${t("common.edit")}: ${categoryName(category)}`}
                      onClick={() => {
                        setEditingCategory(structuredClone(category));
                        setCategoryInitial(structuredClone(category));
                        setCategoryIsNew(false);
                        setCategorySlugTouched(true);
                        setCategoryFieldErrors({});
                      }}
                    >
                      {t("common.edit")}
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {tab !== "categories" && (
        <section
          aria-labelledby="gallery-items-heading"
          className="rounded-[1.75rem] border border-border/80 bg-card p-4 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-5"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 id="gallery-items-heading" className="font-display text-xl font-semibold">
              {tab === "visibility" ? dc("galleryFeaturedHidden") : dc("galleryItems")}
            </h2>
            <p className="text-xs font-bold tabular-nums text-muted-foreground">
              {itemCountLabel(items.length)} · {t("admin.visible")}{" "}
              {items.filter((item) => item.visible).length}/{items.length}
            </p>
          </div>
          {groups.map((group, groupIndex) => (
            <div
              key={group.category?.id ?? group.title}
              className="mt-6 border-t border-border/70 pt-5 first:mt-4 first:border-t-0 first:pt-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-baseline gap-3">
                  <span
                    aria-hidden
                    className="font-display text-2xl font-semibold leading-none tabular-nums text-copper"
                  >
                    {String(groupIndex + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-lg font-extrabold">{group.title}</h3>
                    <p className="mt-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                      {itemCountLabel(group.items.length)}
                      {group.category && !group.category.active
                        ? ` · ${dc("galleryCategoryInactive")}`
                        : ""}
                    </p>
                  </div>
                </div>
                {group.category && (
                  <Button
                    variant="ghost"
                    className={`${btnOutline} min-h-11 shrink-0 rounded-full px-4 font-bold`}
                    onClick={() => openNewItem(group.category?.id)}
                  >
                    <Plus aria-hidden size={16} className="text-copper" /> {dc("addGalleryItem")}
                  </Button>
                )}
              </div>
              {group.category && pick(group.category.description, lang) && (
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                  {pick(group.category.description, lang)}
                </p>
              )}
              {group.items.length === 0 ? (
                <div className="mt-4 rounded-[1.5rem] border border-dashed border-border bg-secondary/30 p-7 text-center">
                  <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-card text-copper shadow">
                    <Images size={22} aria-hidden />
                  </span>
                  <p className="mt-3 text-sm font-medium text-muted-foreground">
                    {itemCountLabel(0)}
                  </p>
                </div>
              ) : (
                <div className="mt-4 columns-1 gap-4 sm:columns-2 xl:columns-3 2xl:columns-4">
                  {group.items.map((g, index) => (
                    <article
                      key={g.id}
                      aria-labelledby={`gallery-item-${g.id}-caption`}
                      className="group relative mb-4 break-inside-avoid overflow-hidden rounded-[1.5rem] border border-border/80 bg-card shadow-[0_18px_45px_-30px_rgba(0,0,0,0.65)] transition hover:-translate-y-0.5 hover:border-copper/50 hover:shadow-[0_26px_55px_-30px_rgba(0,0,0,0.7)] focus-within:border-copper/60 focus-within:ring-4 focus-within:ring-copper/15 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                    >
                      <div
                        className={`relative overflow-hidden bg-secondary/50 ${
                          g.type === "video"
                            ? "aspect-video"
                            : index % 4 === 0
                              ? "aspect-[4/5]"
                              : index % 4 === 1
                                ? "aspect-[4/3]"
                                : index % 4 === 2
                                  ? "aspect-[3/4]"
                                  : "aspect-[16/11]"
                        }`}
                      >
                        {g.url && !g.isPlaceholder ? (
                          <GalleryMediaPreview
                            url={g.url}
                            type={g.type}
                            alt={importedText(g.caption, lang)}
                            placeholderLabel={pick(g.caption, lang)}
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                            placeholderClassName="h-full w-full"
                          />
                        ) : (
                          <PlaceholderImage
                            className="h-full w-full"
                            label={pick(g.caption, lang)}
                          />
                        )}
                        <div
                          aria-hidden
                          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/20 to-transparent"
                        />
                        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
                          <span className="inline-flex min-h-8 items-center rounded-full bg-ink/75 px-2.5 py-1 text-xs font-extrabold tabular-nums text-ink-foreground shadow backdrop-blur-sm">
                            #{index + 1}
                          </span>
                          <span
                            style={
                              g.visible
                                ? {
                                    backgroundColor: "#dcfce7",
                                    borderColor: "#16a34a",
                                    color: "#14532d",
                                  }
                                : {
                                    backgroundColor: "#e5e7eb",
                                    borderColor: "#9ca3af",
                                    color: "#374151",
                                  }
                            }
                            className="inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold shadow"
                          >
                            {g.visible ? (
                              <Eye aria-hidden size={13} />
                            ) : (
                              <EyeOff aria-hidden size={13} />
                            )}
                            {g.visible ? t("admin.visible") : dc("hideItem")}
                          </span>
                        </div>
                        <div className="absolute inset-x-0 bottom-0 p-4 pt-10 text-ink-foreground">
                          {g.isPlaceholder && (
                            <span
                              style={{
                                backgroundColor: "#fef3c7",
                                borderColor: "#f59e0b",
                                color: "#92400e",
                              }}
                              className="mb-2 inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold"
                            >
                              {t("common.placeholderPhoto")}
                            </span>
                          )}
                          <p
                            id={`gallery-item-${g.id}-caption`}
                            className="line-clamp-2 text-base font-extrabold leading-snug drop-shadow"
                          >
                            {importedText(g.caption, lang) || "—"}
                          </p>
                          <p className="mt-1 text-xs font-bold tabular-nums text-ink-foreground/85">
                            {categoryOf(g)
                              ? categoryName(categoryOf(g)!)
                              : dc("galleryUncategorized")}{" "}
                            · #{index + 1}
                          </p>
                        </div>
                      </div>
                      <div className="space-y-3 bg-card p-3.5 transition group-hover:bg-secondary/50 group-focus-within:bg-secondary/50 motion-reduce:transition-none">
                        <label className="block text-xs font-bold text-muted-foreground">
                          {dc("galleryCategoryAssign")}
                          <select
                            className={inputCls + " mt-1.5 min-h-11"}
                            disabled={busy}
                            value={categoryOf(g)?.id ?? ""}
                            aria-label={`${dc("galleryCategoryAssign")}: ${importedText(g.caption, lang) || g.id}`}
                            onChange={(e) =>
                              void guarded(
                                () =>
                                  update((d) => ({
                                    ...d,
                                    gallery: d.gallery.map((x) =>
                                      x.id === g.id ? assignItem(x, e.target.value || null) : x,
                                    ),
                                  })),
                                undefined,
                                "gallery-assign-category",
                              )
                            }
                          >
                            {categoryOptions(categoryOf(g)?.id ?? null)}
                          </select>
                        </label>
                        <div className="flex flex-wrap gap-1.5 border-t border-border/70 pt-3">
                          <Button
                            variant="ghost"
                            className={`${btnOutline} min-h-11 min-w-11 rounded-full px-3 font-bold`}
                            disabled={busy || index === 0}
                            onClick={() => moveItem(group.items, g.id, -1)}
                            aria-label={`${ui("Move up")}: ${importedText(g.caption, lang) || g.id}`}
                          >
                            <ArrowUp aria-hidden size={16} />
                          </Button>
                          <Button
                            variant="ghost"
                            className={`${btnOutline} min-h-11 min-w-11 rounded-full px-3 font-bold`}
                            disabled={busy || index === group.items.length - 1}
                            onClick={() => moveItem(group.items, g.id, 1)}
                            aria-label={`${ui("Move down")}: ${importedText(g.caption, lang) || g.id}`}
                          >
                            <ArrowDown aria-hidden size={16} />
                          </Button>
                          <Button
                            variant="ghost"
                            className={`${btnOutline} min-h-11 min-w-11 rounded-full px-3 font-bold`}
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
                            {g.visible ? (
                              <Eye aria-hidden size={16} />
                            ) : (
                              <EyeOff aria-hidden size={16} />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            className={`${btnOutline} min-h-11 rounded-full px-3.5 font-bold`}
                            aria-label={`${t("common.edit")}: ${importedText(g.caption, lang) || g.id}`}
                            onClick={() => openEditItem(g)}
                          >
                            {t("common.edit")}
                          </Button>
                          <Button
                            variant="ghost"
                            className={`${btnDanger} min-h-11 rounded-full px-3.5 font-bold`}
                            aria-label={`${t("common.delete")}: ${importedText(g.caption, lang) || g.id}`}
                            onClick={() => setToDelete(g)}
                          >
                            {t("common.delete")}
                          </Button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          ))}
          {items.length === 0 && categories.length > 0 && (
            <p className="mt-4 text-sm text-muted-foreground">{itemCountLabel(0)}</p>
          )}
        </section>
      )}

      {editingCategory && (
        <Modal
          title={categoryIsNew ? dc("newGalleryCategory") : dc("editGalleryCategory")}
          onClose={() => setEditingCategory(null)}
        >
          <div className="space-y-4">
            <LocalizedField
              label={dc("galleryCategoryName")}
              error={
                categoryFieldErrors[
                  Object.keys(categoryFieldErrors).find((key) => key.startsWith("name")) ?? ""
                ]
              }
              errorLang={
                Object.keys(categoryFieldErrors)
                  .find((key) => key.startsWith("name."))
                  ?.split(".")[1] as never
              }
              value={editingCategory.name}
              onChange={(v) =>
                setEditingCategory((cur) =>
                  cur
                    ? {
                        ...cur,
                        name: v,
                        slug:
                          categoryIsNew && !categorySlugTouched
                            ? slugifyGalleryCategory(
                                v.en || Object.values(v).find((x) => x.trim()) || "",
                              )
                            : cur.slug,
                      }
                    : cur,
                )
              }
            />
            <LocalizedField
              label={dc("galleryCategoryDescription")}
              multiline
              error={
                categoryFieldErrors[
                  Object.keys(categoryFieldErrors).find((key) => key.startsWith("description")) ??
                    ""
                ]
              }
              errorLang={
                Object.keys(categoryFieldErrors)
                  .find((key) => key.startsWith("description."))
                  ?.split(".")[1] as never
              }
              value={editingCategory.description}
              onChange={(v) => setEditingCategory({ ...editingCategory, description: v })}
            />
            <label className="block text-sm">
              {dc("galleryCategorySlug")}
              <input
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                maxLength={60}
                readOnly={!categoryIsNew}
                aria-invalid={categoryFieldErrors["slug"] ? true : undefined}
                aria-describedby={
                  categoryFieldErrors["slug"] ? "gallery-category-slug-error" : undefined
                }
                className={inputCls + " mt-1 font-mono"}
                value={editingCategory.slug}
                onChange={(e) => {
                  setCategorySlugTouched(true);
                  setEditingCategory({ ...editingCategory, slug: e.target.value });
                }}
              />
              <FieldError id="gallery-category-slug-error" message={categoryFieldErrors["slug"]} />
              <span className="mt-1 block text-xs text-muted-foreground">
                {categoryIsNew ? dc("galleryCategorySlugHint") : dc("galleryCategorySlugReadOnly")}
              </span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">
                {dc("saveFieldSortOrder")}
                <input
                  type="number"
                  inputMode="numeric"
                  className={inputCls + " mt-1"}
                  value={editingCategory.order}
                  onChange={(e) =>
                    setEditingCategory({ ...editingCategory, order: Number(e.target.value) })
                  }
                />
              </label>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={editingCategory.active}
                  onChange={(e) =>
                    setEditingCategory({ ...editingCategory, active: e.target.checked })
                  }
                />
                {dc("galleryCategoryActive")}
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              {!categoryIsNew && (
                <Button
                  variant="ghost"
                  className={`${btnDanger} me-auto min-h-11 rounded-full px-3.5 font-bold`}
                  aria-label={`${t("common.delete")}: ${categoryName(editingCategory)}`}
                  onClick={() => {
                    // Confirm against the stored category, not unsaved edits.
                    setCategoryToDelete(
                      categories.find((c) => c.id === editingCategory.id) ?? editingCategory,
                    );
                    setEditingCategory(null);
                  }}
                >
                  {t("common.delete")}
                </Button>
              )}
              <Button
                variant="ghost"
                className={`${btnOutline} ms-auto min-h-11 rounded-full px-3.5 font-bold`}
                onClick={() => setEditingCategory(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="ghost"
                className={`${btnPrimary} min-h-11 rounded-full px-5 font-bold shadow`}
                disabled={busy || formValuesEqual(editingCategory, categoryInitial)}
                onClick={saveCategory}
              >
                {t("common.save")}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal title={t("admin.newGalleryItem")} onClose={() => setEditing(null)}>
          <div className="space-y-4">
            <label className="block text-sm">
              {dc("upload")}
              <input
                type="file"
                aria-invalid={fieldErrors["file"] ? true : undefined}
                aria-describedby={
                  fieldErrors["file"] ? "gallery-file-hint gallery-file-error" : "gallery-file-hint"
                }
                accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm"
                disabled={uploading}
                className={inputCls + " mt-1"}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUpload(f);
                  e.target.value = "";
                }}
              />
              <span id="gallery-file-hint" className="mt-1 block text-xs text-muted-foreground">
                {dc("uploadHint")}
              </span>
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
                  value={editing.categoryId ?? ""}
                  aria-invalid={
                    fieldErrors["categoryId"] || fieldErrors["category"] ? true : undefined
                  }
                  aria-describedby={
                    fieldErrors["categoryId"] || fieldErrors["category"]
                      ? "gallery-category-error"
                      : undefined
                  }
                  onChange={(e) => setEditing(assignItem(editing, e.target.value || null))}
                >
                  {categoryOptions(editing.categoryId)}
                </select>
                <FieldError
                  id="gallery-category-error"
                  message={fieldErrors["categoryId"] ?? fieldErrors["category"]}
                />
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
                className="size-5 accent-primary"
                checked={editing.visible}
                onChange={(e) => setEditing({ ...editing, visible: e.target.checked })}
              />
              {t("admin.visible")}
            </label>
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button
                variant="ghost"
                className={`${btnOutline} min-h-11 rounded-full px-3.5 font-bold`}
                onClick={() => setEditing(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="ghost"
                className={`${btnPrimary} min-h-11 rounded-full px-5 font-bold shadow`}
                disabled={busy || uploading || formValuesEqual(editing, editingInitial)}
                onClick={save}
              >
                {t("common.save")}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {categoryToDelete && (
        <ConfirmDialog
          message={dc("galleryCategoryDeleteConfirm")
            .replace("{name}", categoryName(categoryToDelete))
            .replace("{count}", String(itemsIn(categoryToDelete.id).length))}
          busy={busy}
          onCancel={() => setCategoryToDelete(null)}
          onConfirm={() =>
            void guarded(
              () =>
                update((d) => ({
                  ...d,
                  galleryCategories: d.galleryCategories.filter(
                    (c) => c.id !== categoryToDelete.id,
                  ),
                  gallery: d.gallery.map((g) =>
                    galleryItemCategory(d.galleryCategories, g)?.id === categoryToDelete.id
                      ? { ...g, categoryId: null, category: "" }
                      : g,
                  ),
                })),
              () => setCategoryToDelete(null),
              "gallery-category-delete",
            )
          }
        />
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
