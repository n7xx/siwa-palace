// Self-hosted language flag icons (from the country-flag-icons
// package, MIT). Previously hot-linked from flagcdn.com on every
// public page header/footer; now they ship with the site and the
// browser downloads only the flag it renders.
const flags = import.meta.glob<string>("../assets/flags/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

const byCode = new Map(
  Object.entries(flags).map(([path, url]) => [path.split("/").pop()?.replace(".svg", ""), url]),
);

/** URL of the bundled flag for a two-letter flag code, if present. */
export function flagUrl(code: string): string | undefined {
  return byCode.get(code);
}
