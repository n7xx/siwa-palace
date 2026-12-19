import { z } from "zod";

/** Staff invitations: a normalized email and one of the workspace roles. */
export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["admin", "staff", "viewer"]),
});
