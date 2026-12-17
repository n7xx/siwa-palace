export function skipToMainLabel(lang: string): string {
  return (
    (
      {
        en: "Skip to main content",
        ar: "تخطَّ إلى المحتوى الرئيسي",
        fr: "Aller au contenu principal",
        de: "Zum Hauptinhalt springen",
        it: "Vai al contenuto principale",
        es: "Saltar al contenido principal",
        ru: "Перейти к основному содержанию",
      } as Record<string, string>
    )[lang] ?? "Skip to main content"
  );
}
