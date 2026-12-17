import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Lighthouse guard: Tailwind scans all of src by default, so utilities
// that only appear in tests or in shadcn primitives nobody imports were
// shipping to every public visitor. styles.css excludes those sources;
// this test keeps the exclusion honest. Adopting an excluded primitive
// must remove its @source not line in the same change, otherwise its
// classes silently never generate.
const SRC = join(process.cwd(), "src");
const styles = readFileSync(join(SRC, "styles.css"), "utf8");

const excludedPrimitives = [
  ...styles.matchAll(/@source not "\.\.\/src\/components\/ui\/([\w-]+)\.tsx";/g),
].map((match) => match[1]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return entry === "test" ? [] : sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({
  path: relative(SRC, path),
  text: readFileSync(path, "utf8"),
}));

describe("CSS source boundary", () => {
  it("excludes tests from Tailwind scanning", () => {
    expect(styles).toContain('@source not "../src/test";');
  });

  it("never excludes a primitive that reachable code imports", () => {
    const offenders = excludedPrimitives.flatMap((name) =>
      files
        .filter((file) => file.path !== `components/ui/${name}.tsx`)
        .filter(
          (file) =>
            !excludedPrimitives.some((excluded) => file.path === `components/ui/${excluded}.tsx`),
        )
        .filter((file) =>
          new RegExp(
            `from\\s+["'][^"']*components/ui/${name}["']|from\\s+["']\\./${name}["']`,
          ).test(file.text),
        )
        .map((file) => `${name} imported by ${file.path}`),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps the primitives the site actually uses in the scan", () => {
    for (const used of [
      "accordion",
      "button",
      "calendar",
      "carousel",
      "command",
      "dialog",
      "popover",
      "sonner",
    ]) {
      expect(excludedPrimitives).not.toContain(used);
    }
    expect(excludedPrimitives.length).toBeGreaterThan(30);
  });
});
