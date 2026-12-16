import { createContext, type Context } from "react";

/**
 * App-wide React contexts must keep one identity even when their module is
 * re-evaluated during development hot reloads; otherwise providers mounted
 * with the old object and consumers reading the new one disagree and the app
 * crashes with "provider is missing". In production modules load once, so this
 * is a plain createContext.
 */
const registry = ((
  globalThis as { __siwaContexts?: Map<string, Context<unknown>> }
).__siwaContexts ??= new Map());

export function stableContext<T>(key: string, defaultValue: T): Context<T> {
  const existing = registry.get(key);
  if (existing) return existing as Context<T>;
  const created = createContext<T>(defaultValue);
  created.displayName = key;
  registry.set(key, created as Context<unknown>);
  return created;
}
