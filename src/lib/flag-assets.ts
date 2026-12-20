// Self-hosted language flag icons (from the country-flag-icons
// package, MIT). Only the seven hand-written languages ship in the
// always-on bundle: the header shows just the current language flag,
// so every visitor used to download all 43 flag SVGs inlined in this
// chunk. Extra-language flags live in flag-assets-extra and load on
// demand (language dialog, or header when an extra language is active).
import eg from "../assets/flags/eg.svg?url";
import us from "../assets/flags/us.svg?url";
import fr from "../assets/flags/fr.svg?url";
import de from "../assets/flags/de.svg?url";
import it from "../assets/flags/it.svg?url";
import es from "../assets/flags/es.svg?url";
import ru from "../assets/flags/ru.svg?url";

const BASE_FLAGS: Record<string, string> = { eg, us, fr, de, it, es, ru };

/** URL of a hand-written language's bundled flag, if present. */
export function flagUrl(code: string): string | undefined {
  return BASE_FLAGS[code];
}

/** Load an extra language's flag URL on demand. */
export async function loadFlagUrl(code: string): Promise<string | undefined> {
  const base = flagUrl(code);
  if (base) return base;
  const { extraFlagUrl } = await import("./flag-assets-extra");
  return extraFlagUrl(code);
}
