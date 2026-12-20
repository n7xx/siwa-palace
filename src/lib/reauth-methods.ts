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
