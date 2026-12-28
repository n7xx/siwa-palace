import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // New pages start at the top instantly; the global smooth
    // scroll-behavior otherwise animates from the previous page
    // bottom and can be interrupted on touch devices.
    scrollRestorationBehavior: "instant",
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
    defaultPendingMs: 150,
    defaultPendingComponent: () => (
      <div className="mx-auto min-h-[60vh] max-w-7xl animate-pulse px-5 py-16" aria-busy="true">
        <div className="h-10 w-2/3 max-w-xl rounded bg-muted" />
        <div className="mt-6 h-64 rounded-2xl bg-muted" />
      </div>
    ),
  });

  return router;
};
