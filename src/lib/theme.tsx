import { useContext, useEffect, useState, type ReactNode } from "react";
import { stableContext } from "@/lib/stable-context";

const KEY = "siwapalace.theme";
const ThemeContext = stableContext("Theme", { dark: false, toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Start from the server-rendered value (false) so the first client
  // render matches the SSR HTML; reading the anti-flash script's dark
  // class here caused React hydration error #418. The effect below
  // applies the saved/system theme right after mount, and the inline
  // script already set the class, so colors never flash.
  const [dark, setDark] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      /* Storage may be unavailable. */
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = (value: boolean) => {
      document.documentElement.classList.toggle("dark", value);
      setDark(value);
    };
    apply(saved === "dark" || (saved !== "light" && media.matches));
    const onSystem = () => {
      if (!saved) apply(media.matches);
    };
    const onManual = () => {
      saved = document.documentElement.classList.contains("dark") ? "dark" : "light";
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== KEY) return;
      saved = event.newValue;
      apply(saved === "dark" || (saved !== "light" && media.matches));
    };
    media.addEventListener("change", onSystem);
    window.addEventListener("storage", onStorage);
    window.addEventListener("siwa-theme-change", onManual);
    return () => {
      media.removeEventListener("change", onSystem);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("siwa-theme-change", onManual);
    };
  }, []);
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    setDark(next);
    try {
      localStorage.setItem(KEY, next ? "dark" : "light");
    } catch {
      /* Current session still works. */
    }
    window.dispatchEvent(new Event("siwa-theme-change"));
  };
  return <ThemeContext.Provider value={{ dark, toggle }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
