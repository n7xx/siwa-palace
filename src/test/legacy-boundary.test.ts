import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Legacy-removal guard (task 74): the independent API is the only runtime
// path on staging/production, so no screen may statically pull the legacy
// Supabase browser client into its chunk. Legacy mode must keep loading it
// on demand through loadLegacySupabase() in supabase-config.ts, and the
// unused supabase-client shim stays deleted. Type-only imports of the
// generated Database types are erased at build time and remain allowed
// until the legacy server functions themselves are removed.
const SRC = join(process.cwd(), "src");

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

describe("legacy Supabase boundary", () => {
  it("keeps the deleted supabase-client shim deleted", () => {
    expect(files.map((f) => f.path)).not.toContain("lib/backend/supabase-client.ts");
    const importers = files
      .filter((f) => /from\s+["'][^"']*supabase-client["']/.test(f.text))
      .map((f) => f.path);
    expect(importers).toEqual([]);
  });

  it("never statically imports the legacy browser client outside its loader", () => {
    const offenders = files
      .filter((f) => f.path !== "lib/backend/supabase-config.ts")
      .filter((f) => !f.path.startsWith("integrations/supabase/"))
      .filter((f) =>
        /^\s*import\s+(?!type\b)[^;]*from\s+["'][^"']*integrations\/supabase\/client["']/m.test(
          f.text,
        ),
      )
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("confines the supabase-js runtime package to the integrations folder", () => {
    const offenders = files
      .filter((f) => !f.path.startsWith("integrations/supabase/"))
      .filter((f) =>
        /^\s*import\s+(?!type\b)[^;]*from\s+["']@supabase\/supabase-js["']/m.test(f.text),
      )
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("keeps only referenced ui primitives from the retired scaffold", () => {
    // The Lovable/shadcn scaffold shipped 47 ui primitives, 38 of them
    // unreferenced; only the ones
    // a screen (or another kept primitive) imports may stay, so the dead
    // set and its orphaned Radix/vaul/input-otp dependencies cannot creep
    // back in unnoticed.
    const primitives = files
      .map((f) => f.path)
      .filter((p) => p.startsWith("components/ui/"))
      .map((p) => p.replace("components/ui/", "").replace(/\.tsx$/, ""));
    const unreferenced = primitives.filter((name) => {
      const pattern = new RegExp(`(?:components/ui/${name}|\\./${name})["']`);
      return !files.some((f) => f.path !== `components/ui/${name}.tsx` && pattern.test(f.text));
    });
    expect(unreferenced).toEqual([]);
  });

  it("keeps migrated contact-message surfaces off the legacy client", () => {
    // List/status/delete and the dashboard new-message count are served by
    // the independent Fastify API; these screens must not regrow a
    // Supabase branch or load the legacy client chunk.
    const migrated = [
      "routes/_authenticated/admin.messages.tsx",
      "routes/_authenticated/admin.index.tsx",
      "routes/_authenticated/admin.emails.tsx",
      "routes/_authenticated/admin.users.tsx",
      "routes/_authenticated/admin.reservations.tsx",
      "routes/reset-password.tsx",
      "components/AuthForm.tsx",
      "lib/auth-context.tsx",
      "lib/backend/roles.ts",
      "routes/_authenticated/route.tsx",
      "lib/store-context.tsx",
      "lib/booking/db.ts",
      "lib/backend/media.ts",
      "lib/backend/auth-middleware.ts",
      "lib/backend/realtime.ts",
    ];
    for (const path of migrated) {
      const file = files.find((f) => f.path === path);
      expect(file, path).toBeDefined();
      expect(file?.text).not.toContain("loadLegacySupabase");
      expect(file?.text).not.toContain("supabase-config");
      // realtime.ts names contact_messages only as an SSE resource on
      // the independent admin stream, not as a legacy table branch.
      if (path !== "lib/backend/realtime.ts") {
        expect(file?.text).not.toContain("contact_messages");
      }
      expect(file?.text).not.toContain("staff_invitations");
      expect(file?.text).not.toContain("user_roles");
      expect(file?.text).not.toContain("staff.functions");
      expect(file?.text).not.toContain("booking-repo");
    }
  });

  it("loads the legacy client only through the dynamic loader", () => {
    const loader = files.find((f) => f.path === "lib/backend/supabase-config.ts");
    expect(loader?.text).toContain('await import("@/integrations/supabase/client")');
    const dynamicImporters = files
      .filter((f) => f.path !== "lib/backend/supabase-config.ts")
      .filter((f) => /import\(\s*["'][^"']*integrations\/supabase\/client["']\s*\)/.test(f.text))
      .map((f) => f.path);
    expect(dynamicImporters).toEqual([]);
  });
});
