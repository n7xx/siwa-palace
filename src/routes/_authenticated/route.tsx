import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiMe } from "@/lib/api/contracts";

// Guest authentication gate. The independent API verifies the backend
// session cookie against /api/me; with the cutover flag off there is no
// session system, so protected routes return to sign-in. SSR stays off
// for this subtree: account/admin loaders are client queries, and root
// SSR identity already seeds the header.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    if (!independentApiEnabled()) throw redirect({ to: "/auth", search: { next: location.href } });
    const me = await fetchApiMe().catch(() => null);
    if (!me) throw redirect({ to: "/auth", search: { next: location.href } });
    return { guestUser: me.user };
  },
  component: () => <Outlet />,
});
