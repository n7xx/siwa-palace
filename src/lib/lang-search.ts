/** Keep ?lang= on internal navigation so localized pages stay localized. */
export function langSearch(lang: string) {
  return (prev: Record<string, unknown>) => {
    const { lang: _previous, ...rest } = prev;
    return lang === "en" ? rest : { ...rest, lang };
  };
}
