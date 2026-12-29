import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const messages = readFileSync("src/routes/_authenticated/admin.messages.tsx", "utf8");

describe("messages inbox workspace", () => {
  it("uses a master detail inbox instead of stacked accordions", () => {
    expect(messages).toContain('data-deep-premium="messages"');
    expect(messages).toContain("lg:grid-cols-[340px_minmax(0,1fr)]");
    expect(messages).toContain("sticky top-3");
    expect(messages).toContain("aria-current={active}");
  });
  it("keeps search, reply, archive, restore and delete actions", () => {
    expect(messages).toContain("setQuery");
    expect(messages).toContain("apiReplyContactMessage");
    expect(messages).toContain("account_linked");
    expect(messages).toContain("no-reply@siwapalace.com");
    expect(messages).toContain('setStatus(selected.id, "archived")');
    expect(messages).toContain('setStatus(selected.id, "read")');
    expect(messages).toContain("setConfirmDelete(selected.id)");
  });
  it("shows the full conversation history, not only a replied badge", () => {
    expect(messages).toContain("ConversationHistory");
    expect(messages).toContain("سجل المحادثة");
    expect(messages).toContain("message.replies.map");
    expect(messages).toContain("reply.body");
    expect(messages).toContain("reply.sender_name");
    expect(messages).toContain("شات الحساب");
    expect(messages).toContain("إيميل اتبعت");
    expect(messages).toContain("whitespace-pre-wrap break-words");
  });
});
