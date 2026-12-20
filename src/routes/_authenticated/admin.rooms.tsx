import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Room categories have one management view: Rooms & inventory.
 * Keep this legacy deep link working without presenting a second
 * cards/table editor for the same categories.
 */
export const Route = createFileRoute("/_authenticated/admin/rooms")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/inventory", hash: "room-categories" });
  },
});
