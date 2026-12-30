import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Public JS is inherently visible in the browser; it must never carry
// secrets or private data. Sourcemaps stay off, and only public
// VITE_ values (site keys, verification meta, flags) may reach the
// client bundle.
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

const PUBLIC_VITE_VARS = new Set([
  "VITE_API_BASE_PATH",
  "VITE_APPLE_SIGNIN_ENABLED",
  "VITE_APP_ENV",
  "VITE_BACKEND_API_ENABLED",
  "VITE_BING_SITE_VERIFICATION",
  "VITE_GOOGLE_SITE_VERIFICATION",
  "VITE_SITE_URL",
  "VITE_TTL_SECONDS",
  "VITE_TURNSTILE_SITE_KEY",
  "VITE_YANDEX_SITE_VERIFICATION",
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "test" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe("public bundle security", () => {
  it("builds without sourcemaps and minified", () => {
    const config = read("vite.config.ts");
    expect(config).toContain("sourcemap: false");
    expect(config).toContain("minify: true");
  });

  it("only allowlisted public VITE_ vars reach client code", () => {
    const used = new Set<string>();
    for (const file of sourceFiles("src")) {
      for (const match of read(file).matchAll(/VITE_[A-Z_]+/g)) used.add(match[0]);
    }
    for (const name of used) expect(PUBLIC_VITE_VARS.has(name), name).toBe(true);
    for (const name of used) {
      if (name === "VITE_TURNSTILE_SITE_KEY") continue; // public site key by design
      expect(name).not.toMatch(/SECRET|TOKEN|PASSWORD|PRIVATE|_KEY/);
    }
  });
});
