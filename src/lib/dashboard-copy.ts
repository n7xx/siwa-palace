import { useI18n } from "./i18n";
import { formatCount, localize, type SiteLang } from "@/lib/locales";
import type { Lang } from "./types";
import { registerEnglishTuple, tupleCopyFor } from "./tuple-copy";
import { dashboardData as englishDashboardData } from "./tuple-copy/en-dashboard";

/** English dashboard copy; other locales load per language via tuple-copy. */
registerEnglishTuple("dashboardData", englishDashboardData);
export const dashboardText = englishDashboardData;
export type DashboardKey = keyof typeof dashboardText;

export function dashboardCopyFor(lang: SiteLang, key: DashboardKey): string {
  return localize(lang, (base) => tupleCopyFor(base, "dashboardData", key));
}

export function useDashboardCopy() {
  const { lang } = useI18n();
  return (key: DashboardKey): string => dashboardCopyFor(lang, key);
}

export function demoL(
  en: string,
  ar: string,
  fr: string,
  de: string,
  it: string,
  es: string,
  ru: string,
): Record<Lang, string> {
  return { en, ar, fr, de, it, es, ru };
}

/** Count label with CLDR plural form, e.g. "1 room" / "3 rooms" / "٣ غرف". */
export function dashboardCount(
  lang: SiteLang,
  count: number,
  key: "units" | "languagesCount",
): string {
  return formatCount(lang, count, {
    one: dashboardCopyFor(lang, `${key}One`),
    two: dashboardCopyFor(lang, `${key}Two`),
    few: dashboardCopyFor(lang, `${key}Few`),
    many: dashboardCopyFor(lang, `${key}Many`),
    other: dashboardCopyFor(lang, key),
  });
}

const ACTIVITY_KEYS: Record<string, DashboardKey> = {
  "reservation.created": "activityReservationCreated",
  "reservation.updated": "activityReservationUpdated",
  "reservation.status_changed": "activityReservationStatusChanged",
  "reservation.rescheduled": "activityReservationRescheduled",
  "reservation.guest_details_updated": "activityGuestDetailsUpdated",
  "reservation.payment_deadline_set": "activityPaymentDeadlineSet",
  "reservation.payment_deadline_expired": "activityPaymentDeadlineExpired",
  guest_cancel: "activityGuestCancelled",
  "hold.created": "activityHoldCreated",
  "hold.released": "activityHoldReleased",
  "hold.expired": "activityHoldExpired",
  "hold.converted": "activityHoldConverted",
  "payment.payment_recorded": "activityPaymentRecorded",
  "payment.refund_recorded": "activityRefundRecorded",
  "payment.updated": "activityPaymentUpdated",
  "payment.tab_verified": "activityTabPaymentVerified",
  "payment.tab_manual_review": "activityTabManualReview",
  "tab_receipt.recorded": "activityTabReceiptRecorded",
  "tab_receipt.voided": "activityTabReceiptVoided",
  "email_preview.sent": "activityEmailPreviewSent",
  "email_preview.failed": "activityEmailPreviewFailed",
  "email_outbox.retried": "activityEmailRetried",
  "email_outbox.flushed": "activityEmailQueueFlushed",
  "contact_message.status_changed": "activityMessageStatusChanged",
  "contact_message.deleted": "activityMessageDeleted",
  "invitation.created": "activityInvitationCreated",
  "invitation.resent": "activityInvitationCreated",
  "invitation.email_resent": "activityInvitationCreated",
  "invitation.resend_manual_fallback": "activityInvitationCreated",
  "invitation.accepted": "activityInvitationAccepted",
  "invitation.revoked": "activityInvitationRevoked",
  "invitation.expired": "activityInvitationExpired",
  "invitation.rejected": "activityInvitationRejected",
  "role.revoked": "activityRoleRevoked",
  "admin.delete_user": "activityUserDeleted",
  "admin.disable_user": "activityUserDisabled",
  "admin.enable_user": "activityUserEnabled",
  "team_user.created": "activityTeamUserCreated",
  "team_user.password_reset": "activityTeamPasswordReset",
  "admin.revoke_user_sessions": "activityUserSessionsRevoked",
  "security.revoke_all_sessions": "activityAllSessionsRevoked",
  "bootstrap.claimed": "activityAdminClaimed",
  "bootstrap.rejected": "activityAdminClaimRejected",
  "reauth.failed": "activityReauthFailed",
  "storage.uploaded": "activityFileUploaded",
  "storage.deleted": "activityFileDeleted",
  "storage.sweep_completed": "activityStorageCleanup",
  "maintenance.tick_completed": "activityMaintenanceCompleted",
};

/** Human, localized audit label; never show a raw dotted/underscored code. */
export function activityLabel(dc: (key: DashboardKey) => string, action: string): string {
  const key = ACTIVITY_KEYS[action];
  if (key) return dc(key);
  const crud = action.match(/^(.+)\.(created|updated|deleted)$/);
  if (crud) {
    return dc(
      crud[2] === "created"
        ? "activityRecordCreated"
        : crud[2] === "updated"
          ? "activityRecordUpdated"
          : "activityRecordDeleted",
    );
  }
  return dc("activityRecordUpdated");
}
