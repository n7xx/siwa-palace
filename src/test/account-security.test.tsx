import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSecurity } from "@/components/AccountSecurity";
import { I18nProvider } from "@/lib/i18n";

const mocks = vi.hoisted(() => ({
  fetchApiMe: vi.fn(),
  apiListLinkedAccounts: vi.fn(),
  apiReauth: vi.fn(),
  apiLinkSocialUrl: vi.fn(),
  apiUnlinkAccount: vi.fn(),
  apiRevokeAllSessions: vi.fn(),
  apiBootstrapClaim: vi.fn(),
  refreshIdentity: vi.fn(async () => null),
}));

vi.mock("@/lib/api/contracts", () => ({
  fetchApiMe: mocks.fetchApiMe,
  apiListLinkedAccounts: mocks.apiListLinkedAccounts,
  apiReauth: mocks.apiReauth,
  apiLinkSocialUrl: mocks.apiLinkSocialUrl,
  apiUnlinkAccount: mocks.apiUnlinkAccount,
  apiRevokeAllSessions: mocks.apiRevokeAllSessions,
  apiBootstrapClaim: mocks.apiBootstrapClaim,
}));

vi.mock("@/lib/auth-context", () => ({
  useGuestAuth: () => ({ refreshIdentity: mocks.refreshIdentity }),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

const assign = vi.fn();
const originalLocation = window.location;

function setLocation(search = "") {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      origin: "https://hotel.example",
      pathname: "/account",
      search,
      hash: "#security",
      assign,
    },
  });
}

function me(emailVerified = true, roles: string[] = []) {
  return {
    user: { id: "u1", email: "guest@example.com", emailVerified },
    roles,
    providers: ["credential", "google"],
    profile: null,
  };
}

function renderSecurity() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AccountSecurity />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // Apple linking exists only when explicitly enabled (owner skip).
  vi.stubEnv("VITE_BACKEND_API_ENABLED", "true");
  vi.stubEnv("VITE_APPLE_SIGNIN_ENABLED", "true");
  localStorage.clear();
  setLocation();
  mocks.fetchApiMe.mockResolvedValue(me());
  mocks.apiListLinkedAccounts.mockResolvedValue([
    { id: "row-cred", providerId: "credential", accountId: "u1" },
    { id: "row-google", providerId: "google", accountId: "g-123" },
  ]);
  mocks.apiReauth.mockResolvedValue("grant-1");
  mocks.apiLinkSocialUrl.mockResolvedValue("https://appleid.apple.com/auth/authorize?x=1");
  mocks.apiUnlinkAccount.mockResolvedValue(undefined);
  mocks.apiRevokeAllSessions.mockResolvedValue(undefined);
  mocks.apiBootstrapClaim.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
});

describe("AccountSecurity", () => {
  it("shows linked methods and unlinks by account row id after confirmation", async () => {
    renderSecurity();
    expect(await screen.findByText("Google")).toBeTruthy();
    expect(screen.getByText("Email and password")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Unlink/ }));
    expect(screen.getByText(/no longer be able to sign in with this provider/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes, unlink" }));
    await waitFor(() => expect(mocks.apiUnlinkAccount).toHaveBeenCalledWith("row-google"));
  });

  it("links Apple only after password reauth mints a provider-bound grant", async () => {
    renderSecurity();
    fireEvent.click(await screen.findByRole("button", { name: /Link/ }));
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() =>
      expect(mocks.apiReauth).toHaveBeenCalledWith("password-password", "link", "apple"),
    );
    expect(mocks.apiLinkSocialUrl).toHaveBeenCalledWith(
      "apple",
      "https://hotel.example/account#security",
      "https://hotel.example/account?linkError=1#security",
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://appleid.apple.com/auth/authorize?x=1"),
    );
  });

  it("hides the Apple linking row while Apple is skipped", async () => {
    vi.stubEnv("VITE_APPLE_SIGNIN_ENABLED", "");
    renderSecurity();
    expect(await screen.findByText("Google")).toBeTruthy();
    expect(screen.queryByText("Apple")).toBeNull();
    expect(screen.queryByRole("button", { name: /Link/ })).toBeNull();
  });

  it("revokes all sessions with a sensitive reauth grant", async () => {
    renderSecurity();
    await screen.findByText("Google");
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Revoke all sessions" }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Revoke all sessions" }));
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Revoke all sessions" }));
    await waitFor(() =>
      expect(mocks.apiReauth).toHaveBeenCalledWith("password-password", "sensitive"),
    );
    expect(mocks.apiRevokeAllSessions).toHaveBeenCalledWith("grant-1");
    expect(await screen.findByText(/All sessions have been revoked/)).toBeTruthy();
  });

  it("claims the bootstrap admin role with a one-time token and idempotency key", async () => {
    renderSecurity();
    await screen.findByText("Google");
    fireEvent.change(screen.getByLabelText("Bootstrap token"), {
      target: { value: "one-time-token" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Claim admin role" }));
    await waitFor(() => expect(mocks.apiBootstrapClaim).toHaveBeenCalledTimes(1));
    const [token, key] = mocks.apiBootstrapClaim.mock.calls[0] as [string, string];
    expect(token).toBe("one-time-token");
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(/Admin role claimed/)).toBeTruthy();
  });

  it("never offers to unlink the only sign-in method or link without a password", async () => {
    mocks.apiListLinkedAccounts.mockResolvedValue([
      { id: "row-google", providerId: "google", accountId: "g-123" },
    ]);
    renderSecurity();
    await screen.findByText("Google");
    const unlink = screen.getByRole("button", { name: /Unlink/ }) as HTMLButtonElement;
    expect(unlink.disabled).toBe(true);
    expect(screen.getAllByText(/only sign-in method/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Link/ })).toBeNull();
    expect(screen.getAllByText(/no password yet/).length).toBeGreaterThan(0);
  });

  it("requires a verified email before linking, revoking or claiming", async () => {
    mocks.fetchApiMe.mockResolvedValue(me(false));
    renderSecurity();
    expect(await screen.findByText(/Verify your email address first/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Link/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Revoke all sessions" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("reports a failed provider link return instead of claiming success", async () => {
    setLocation("?linkError=1");
    renderSecurity();
    expect(await screen.findByText(/Linking did not complete/)).toBeTruthy();
  });
});
