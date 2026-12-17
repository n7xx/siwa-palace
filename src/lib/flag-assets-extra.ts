// Extra-language flag icons, loaded on demand only. Kept out of the
// always-on bundle: see flag-assets.ts.
const flags = import.meta.glob<string>("../assets/flags/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

const byCode = new Map(
  Object.entries(flags).map(([path, url]) => [path.split("/").pop()?.replace(".svg", ""), url]),
);

/** URL of the bundled flag for a two-letter flag code, if present. */
export function extraFlagUrl(code: string): string | undefined {
  return byCode.get(code);
}
