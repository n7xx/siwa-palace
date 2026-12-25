import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ApiError } from "@/lib/api/client";
import {
  apiGetMySupportChat,
  apiListSupportConversations,
  apiSendMySupportMessage,
  apiDeleteSupportConversation,
  apiSendStaffSupportMessage,
} from "@/lib/api/support-chat";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  notificationCategory,
  notificationRoute,
  shouldNotify,
} from "@/lib/admin-notifications";
import { supportChatCopy } from "@/lib/support-chat-copy";
import {
  SUPPORT_CHAT_OPEN_EVENT,
  SUPPORT_CHAT_RETURN_PATH,
  supportChatEntryKind,
} from "@/lib/support-chat-entry";

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) =>
    handler(String(input), init),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const message = {
  id: "m1",
  seq: 3,
  conversationId: "c1",
  senderRole: "staff",
  body: "Hello",
  createdAt: "2026-12-19T10:00:00.000Z",
};

describe("support chat contracts", () => {
  it("parses the customer thread and unread count", async () => {
    mockFetch(
      () =>
        new Response(
          JSON.stringify({
            conversation: {
              id: "c1",
              status: "open",
              lastMessageAt: "2026-12-19T10:00:00.000Z",
              lastMessageSeq: 3,
              createdAt: "2026-12-19T09:00:00.000Z",
              updatedAt: "2026-12-19T10:00:00.000Z",
            },
            messages: [message],
            unreadCount: 1,
            hasMore: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    const thread = await apiGetMySupportChat();
    expect(thread.unreadCount).toBe(1);
    expect(thread.messages[0]?.body).toBe("Hello");
    expect(thread.conversation?.status).toBe("open");
  });

  it("rejects malformed message rows instead of trusting them", async () => {
    mockFetch(
      () =>
        new Response(
          JSON.stringify({
            conversation: null,
            messages: [{ ...message, senderRole: "system" }],
            unreadCount: 0,
            hasMore: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    await expect(apiGetMySupportChat()).rejects.toBeInstanceOf(ApiError);
  });

  it("sends text only with an idempotency request id", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    mockFetch((url, init) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ message, conversationId: "c1", replay: false }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    });
    await apiSendMySupportMessage("hi", "req-1");
    await apiSendStaffSupportMessage("c 1", "reply", "req-2");
    expect(calls).toEqual([
      { url: "/api/me/support-chat/messages", body: { body: "hi", clientRequestId: "req-1" } },
      {
        url: "/api/admin/support-chat/conversations/c%201/messages",
        body: { body: "reply", clientRequestId: "req-2" },
      },
    ]);
  });

  it("parses the staff inbox list with per-staff unread", async () => {
    mockFetch(
      () =>
        new Response(
          JSON.stringify({
            conversations: [
              {
                id: "c1",
                status: "open",
                customerEmail: "guest@example.com",
                customerName: "Guest",
                lastMessageAt: "2026-12-19T10:00:00.000Z",
                lastMessageSeq: 3,
                lastMessageBody: "Hello",
                lastMessageSenderRole: "customer",
                unreadCount: 2,
                createdAt: "2026-12-19T09:00:00.000Z",
                updatedAt: "2026-12-19T10:00:00.000Z",
              },
            ],
            total: 1,
            hasMore: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    const result = await apiListSupportConversations({ status: "open" });
    expect(result.conversations[0]?.unreadCount).toBe(2);
    expect(result.conversations[0]?.customerEmail).toBe("guest@example.com");
  });
});

describe("support chat proxy allowlist", () => {
  it("allows exactly the registered support routes", () => {
    expect(isAllowedApiRoute("GET", "/api/me/support-chat")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/me/support-chat/unread-count")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/me/support-chat/messages")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/me/support-chat/read")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/support-chat/conversations")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/support-chat/unread-count")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/support-chat/conversations/abc-123/messages")).toBe(
      true,
    );
    expect(
      isAllowedApiRoute("POST", "/api/admin/support-chat/conversations/abc-123/messages"),
    ).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/support-chat/conversations/abc-123/read")).toBe(
      true,
    );
    expect(isAllowedApiRoute("PATCH", "/api/admin/support-chat/conversations/abc-123/status")).toBe(
      true,
    );
    expect(isAllowedApiRoute("GET", "/api/support-chat/guest")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/support-chat/guest/messages")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/support-chat/guest/read")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/reservations/SP-BKMSG1/messages")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/reservations/SP-BKMSG1/messages")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/reservations/SP-BKMSG1/messages")).toBe(false);
    expect(isAllowedApiRoute("DELETE", "/api/me/support-chat")).toBe(false);
    expect(isAllowedApiRoute("DELETE", "/api/admin/support-chat/conversations/abc-123")).toBe(true);
  });
});

describe("support chat staff notifications", () => {
  const now = Date.parse("2026-12-19T10:00:00Z");
  const event = (action: string) => ({
    id: "42",
    resource: "support_inbox",
    action,
    subjectId: "c1",
    at: "2026-12-19T09:59:30Z",
  });

  it("routes customer messages to the support inbox as messages", () => {
    expect(notificationCategory("support_inbox")).toBe("messages");
    expect(notificationRoute("support_inbox")).toBe("/admin/support");
    expect(
      shouldNotify(event("created"), DEFAULT_NOTIFICATION_PREFERENCES, new Set(), now)?.category,
    ).toBe("messages");
  });

  it("does not notify staff about their own replies, reads, or status sync", () => {
    for (const action of ["updated", "seen"]) {
      expect(
        shouldNotify(event(action), DEFAULT_NOTIFICATION_PREFERENCES, new Set(), now),
      ).toBeNull();
    }
  });

  it("has Arabic and English copy with English fallback", () => {
    expect(supportChatCopy("ar", "title")).toBe("شات الدعم");
    expect(supportChatCopy("en", "title")).toBe("Support chat");
    expect(supportChatCopy("fr", "title")).toBe("Support chat");
  });
});

describe("support chat entry points", () => {
  const verified = { emailVerified: true };
  const unverified = { emailVerified: false };

  it("shows an obvious entry to everyone outside admin and auth", () => {
    expect(supportChatEntryKind({ loading: false, user: verified, roles: [], pathname: "/" })).toBe(
      "customer",
    );
    expect(supportChatEntryKind({ loading: false, user: null, roles: [], pathname: "/" })).toBe(
      "guest",
    );
    expect(
      supportChatEntryKind({ loading: false, user: unverified, roles: [], pathname: "/contact" }),
    ).toBe("guest");
    expect(
      supportChatEntryKind({ loading: false, user: verified, roles: ["staff"], pathname: "/" }),
    ).toBe("staff");
    expect(
      supportChatEntryKind({
        loading: false,
        user: verified,
        roles: ["admin"],
        pathname: "/admin",
      }),
    ).toBe("hidden");
    expect(supportChatEntryKind({ loading: false, user: null, roles: [], pathname: "/auth" })).toBe(
      "hidden",
    );
    expect(supportChatEntryKind({ loading: true, user: null, roles: [], pathname: "/" })).toBe(
      "hidden",
    );
  });

  it("returns signed-in visitors to Contact and opens the same chat", () => {
    expect(SUPPORT_CHAT_RETURN_PATH).toBe("/contact?support=open");
    const entry = readFileSync("src/components/SupportChatEntry.tsx", "utf8");
    const contact = readFileSync("src/routes/contact.tsx", "utf8");
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    const widget = readFileSync("src/components/SupportChatWidget.tsx", "utf8");
    expect(contact).toContain('<SupportChatEntry variant="contact" />');
    expect(root).toContain("<SupportChatEntry />");
    expect(entry).toContain("requestSupportChatOpen");
    expect(entry).toContain('to="/admin/support"');
    expect(widget).toContain("SUPPORT_CHAT_OPEN_EVENT");
    expect(widget).toContain('params.get("support") === "open"');
    // Compact on small screens (#83): icon-only below sm with the full
    // accessible name, labelled pill from sm up.
    expect(widget).toContain('className="hidden sm:inline">{copy("title")}');
    expect(widget).toContain("support-compact");
    expect(SUPPORT_CHAT_OPEN_EVENT).toBe("siwa:open-support-chat");
  });

  it("labels the entry in Arabic and English", () => {
    expect(supportChatCopy("ar", "signInToChat")).toContain("افتح الشات");
    expect(supportChatCopy("en", "signInToChat")).toContain("open the chat");
    expect(supportChatCopy("ar", "entryHint")).toContain("هيرد عليك");
  });
});

describe("support conversation deletion", () => {
  it("calls the staff delete endpoint and has Arabic confirmation copy", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    mockFetch((url, init) => {
      calls.push({ url, method: String(init.method) });
      return new Response(JSON.stringify({ ok: true, deleted: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    await apiDeleteSupportConversation("c 1");
    expect(calls).toEqual([
      { url: "/api/admin/support-chat/conversations/c%201", method: "DELETE" },
    ]);
    expect(supportChatCopy("ar", "deleteConversation")).toBe("احذف المحادثة");
    expect(supportChatCopy("ar", "confirmDeleteConversation")).toContain("هتختفي");
    const inbox = readFileSync("src/routes/_authenticated/admin.support.tsx", "utf8");
    expect(inbox).toContain("ConfirmDialog");
    expect(inbox).toContain("canWrite");
    expect(inbox).toContain("btnDanger");
    const widget = readFileSync("src/components/SupportChatWidget.tsx", "utf8");
    expect(widget).toContain("localStorage.removeItem");
  });
});

describe("professional support chat redesign", () => {
  it("has searchable conversation list with avatars, status, and unread badges", () => {
    const inbox = readFileSync("src/routes/_authenticated/admin.support.tsx", "utf8");
    expect(inbox).toContain('type="search"');
    expect(inbox).toContain("visibleConversations");
    expect(inbox).toContain("avatarColor");
    expect(inbox).toContain("conversation.unreadCount > 99");
    expect(inbox).toContain("bg-emerald-500");
    expect(inbox).toContain("xl:grid-cols-[360px_minmax(0,1fr)_300px]");
    expect(supportChatCopy("ar", "searchConversations")).toContain("المحادثات");
  });

  it("groups bubbles by sender and Cairo day with a modern composer", () => {
    const thread = readFileSync("src/components/SupportChatThread.tsx", "utf8");
    expect(thread).toContain("GROUP_GAP_MS");
    expect(thread).toContain("startsDay");
    expect(thread).toContain("sticky top-0");
    expect(thread).toContain("SendHorizonal");
    expect(thread).toContain("rounded-3xl");
    expect(thread).toContain('dir="auto"');
    expect(supportChatCopy("ar", "today")).toBe("النهاردة");
  });
});

describe("customer name in support chat", () => {
  it("uses the exact registered or guest-written name in list, header, bubble, and avatar", () => {
    const backend = readFileSync("backend/src/routes/support-chat.ts", "utf8");
    const inbox = readFileSync("src/routes/_authenticated/admin.support.tsx", "utf8");
    const thread = readFileSync("src/components/SupportChatThread.tsx", "utf8");
    expect(backend.match(/WHEN u\.name/g)).toHaveLength(2);
    expect(backend.match(/c\.guest_name/g)?.length).toBeGreaterThanOrEqual(2);
    expect(inbox).toContain("customerName={selectedName}");
    expect(thread).toContain('exactCustomerName ?? copy("customer")');
    expect(thread).not.toContain("toLocaleUpperCase(lang)");
    expect(inbox).not.toContain("toLocaleUpperCase()");
  });
});
