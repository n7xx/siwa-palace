import { apiJson } from "./client";
import {
  invalidApiResponse,
  isApiRecord,
  optionalApiString,
  requireApiString,
} from "./contracts-core";

/**
 * Text-only support chat contracts (backend/src/routes/support-chat.ts).
 * Kept in its own module so the lazy customer widget and the staff inbox
 * route pull it in without the whole admin contract surface. Responses
 * are shape-checked before use, like every other contract module.
 */

export type SupportSenderRole = "customer" | "staff";
export type SupportConversationStatus = "open" | "closed";

export interface ApiSupportMessage {
  id: string;
  seq: number;
  conversationId: string;
  senderRole: SupportSenderRole;
  body: string;
  createdAt: string;
}

export interface ApiSupportConversation {
  id: string;
  status: SupportConversationStatus;
  lastMessageAt: string | null;
  lastMessageSeq: number;
  createdAt: string;
  updatedAt: string;
  customerEmail?: string;
  customerName?: string;
  customerNationality?: string;
}

export interface ApiSupportThread {
  conversation: ApiSupportConversation | null;
  messages: ApiSupportMessage[];
  unreadCount: number;
  hasMore: boolean;
}

export interface ApiSupportConversationSummary extends ApiSupportConversation {
  customerEmail: string;
  customerName: string;
  customerNationality: string;
  lastMessageBody: string;
  lastMessageSenderRole: SupportSenderRole | null;
  unreadCount: number;
}

function parseCount(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw invalidApiResponse();
  return Math.floor(parsed);
}

function parseMessage(value: unknown): ApiSupportMessage {
  if (!isApiRecord(value)) throw invalidApiResponse();
  const senderRole = value["senderRole"];
  if (senderRole !== "customer" && senderRole !== "staff") throw invalidApiResponse();
  return {
    id: requireApiString(value, "id"),
    seq: parseCount(value["seq"]),
    conversationId: requireApiString(value, "conversationId"),
    senderRole,
    body: requireApiString(value, "body"),
    createdAt: optionalApiString(value, "createdAt"),
  };
}

function parseConversation(value: unknown): ApiSupportConversation {
  if (!isApiRecord(value)) throw invalidApiResponse();
  const status = value["status"];
  if (status !== "open" && status !== "closed") throw invalidApiResponse();
  const lastMessageAt = value["lastMessageAt"];
  return {
    id: requireApiString(value, "id"),
    status,
    lastMessageAt: typeof lastMessageAt === "string" ? lastMessageAt : null,
    lastMessageSeq: parseCount(value["lastMessageSeq"]),
    createdAt: optionalApiString(value, "createdAt"),
    updatedAt: optionalApiString(value, "updatedAt"),
    ...(typeof value["customerEmail"] === "string"
      ? { customerEmail: value["customerEmail"] }
      : {}),
    ...(typeof value["customerName"] === "string" ? { customerName: value["customerName"] } : {}),
    ...(typeof value["customerNationality"] === "string"
      ? { customerNationality: value["customerNationality"] }
      : {}),
  };
}

function parseThread(value: unknown): ApiSupportThread {
  if (!isApiRecord(value) || !Array.isArray(value["messages"])) throw invalidApiResponse();
  return {
    conversation: value["conversation"] === null ? null : parseConversation(value["conversation"]),
    messages: value["messages"].map(parseMessage),
    unreadCount: parseCount(value["unreadCount"]),
    hasMore: value["hasMore"] === true,
  };
}

function threadQuery(options: { limit?: number; beforeSeq?: number }): string {
  const params = new URLSearchParams();
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.beforeSeq !== undefined) params.set("beforeSeq", String(options.beforeSeq));
  const query = params.toString();
  return query ? `?${query}` : "";
}

export async function apiGetMySupportChat(
  options: { limit?: number; beforeSeq?: number } = {},
): Promise<ApiSupportThread> {
  return parseThread(await apiJson<unknown>(`/me/support-chat${threadQuery(options)}`));
}

export async function apiMySupportUnreadCount(): Promise<number> {
  const value = await apiJson<unknown>("/me/support-chat/unread-count");
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseCount(value["unreadCount"]);
}

export async function apiSendMySupportMessage(
  body: string,
  clientRequestId: string,
): Promise<ApiSupportMessage> {
  const value = await apiJson<unknown>("/me/support-chat/messages", {
    json: { body, clientRequestId },
  });
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseMessage(value["message"]);
}

export async function apiMarkMySupportChatRead(upToSeq?: number): Promise<number> {
  const value = await apiJson<unknown>("/me/support-chat/read", {
    json: upToSeq === undefined ? {} : { upToSeq },
  });
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseCount(value["unreadCount"]);
}

export async function apiListSupportConversations(
  options: { status?: SupportConversationStatus; limit?: number; offset?: number } = {},
): Promise<{ conversations: ApiSupportConversationSummary[]; total: number; hasMore: boolean }> {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  const query = params.toString();
  const value = await apiJson<unknown>(
    `/admin/support-chat/conversations${query ? `?${query}` : ""}`,
  );
  if (!isApiRecord(value) || !Array.isArray(value["conversations"])) {
    throw invalidApiResponse();
  }
  const conversations = value["conversations"].map((row) => {
    const base = parseConversation(row);
    if (!isApiRecord(row)) throw invalidApiResponse();
    const lastRole = row["lastMessageSenderRole"];
    return {
      ...base,
      customerEmail: optionalApiString(row, "customerEmail"),
      customerNationality: optionalApiString(row, "customerNationality"),
      customerName: optionalApiString(row, "customerName"),
      lastMessageBody: optionalApiString(row, "lastMessageBody"),
      lastMessageSenderRole: lastRole === "customer" || lastRole === "staff" ? lastRole : null,
      unreadCount: parseCount(row["unreadCount"]),
    } satisfies ApiSupportConversationSummary;
  });
  return {
    conversations,
    total: parseCount(value["total"]),
    hasMore: value["hasMore"] === true,
  };
}

