import { Suspense, lazy } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGuestAuth } from "@/lib/auth-context";
import {
  SUPPORT_CHAT_RETURN_PATH,
  requestSupportChatOpen,
  supportChatEntryKind,
} from "@/lib/support-chat-entry";
import { useSupportChatCopy } from "@/lib/support-chat-copy";

const LazySupportChatWidget = lazy(() =>
  import("@/components/SupportChatWidget").then((m) => ({ default: m.SupportChatWidget })),
);

/**
 * Obvious support-chat entry points. Verified customers get the floating
 * chat itself; everyone else gets a clearly labelled floating button that
 * signs them in and returns to Contact with the chat opening. Staff are
 * sent to the dashboard inbox instead of the customer thread.
 */
export function SupportChatEntry({ variant = "floating" }: { variant?: "floating" | "contact" }) {
  const copy = useSupportChatCopy();
  const { user, roles, loading } = useGuestAuth();
  const { pathname } = useLocation();
  const kind = supportChatEntryKind({ loading, user, roles, pathname });

  if (variant === "floating" && (kind === "customer" || kind === "guest")) {
    return (
      <Suspense fallback={null}>
        <LazySupportChatWidget guest={kind === "guest"} />
      </Suspense>
    );
  }
  if (kind === "hidden") return null;

  const action =
    kind === "customer" || kind === "guest" ? (
      <Button
        type="button"
        size="lg"
        className={
          variant === "floating"
            ? "support-compact size-12 rounded-full p-0 shadow-lg sm:h-12 sm:w-auto sm:px-5"
            : "min-h-12 shrink-0"
        }
        onClick={requestSupportChatOpen}
        aria-label={copy("open")}
        title={copy("title")}
      >
        <MessageCircle aria-hidden />
        <span className={variant === "floating" ? "hidden sm:inline" : undefined}>
          {copy("open")}
        </span>
      </Button>
    ) : kind === "staff" ? (
      <Button
        asChild
        size="lg"
        className={
          variant === "floating"
            ? "support-compact size-12 rounded-full p-0 shadow-lg sm:h-12 sm:w-auto sm:px-5"
            : "min-h-12 shrink-0"
        }
      >
        <Link to="/admin/support" aria-label={copy("staffInbox")} title={copy("title")}>
          <MessageCircle aria-hidden />
          <span className={variant === "floating" ? "hidden sm:inline" : undefined}>
            {variant === "floating" ? copy("title") : copy("staffInbox")}
          </span>
        </Link>
      </Button>
    ) : (
      <Button
        asChild
        size="lg"
        className={
          variant === "floating"
            ? "support-compact size-12 rounded-full p-0 shadow-lg sm:h-12 sm:w-auto sm:px-5"
            : "min-h-12 shrink-0"
        }
      >
        <Link
          to="/auth"
          search={{ next: SUPPORT_CHAT_RETURN_PATH }}
          aria-label={copy("signInToChat")}
          title={copy("title")}
        >
          <MessageCircle aria-hidden />
          <span className={variant === "floating" ? "hidden sm:inline" : undefined}>
            {variant === "floating" ? copy("title") : copy("signInToChat")}
          </span>
        </Link>
      </Button>
    );

  if (variant === "floating") {
    return <div className="support-floating fixed end-4 z-[60]">{action}</div>;
  }

  return (
    <section
      aria-label={copy("title")}
      className="mx-auto mt-10 flex max-w-7xl flex-col gap-5 px-5 sm:flex-row sm:items-center sm:justify-between lg:px-8"
    >
      <div className="flex items-start gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-5 sm:flex-1 sm:p-6">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          <MessageCircle aria-hidden />
        </span>
        <div>
          <h2 className="font-display text-3xl">{copy("title")}</h2>
          <p className="mt-1 leading-relaxed text-muted-foreground">{copy("entryHint")}</p>
        </div>
      </div>
      {action}
    </section>
  );
}
