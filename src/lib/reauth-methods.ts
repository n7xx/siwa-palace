/**
 * Whether a reauth dialog should offer the local-password field.
 *
 * Providers come from the signed-in admin's own linked accounts. A
 * Google-only admin has no local password to type, so the field is hidden
 * and Google confirmation is the only path. An admin who also has a
 * credential account keeps the password option. Unknown providers (profile
 * not loaded yet) keep the field rather than risk locking anyone out.
 */
export function reauthPasswordFieldVisible(
  providers: readonly string[] | null | undefined,
): boolean {
  if (!providers) return true;
  return providers.includes("credential");
}