export async function apiStaffSupportUnreadCount(): Promise<number> {
  const value = await apiJson<unknown>("/admin/support-chat/unread-count");
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseCount(value["unreadCount"]);
}

export async function apiGetSupportConversation(
  conversationId: string,
  options: { limit?: number; beforeSeq?: number } = {},
): Promise<ApiSupportThread> {
  return parseThread(
    await apiJson<unknown>(
      `/admin/support-chat/conversations/${encodeURIComponent(conversationId)}/messages${threadQuery(options)}`,
    ),
  );
}

export async function apiSendStaffSupportMessage(
  conversationId: string,
  body: string,
  clientRequestId: string,
): Promise<ApiSupportMessage> {
  const value = await apiJson<unknown>(
    `/admin/support-chat/conversations/${encodeURIComponent(conversationId)}/messages`,
    { json: { body, clientRequestId } },
  );
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseMessage(value["message"]);
}

export async function apiMarkSupportConversationRead(
  conversationId: string,
  upToSeq?: number,
): Promise<number> {
  const value = await apiJson<unknown>(
    `/admin/support-chat/conversations/${encodeURIComponent(conversationId)}/read`,
    { json: upToSeq === undefined ? {} : { upToSeq } },
  );
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseCount(value["unreadCount"]);
}

export async function apiSetSupportConversationStatus(
  conversationId: string,
  status: SupportConversationStatus,
): Promise<void> {
  await apiJson<unknown>(
    `/admin/support-chat/conversations/${encodeURIComponent(conversationId)}/status`,
    { method: "PATCH", json: { status } },
  );
}

export async function apiGetGuestSupportChat(
  token: string,
  options: { limit?: number; beforeSeq?: number } = {},
): Promise<ApiSupportThread> {
  return parseThread(
    await apiJson<unknown>(`/support-chat/guest${threadQuery(options)}`, {
      headers: { "x-support-guest-token": token },
    }),
  );
}

export async function apiSendGuestSupportMessage(input: {
  body: string;
  clientRequestId: string;
  token?: string | undefined;
  name?: string | undefined;
  email?: string | undefined;
  nationality?: string | undefined;
  captchaToken?: string | undefined;
}): Promise<{ message: ApiSupportMessage; guestToken?: string }> {
  const value = await apiJson<unknown>("/support-chat/guest/messages", {
    ...(input.token ? { headers: { "x-support-guest-token": input.token } } : {}),
    json: {
      body: input.body,
      clientRequestId: input.clientRequestId,
      ...(input.name ? { name: input.name } : {}),
      ...(input.email ? { email: input.email } : {}),
      ...(input.nationality ? { nationality: input.nationality } : {}),
      ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
    },
  });
  if (!isApiRecord(value)) throw invalidApiResponse();
  return {
    message: parseMessage(value["message"]),
    ...(typeof value["guestToken"] === "string" ? { guestToken: value["guestToken"] } : {}),
  };
}

export async function apiMarkGuestSupportChatRead(token: string): Promise<number> {
  const value = await apiJson<unknown>("/support-chat/guest/read", {
    headers: { "x-support-guest-token": token },
    json: {},
  });
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseCount(value["unreadCount"]);
}

export async function apiDeleteSupportConversation(conversationId: string): Promise<void> {
  await apiJson<unknown>(
    `/admin/support-chat/conversations/${encodeURIComponent(conversationId)}`,
    { method: "DELETE" },
  );
}

export interface ApiBookingMessageThread {
  reservationId: string;
  reference: string;
  guestName: string;
  guestEmail: string;
  accountLinked: boolean;
  messages: ApiSupportMessage[];
}

export async function apiGetBookingMessages(
  reservationId: string,
): Promise<ApiBookingMessageThread> {
  const value = await apiJson<unknown>(
    `/admin/reservations/${encodeURIComponent(reservationId)}/messages`,
  );
  if (!isApiRecord(value) || !Array.isArray(value["messages"])) throw invalidApiResponse();
  return {
    reservationId: requireApiString(value, "reservationId"),
    reference: requireApiString(value, "reference"),
    guestName: optionalApiString(value, "guestName"),
    guestEmail: optionalApiString(value, "guestEmail"),
    accountLinked: value["accountLinked"] === true,
    messages: value["messages"].map(parseMessage),
  };
}

export async function apiSendBookingMessage(
  reservationId: string,
  body: string,
  clientRequestId: string,
): Promise<ApiSupportMessage> {
  const value = await apiJson<unknown>(
    `/admin/reservations/${encodeURIComponent(reservationId)}/messages`,
    { json: { body, clientRequestId } },
  );
  if (!isApiRecord(value)) throw invalidApiResponse();
  return parseMessage(value["message"]);
}
