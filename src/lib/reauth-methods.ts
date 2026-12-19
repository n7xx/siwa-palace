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

/**
 * Identifiers an admin may type to confirm deleting one account: the
 * username when the account has one, and its email when it has a real
 * mailbox. Username-only team accounts carry a reserved .invalid
 * address that is not a mailbox, so it is never offered or accepted.
 */
export function deleteConfirmationIdentifiers(
  username: string | null | undefined,
  email: string | null | undefined,
): string[] {
  const identifiers: string[] = [];
  const cleanUsername = username?.trim();
  if (cleanUsername) identifiers.push(cleanUsername);
  const cleanEmail = email?.trim();
  if (cleanEmail && !cleanEmail.toLowerCase().endsWith(".invalid")) {
    identifiers.push(cleanEmail);
  }
  return identifiers;
}

/** Case-insensitive exact match against any accepted identifier. */
export function matchesDeleteConfirmation(input: string, identifiers: readonly string[]): boolean {
  const typed = input.trim().toLowerCase();
  if (!typed) return false;
  return identifiers.some((identifier) => identifier.trim().toLowerCase() === typed);
}
