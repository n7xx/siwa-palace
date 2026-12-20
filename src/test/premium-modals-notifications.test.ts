import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("premium modals and notifications", () => {
  it("gives every shared dialog a premium surface and close control", () => {
    const dialog = read("src/components/ui/dialog.tsx");
    expect(dialog).toContain("premium-dialog");
    expect(dialog).toContain("backdrop-blur-md");
    expect(dialog).toContain("rounded-[1.75rem]");
    expect(dialog).toContain("border-copper/30");
    expect(dialog).toContain("from-copper via-amber-400 to-primary");
    expect(dialog).toContain("focus-visible:ring-4 focus-visible:ring-copper/25");
    expect(dialog).toContain("max-h-[calc(100dvh-1rem)]");
  });

  it("styles admin modals, confirmations and the internal toast", () => {
    const admin = read("src/components/admin/AdminUI.tsx");
    expect(admin).toContain("premium-admin-modal");
    expect(admin).toContain("premium-confirm-dialog");
    expect(admin).toContain("premium-admin-toast");
    expect(admin).toContain("TriangleAlert");
    expect(admin).toContain("CheckCircle2");
    expect(admin).toContain("admin-scroll min-h-0 flex-1 overflow-y-auto");
  });

  it("styles Sonner toasts by status with premium actions", () => {
    const sonner = read("src/components/ui/sonner.tsx");
    expect(sonner).toContain("premium-toast");
    expect(sonner).toContain("CircleCheck");
    expect(sonner).toContain("CircleAlert");
    expect(sonner).toContain("TriangleAlert");
    expect(sonner).toContain("closeButton");
    expect(sonner).toContain("!rounded-[1.25rem]");
  });

  it("styles the notification panel, trigger and support dialog", () => {
    const notifications = read("src/components/admin/AdminNotifications.tsx");
    expect(notifications).toContain("premium-notifications-panel");
    expect(notifications).toContain("rounded-[1.75rem]");
    expect(notifications).toContain("group/notification");
    expect(notifications).toContain('role="dialog"');
    const support = read("src/components/SupportChatWidget.tsx");
    expect(support).toContain("premium-support-dialog");
    expect(support).toContain("rounded-[1.75rem]");
  });

  it("styles popovers, command dialogs and sign-out confirmation", () => {
    expect(read("src/components/ui/popover.tsx")).toContain("premium-popover");
    expect(read("src/components/ui/command.tsx")).toContain("rounded-[1.5rem]");
    expect(read("src/components/SignOutConfirmDialog.tsx")).toContain("premium-signout-dialog");
  });
});
