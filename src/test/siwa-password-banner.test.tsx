import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SiwaPasswordBanner } from "@/components/admin/SiwaPasswordBanner";
import { I18nProvider } from "@/lib/i18n";
import { dashboardData as en } from "@/lib/tuple-copy/en-dashboard";

const mocks = vi.hoisted(() => ({
  role: { isAdmin: true, isStaff: true, canWrite: true, loading: false, userId: "admin-1" },
  apiListLinkedAccounts: vi.fn(),
}));

vi.mock("@/lib/backend/roles", () => ({ useStaffRole: () => mocks.role }));
vi.mock("@/lib/api/contracts", () => ({
  apiListLinkedAccounts: mocks.apiListLinkedAccounts,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, hash }: { children: React.ReactNode; to: string; hash?: string }) => (
    <a href={hash ? `${to}#${hash}` : to}>{children}</a>
  ),
}));

function renderBanner() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <SiwaPasswordBanner />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = { isAdmin: true, isStaff: true, canWrite: true, loading: false, userId: "admin-1" };
});

afterEach(() => cleanup());

describe("SiwaPasswordBanner", () => {
  it("links an admin without a credential to account security", async () => {
    mocks.apiListLinkedAccounts.mockResolvedValue([
      { id: "row-google", providerId: "google", accountId: "g-1" },
    ]);
    renderBanner();
    expect(await screen.findByText(en.siwaPasswordBannerTitle)).toBeTruthy();
    const link = screen.getByRole("link", { name: new RegExp(en.siwaPasswordBannerAction) });
    expect(link.getAttribute("href")).toBe("/account#security");
  });

  it("stays hidden once a credential exists and for non-admins", async () => {
    mocks.apiListLinkedAccounts.mockResolvedValue([
      { id: "row-cred", providerId: "credential", accountId: "admin-1" },
    ]);
    renderBanner();
    await vi.waitFor(() => expect(mocks.apiListLinkedAccounts).toHaveBeenCalled());
    expect(screen.queryByText(en.siwaPasswordBannerTitle)).toBeNull();
    cleanup();
    mocks.role = { isAdmin: false, isStaff: true, canWrite: true, loading: false, userId: "s1" };
    mocks.apiListLinkedAccounts.mockClear();
    renderBanner();
    expect(screen.queryByText(en.siwaPasswordBannerTitle)).toBeNull();
    expect(mocks.apiListLinkedAccounts).not.toHaveBeenCalled();
  });
});
