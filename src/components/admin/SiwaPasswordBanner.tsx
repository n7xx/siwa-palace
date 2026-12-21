import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiListLinkedAccounts } from "@/lib/api/contracts";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useStaffRole } from "@/lib/backend/roles";

/**
 * Shown to an admin who has no Siwa password yet, on the dashboard
 * overview and the users page. Sensitive user actions confirm with
 * that password, so the banner links straight to the create form in
 * account security. It stays hidden while loading, on error, and
 * once a credential account exists.
 */
export function SiwaPasswordBanner() {
  const dc = useDashboardCopy();
  const role = useStaffRole();
  const accountsQuery = useQuery({
    queryKey: ["api-linked-accounts"],
    queryFn: apiListLinkedAccounts,
    enabled: role.isAdmin,
  });
  if (!role.isAdmin || !accountsQuery.data) return null;
  if (accountsQuery.data.some((account) => account.providerId === "credential")) return null;
  return (
    <section
      aria-labelledby="siwa-password-banner-title"
      className="premium-panel flex flex-col items-stretch gap-4 sm:flex-row sm:flex-wrap sm:items-center border-copper/50 bg-copper/10 p-4 sm:p-5"
    >
      <span className="users-section-icon" aria-hidden>
        <KeyRound size={19} />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="siwa-password-banner-title" className="users-section-title">
          {dc("siwaPasswordBannerTitle")}
        </h2>
        <p className="users-section-subtitle">{dc("siwaPasswordBannerHint")}</p>
      </div>
      <Button asChild className="min-h-11 w-full rounded-full px-5 font-extrabold sm:w-auto">
        <Link to="/account" hash="security">
          <KeyRound aria-hidden />
          {dc("siwaPasswordBannerAction")}
        </Link>
      </Button>
    </section>
  );
}
