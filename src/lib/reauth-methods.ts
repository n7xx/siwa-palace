/**
 * Whether a reauth dialog should offer the local-password field.
 *
 * Providers come from the signed-in admin's own linked accounts. A
 * An admin with Google linked confirms with Google, so the password field
 * stays hidden even when an old credential account also exists: showing
 * both made the delete form look like a login form, and password managers
 * autofilled the actor's own email and password into it. The field is
 * only for credential-only admins. Unknown providers (profile not loaded
 * yet) keep the field rather than risk locking anyone out.
 */
export function reauthPasswordFieldVisible(
  providers: readonly string[] | null | undefined,
): boolean {
  if (!providers) return true;
  return providers.includes("credential") && !providers.includes("google");
}
