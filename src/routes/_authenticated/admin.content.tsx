import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useI18n, pick, missingLangs } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import type { ContentBlock, ContentStatus, FAQ } from "@/lib/types";
import { Modal, ConfirmDialog, LocalizedField, Toast, useToast, emptyL, inputCls, btnPrimary, btnOutline, btnDanger } from "@/components/admin/AdminUI";
import { importedText } from '@/lib/booking-listing-copy';

export const Route = createFileRoute("/_authenticated/admin/content")({
  head: () => ({ meta: [
      ...brandImageMetadata(),{"title": "Content & FAQs — Siwa Palace owner workspace"}, {"name": "description", "content": "Manage content & faqs in the local Siwa Palace demonstration workspace."}, {"property": "og:title", "content": "Content & FAQs — Siwa Palace owner workspace"}, {"property": "og:description", "content": "Manage content & faqs in the local Siwa Palace demonstration workspace."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary_large_image"}, {"name": "robots", "content": "noindex"}] }),
  
  component: AdminContent,
});

const STATUSES: ContentStatus[] = ["draft", "needs_verification", "approved", "published"];

const statusStyle: Record<ContentStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  needs_verification: "bg-destructive/10 text-destructive",
  approved: "bg-accent text-accent-foreground",
  published: "bg-primary/10 text-primary",
};

function StatusBadge({ status }: { status: ContentStatus }) {
  const { t } = useI18n();
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${statusStyle[status]}`}>
      {t(`admin.status.${status}`)}
    </span>
  );
}

function StatusSelect({ value, onChange }: { value: ContentStatus; onChange: (s: ContentStatus) => void }) {
  const { t } = useI18n();
  return (
    <label className="block text-sm">
      {t("admin.contentStatus")}
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value as ContentStatus)}>
        {STATUSES.map((s) => (
          <option key={s} value={s}>{t(`admin.status.${s}`)}</option>
        ))}
      </select>
    </label>
  );
}

function AdminContent() {
  const ui = useInterfaceCopy();
  const { t, lang } = useI18n();
  const { data, update } = useStore();
  const toast = useToast();
  const [tab, setTab] = useState<"blocks" | "faqs">("blocks");
  const [block, setBlock] = useState<ContentBlock | null>(null);
  const [blockNew, setBlockNew] = useState(false);
  const [faq, setFaq] = useState<FAQ | null>(null);
  const [faqNew, setFaqNew] = useState(false);
  const [delBlock, setDelBlock] = useState<ContentBlock | null>(null);
  const [delFaq, setDelFaq] = useState<FAQ | null>(null);

  const saveBlock = () => {
    if (!block) return;
    update((d) => ({ ...d, content: blockNew ? [...d.content, block] : d.content.map((c) => (c.id === block.id ? block : c)) }));
    setBlock(null); toast.show(t("admin.settingsSaved"));
  };
  const saveFaq = () => {
    if (!faq) return;
    update((d) => ({ ...d, faqs: faqNew ? [...d.faqs, faq] : d.faqs.map((f) => (f.id === faq.id ? faq : f)) }));
    setFaq(null); toast.show(t("admin.settingsSaved"));
  };

  const needsAttention =
    data.content.filter((c) => c.status === "needs_verification").length +
    data.faqs.filter((f) => f.status === "needs_verification").length;

  const Missing = ({ rec }: { rec: Record<string, string> }) => {
    const m = missingLangs(rec as never);
    return m.length ? <span className="ms-2 rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] uppercase text-destructive">{m.length} {t("admin.missing")}</span> : null;
  };

  const cycleStatus = (current: ContentStatus): ContentStatus =>
    current === "published" ? "draft" : current === "draft" ? "needs_verification" : current === "needs_verification" ? "approved" : "published";

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">{t("admin.content")}</h1>

      {needsAttention > 0 && (
        <p className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="status">
          {needsAttention} {t("admin.needsAttention")}
        </p>
      )}

      <div className="mt-4 flex gap-2">
        {(["blocks", "faqs"] as const).map((x) => (
          <Button variant="ghost" key={x} onClick={() => setTab(x)}
            className={`rounded-sm px-4 py-1.5 text-sm ${tab === x ? "bg-primary text-primary-foreground" : "border border-border"}`}>
            {x === "blocks" ? t("admin.contentBlocks") : t("admin.faqs")}
          </Button>
        ))}
      </div>

      {tab === "blocks" && (
        <div className="mt-6 space-y-3">
          <Button variant="ghost" className={btnPrimary} onClick={() => { setBlock({ id: crypto.randomUUID(), key: "custom." + Date.now(), title: emptyL(), body: emptyL(), status: "draft" }); setBlockNew(true); }}>+ {t("admin.newBlock")}</Button>
          {data.content.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4">
              <div className="min-w-0">
                <p className="font-medium">{importedText(c.title, lang) || <span className="text-muted-foreground">({c.key})</span>}<Missing rec={c.title} /></p>
                <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">{c.key} · <StatusBadge status={c.status} /></p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" className={btnOutline} onClick={() => update((d) => ({ ...d, content: d.content.map((x) => x.id === c.id ? { ...x, status: cycleStatus(x.status) } : x) }))}>
                  {c.status === "published" ? t("admin.unpublish") : t(`admin.status.${cycleStatus(c.status)}`)}
                </Button>
                <Button variant="ghost" className={btnOutline} onClick={() => { setBlock(structuredClone(c)); setBlockNew(false); }}>{t("common.edit")}</Button>
                <Button variant="ghost" className={btnDanger} onClick={() => setDelBlock(c)}>{t("common.delete")}</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "faqs" && (
        <div className="mt-6 space-y-3">
          <Button variant="ghost" className={btnPrimary} onClick={() => { setFaq({ id: crypto.randomUUID(), question: emptyL(), answer: emptyL(), status: "draft" }); setFaqNew(true); }}>+ {t("admin.newFaq")}</Button>
          {data.faqs.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4">
              <div className="min-w-0">
                <p className="font-medium">{importedText(f.question, lang)}<Missing rec={f.question} /></p>
                <p className="mt-1"><StatusBadge status={f.status} /></p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" className={btnOutline} onClick={() => update((d) => ({ ...d, faqs: d.faqs.map((x) => x.id === f.id ? { ...x, status: cycleStatus(x.status) } : x) }))}>
                  {f.status === "published" ? t("admin.unpublish") : t(`admin.status.${cycleStatus(f.status)}`)}
                </Button>
                <Button variant="ghost" className={btnOutline} onClick={() => { setFaq(structuredClone(f)); setFaqNew(false); }}>{t("common.edit")}</Button>
                <Button variant="ghost" className={btnDanger} onClick={() => setDelFaq(f)}>{t("common.delete")}</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {block && (
        <Modal title={blockNew ? t("admin.newBlock") : block.key} onClose={() => setBlock(null)}>
          <div className="space-y-4">
            <label className="block text-sm">{ui('Key')}<input className={inputCls} value={block.key} onChange={(e) => setBlock({ ...block, key: e.target.value })} /></label>
            <LocalizedField label={ui('Title')} value={block.title} onChange={(v) => setBlock({ ...block, title: v })} />
            <LocalizedField label={ui('Body')} multiline value={block.body} onChange={(v) => setBlock({ ...block, body: v })} />
            <StatusSelect value={block.status} onChange={(s) => setBlock({ ...block, status: s })} />
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button variant="ghost" className={btnOutline} onClick={() => setBlock(null)}>{t("common.cancel")}</Button>
              <Button variant="ghost" className={btnPrimary} onClick={saveBlock}>{t("common.save")}</Button>
            </div>
          </div>
        </Modal>
      )}

      {faq && (
        <Modal title={t("admin.newFaq")} onClose={() => setFaq(null)}>
          <div className="space-y-4">
            <LocalizedField label={ui('Question')} value={faq.question} onChange={(v) => setFaq({ ...faq, question: v })} />
            <LocalizedField label={ui('Answer')} multiline value={faq.answer} onChange={(v) => setFaq({ ...faq, answer: v })} />
            <StatusSelect value={faq.status} onChange={(s) => setFaq({ ...faq, status: s })} />
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button variant="ghost" className={btnOutline} onClick={() => setFaq(null)}>{t("common.cancel")}</Button>
              <Button variant="ghost" className={btnPrimary} onClick={saveFaq}>{t("common.save")}</Button>
            </div>
          </div>
        </Modal>
      )}

      {delBlock && <ConfirmDialog message={t("admin.deleteConfirm")} onCancel={() => setDelBlock(null)} onConfirm={() => { update((d) => ({ ...d, content: d.content.filter((c) => c.id !== delBlock.id) })); setDelBlock(null); }} />}
      {delFaq && <ConfirmDialog message={t("admin.deleteConfirm")} onCancel={() => setDelFaq(null)} onConfirm={() => { update((d) => ({ ...d, faqs: d.faqs.filter((f) => f.id !== delFaq.id) })); setDelFaq(null); }} />}
      <Toast message={toast.msg} />
    </div>
  );
}
