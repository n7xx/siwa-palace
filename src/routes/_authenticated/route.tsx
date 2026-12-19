import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiMe } from "@/lib/api/contracts";
import { useInterfaceCopy } from "@/lib/interface-copy";

// Direct entry to /account (typed, bookmarked or refreshed) must never
// show a blank or raw shell while the client-only session check runs:
// this styled pending screen is what the server sends first, then the
// gate below either renders the account or redirects to /auth.
function AuthenticatedPending() {
  const ui = useInterfaceCopy();
  return (
    <main
      className="flex min-h-screen items-center justify-center bg-[#2b140d] px-4 py-12 text-[#fff7e8]"
      aria-busy="true"
    >
      <section className="w-full max-w-md rounded-[2rem] border border-[#d99a5b]/40 bg-[#3a1c11]/90 px-6 py-10 text-center shadow-2xl">
        <div
          aria-hidden
          className="mx-auto mb-5 flex h-20 w-20 animate-pulse items-center justify-center rounded-full border border-[#d99a5b]/60 bg-[#531e0e] text-5xl text-[#f2b879]"
        >
          ⵣ
        </div>
        <p className="text-sm font-semibold tracking-[.35em] text-[#f2b879]">SIWA PALACE</p>
        <p role="status" className="mt-4 text-base leading-7 text-[#f7e3c8]">
          {ui("Opening your account")}
        </p>
      </section>
    </main>
  );
}

// Guest authentication gate. The independent API verifies the backend
// session cookie against /api/me; with the cutover flag off there is no
// session system, so protected routes return to sign-in. SSR stays off
// for this subtree: account/admin loaders are client queries, and root
// SSR identity already seeds the header.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  pendingComponent: AuthenticatedPending,
  pendingMs: 0,
  pendingMinMs: 0,
  beforeLoad: async ({ location }) => {
    if (!independentApiEnabled()) throw redirect({ to: "/auth", search: { next: location.href } });
    const me = await fetchApiMe().catch(() => null);
    if (!me) throw redirect({ to: "/auth", search: { next: location.href } });
    return { guestUser: me.user };
  },
  component: () => <Outlet />,
});
