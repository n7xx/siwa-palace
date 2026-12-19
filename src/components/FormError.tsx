/**
 * The one inline form-error rendering: callers pass an already
 * translated message and the id their input references through
 * aria-describedby, so every form announces refusals the same way
 * (role="alert") instead of some errors being silent plain text.
 */
export function FormError({
  id,
  message,
  className = "mt-1.5 text-xs leading-5",
}: {
  id: string;
  message?: string | undefined;
  className?: string;
}) {
  if (!message) return null;
  return (
    <p id={id} role="alert" dir="auto" className={`${className} text-destructive`}>
      {message}
    </p>
  );
}
