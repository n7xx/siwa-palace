import { useI18n } from "./i18n";
import { baseOf, type SiteLang } from "./locales";

/**
 * Support-chat wording. English and Arabic are authored; other interface
 * languages fall back to English (the documented dashboard-copy rule) so
 * labels are never blank.
 */
export type SupportChatCopyKey =
  | "title"
  | "open"
  | "close"
  | "placeholder"
  | "send"
  | "sending"
  | "empty"
  | "emptyHint"
  | "you"
  | "team"
  | "unread"
  | "newReply"
  | "loadError"
  | "retry"
  | "sendError"
  | "rateLimited"
  | "tooLong"
  | "loadOlder"
  | "inbox"
  | "noConversations"
  | "all"
  | "openStatus"
  | "closedStatus"
  | "closeConversation"
  | "reopenConversation"
  | "selectConversation"
  | "replyPlaceholder"
  | "back"
  | "customer"
  | "statusUpdated"
  | "entryHint"
  | "signInToChat"
  | "staffInbox"
  | "guestName"
  | "guestEmail"
  | "optional"
  | "deleteConversation"
  | "confirmDeleteConversation"
  | "conversationDeleted"
  | "deleteError"
  | "searchConversations"
  | "noSearchResults"
  | "today"
  | "yesterday"
  | "conversations"
  | "lastMessageFromYou";

const en: Record<SupportChatCopyKey, string> = {
  title: "Support chat",
  open: "Open support chat",
  close: "Close support chat",
  placeholder: "Write your message…",
  send: "Send",
  sending: "Sending…",
  empty: "No messages yet.",
  emptyHint: "Send us a message and the Siwa Palace team will reply here.",
  you: "You",
  team: "Siwa Palace team",
  unread: "unread messages",
  newReply: "New reply from the Siwa Palace team",
  loadError: "Could not load the chat.",
  retry: "Retry",
  sendError: "Could not send. Please try again.",
  rateLimited: "Too many messages. Please wait a few minutes and try again.",
  tooLong: "Message is too long (2000 characters maximum).",
  loadOlder: "Load older messages",
  inbox: "Support chat",
  noConversations: "No support conversations yet.",
  all: "All",
  openStatus: "Open",
  closedStatus: "Closed",
  closeConversation: "Close conversation",
  reopenConversation: "Reopen conversation",
  selectConversation: "Select a conversation to read and reply.",
  replyPlaceholder: "Write a reply…",
  back: "Back to conversations",
  customer: "Customer",
  statusUpdated: "Conversation status updated.",
  entryHint: "Message us here and the Siwa Palace team will reply in this chat.",
  signInToChat: "Sign in and open the chat",
  staffInbox: "Open support inbox",
  guestName: "Name (optional)",
  guestEmail: "Email (optional)",
  optional: "Optional",
  deleteConversation: "Delete conversation",
  confirmDeleteConversation:
    "Delete this conversation? It will disappear from the inbox and the customer or guest will no longer be able to open it. This cannot be undone from the dashboard.",
  conversationDeleted: "Conversation deleted.",
  deleteError: "Could not delete the conversation. Please try again.",
  searchConversations: "Search conversations",
  noSearchResults: "No conversations match your search.",
  today: "Today",
  yesterday: "Yesterday",
  conversations: "Conversations",
  lastMessageFromYou: "You",
};

const ar: Record<SupportChatCopyKey, string> = {
  title: "شات الدعم",
  open: "افتح شات الدعم",
  close: "اقفل شات الدعم",
  placeholder: "اكتب رسالتك…",
  send: "ابعت",
  sending: "بيتبعت…",
  empty: "لسه مفيش رسائل.",
  emptyHint: "ابعت لنا رسالة وفريق سيوة بالاس هيرد عليك هنا.",
  you: "إنت",
  team: "فريق سيوة بالاس",
  unread: "رسائل غير مقروءة",
  newReply: "رد جديد من فريق سيوة بالاس",
  loadError: "معرفناش نحمّل الشات.",
  retry: "حاول تاني",
  sendError: "الرسالة ما اتبعتتش. حاول تاني.",
  rateLimited: "رسائل كتير. استنى كام دقيقة وحاول تاني.",
  tooLong: "الرسالة طويلة زيادة (الحد الأقصى 2000 حرف).",
  loadOlder: "حمّل رسائل أقدم",
  inbox: "شات الدعم",
  noConversations: "لسه مفيش محادثات دعم.",
  all: "الكل",
  openStatus: "مفتوحة",
  closedStatus: "مقفولة",
  closeConversation: "اقفل المحادثة",
  reopenConversation: "افتح المحادثة تاني",
  selectConversation: "اختار محادثة عشان تقرا وترد.",
  replyPlaceholder: "اكتب رد…",
  back: "ارجع للمحادثات",
  customer: "العميل",
  statusUpdated: "اتحدثت حالة المحادثة.",
  entryHint: "كلمنا هنا وفريق سيوة بالاس هيرد عليك في نفس الشات.",
  signInToChat: "سجل دخولك وافتح الشات",
  staffInbox: "افتح صندوق شات الدعم",
  guestName: "الاسم (اختياري)",
  guestEmail: "الإيميل (اختياري)",
  optional: "اختياري",
  deleteConversation: "احذف المحادثة",
  confirmDeleteConversation:
    "تحذف المحادثة دي؟ هتختفي من صندوق الدعم والعميل أو الضيف مش هيقدر يفتحها تاني. ومش هتقدر ترجعها من الداشبورد.",
  conversationDeleted: "المحادثة اتحذفت.",
  deleteError: "المحادثة ما اتحذفتش. حاول تاني.",
  searchConversations: "دور في المحادثات",
  noSearchResults: "مفيش محادثات مطابقة لبحثك.",
  today: "النهاردة",
  yesterday: "امبارح",
  conversations: "المحادثات",
  lastMessageFromYou: "إنت",
};

export function supportChatCopy(lang: SiteLang, key: SupportChatCopyKey): string {
  return baseOf(lang) === "ar" ? ar[key] : en[key];
}

export function useSupportChatCopy() {
  const { lang } = useI18n();
  return (key: SupportChatCopyKey) => supportChatCopy(lang, key);
}
