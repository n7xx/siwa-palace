import { useContext, useEffect, useState, type ReactNode } from "react";
import { stableContext } from "@/lib/stable-context";

const KEY = "siwapalace.theme";
const ThemeContext = stableContext("Theme", { dark: false, toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(
    () => typeof document !== "undefined" && document.documentElement.classList.contains("dark"),
  );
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
