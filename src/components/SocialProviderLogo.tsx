import { Apple } from "lucide-react";

export function SocialProviderLogo({ provider }: { provider: "google" | "apple" }) {
  return (
    <span className="inline-grid size-5 shrink-0 place-items-center" aria-hidden>
      {provider === "google" ? (
        <span className="text-base font-semibold leading-none">G</span>
      ) : (
        <Apple className="size-5" />
      )}
    </span>
  );
}
