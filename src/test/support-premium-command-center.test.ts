import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const inbox = readFileSync("src/routes/_authenticated/admin.support.tsx", "utf8");

describe("premium support command center", () => {
  it("uses a compact command header with real filter and search counts", () => {
    expect(inbox).toContain('data-support-command-header="true"');
    expect(inbox).toContain("totalInFilter");
    expect(inbox).toContain("visibleConversations.length");
    expect(inbox).toContain('section="support"');
    expect(inbox).toContain("inExportRange");
  });

  it("lays out conversation, thread, and customer context zones on desktop", () => {
    expect(inbox).toContain('data-support-workspace="three-zone"');
    expect(inbox).toContain("lg:grid-cols-[340px_minmax(0,1fr)]");
    expect(inbox).toContain("xl:grid-cols-[360px_minmax(0,1fr)_300px]");
    expect(inbox).toContain('data-support-context-zone="true"');
    expect(inbox).toContain("contextBody");
    expect(inbox).toContain("customerMessageCount");
    expect(inbox).toContain("staffMessageCount");
    expect(inbox).toContain("contextConversation.createdAt");
    expect(inbox).toContain("selectedEmail");
  });

  it("collapses to list or thread with expandable context on smaller screens", () => {
    expect(inbox).toContain('selectedId ? "hidden lg:flex" : "flex"');
    expect(inbox).toContain('selectedId ? "flex" : "hidden lg:flex"');
    expect(inbox).toContain('data-support-context-collapsed="true"');
    expect(inbox).toContain("<details");
    expect(inbox).toContain("xl:hidden");
    expect(inbox).toContain("rtl:rotate-180");
  });

  it("keeps exact names, search, filters, status, delete, and permissions", () => {
    expect(inbox).toContain("customerName={selectedName}");
    expect(inbox).toContain('type="search"');
    expect(inbox).toContain('(["open", "closed", ""] as const)');
    expect(inbox).toContain("apiSetSupportConversationStatus");
    expect(inbox).toContain("apiDeleteSupportConversation");
    expect(inbox).toContain("ConfirmDialog");
    expect(inbox).toContain("canWrite");
    expect(inbox).toContain("readOnly={!canWrite}");
    expect(inbox).toContain('dir="auto"');
  });

  it("marks selected, hover, focus, and unread states without fake presence", () => {
    expect(inbox).toContain("data-support-conversation-selected");
    expect(inbox).toContain("aria-current={selected}");
    expect(inbox).toContain("hover:bg-secondary/60");
    expect(inbox).toContain("focus-visible:ring-copper");
    expect(inbox).toContain("conversation.unreadCount > 99");
    expect(inbox).toContain("statusPill(conversation.status)");
    // Conversation status is labelled with an icon and text, never shown
    // as an online presence dot on the avatar.
    expect(inbox).not.toContain("bottom-0 end-0 size-3.5 rounded-full");
    expect(inbox).not.toContain("bottom-0 end-0 size-3 rounded-full");
    expect(inbox).not.toContain("online");
  });

  it("keeps realtime polling fallback and Arabic labels", () => {
    expect(inbox).toContain("refetchInterval: 30_000");
    expect(inbox).toContain("بيانات العميل");
    expect(inbox).toContain("ملخص قائمة الدعم");
    expect(inbox).toContain('lang === "ar"');
  });
});
