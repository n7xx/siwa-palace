import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useGuestAuth } from "@/lib/auth-context";
import { apiMyReservations } from "@/lib/api/contracts";
import { apiMySupportUnreadCount } from "@/lib/api/support-chat";
import { useI18n } from "@/lib/i18n";

export function GuestNotificationBell() {
  const { user } = useGuestAuth();
  const { lang } = useI18n();
  const label = lang === "ar" ? "الإشعارات" : "Notifications";
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = () =>
      Promise.allSettled([apiMyReservations(), apiMySupportUnreadCount()]).then(
        ([rows, unread]) => {
          if (!alive) return;
          const links =
            rows.status === "fulfilled"
              ? rows.value.filter((r) => r.payment_link_url && !r.payment_link_seen_at).length
              : 0;
          const messages = unread.status === "fulfilled" ? unread.value : 0;
          setCount(links + messages);
        },
      );
    void load();
    const timer = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [user]);
  if (!user) return null;
  return (
    <Link
      to="/account"
      aria-label={count ? `${label}: ${count}` : label}
      title={label}
      className="relative grid size-11 place-items-center rounded-full border border-current/20 bg-current/5"
    >
      <Bell aria-hidden className="size-5" />
      {count > 0 && (
        <span className="absolute -end-1 -top-1 grid min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-5 text-white">
          {count}
        </span>
      )}
    </Link>
  );
}
