import { useI18n } from "@/lib/i18n";

/** Neutral, clearly identified placeholder for rooms/gallery without verified photos. */
export function PlaceholderImage({
  label,
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      className={`texture-dots flex items-center justify-center bg-secondary ${className}`}
      role="img"
      aria-label={label ?? t("common.placeholderPhoto")}
    >
      <div className="px-4 text-center">
        <svg
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          className="mx-auto text-muted-foreground"
          aria-hidden
        >
          <rect x="3" y="5" width="18" height="14" rx="1" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m4 18 5-5 3 3 4-4 4 4" />
        </svg>
        <p className="mt-2 max-w-56 text-xs text-muted-foreground">
          {label ?? t("common.placeholderPhoto")}
        </p>
      </div>
    </div>
  );
}
