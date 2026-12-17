import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Legacy-removal guard (task 74): the independent API is the only runtime
// path. The legacy Supabase browser/server clients, loader, realtime
// subscription, server functions, and booking/pricing/email/captcha
// legacy modules are deleted and must stay deleted.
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

  it("never imports the deleted legacy integrations or supabase-js", () => {
    const offenders = files
      .filter((f) => /integrations\/supabase|@supabase\/supabase-js/.test(f.text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
    expect(files.map((f) => f.path).filter((path) => path.startsWith("integrations/"))).toEqual([]);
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
      "routes/manage.tsx",
      "routes/book.confirmation.$ref.tsx",
      "routes/book.checkout.tsx",
      "routes/_authenticated/admin.integrations.tsx",
      "components/admin/ManualBookingModal.tsx",
      "components/GuestBookingHistory.tsx",
      "components/ContactForm.tsx",
      "lib/guest-profile.functions.ts",
    ];
    for (const path of migrated) {
      const file = files.find((f) => f.path === path);
      expect(file, path).toBeDefined();
      expect(file?.text).not.toContain("loadLegacySupabase");
      expect(file?.text).not.toContain("supabase-config");
      expect(file?.text).not.toContain("contact_messages");
      expect(file?.text).not.toContain("staff_invitations");
      expect(file?.text).not.toContain("user_roles");
      expect(file?.text).not.toContain("staff.functions");
      expect(file?.text).not.toContain("reservations.functions");
      expect(file?.text).not.toContain("contact.functions");
      expect(file?.text).not.toContain("booking-repo");
    }
  });

  it("keeps legacy clients, server functions, and backend modules deleted", () => {
    const paths = files.map((f) => f.path);
    for (const deleted of [
      "integrations/supabase/client.ts",
      "integrations/supabase/client.server.ts",
      "integrations/supabase/auth-middleware.ts",
      "integrations/supabase/types.ts",
      "lib/backend/supabase-config.ts",
      "lib/backend/realtime-legacy.ts",
      "lib/backend/booking-repo.ts",
      "lib/backend/pricing.server.ts",
      "lib/backend/email.server.ts",
      "lib/backend/captcha.server.ts",
      "lib/booking/reservations.functions.ts",
      "lib/booking/staff.functions.ts",
      "lib/booking/availability.functions.ts",
      "lib/contact.functions.ts",
    ]) {
      expect(paths, deleted).not.toContain(deleted);
    }
    const references = files
      .filter((f) =>
        /loadLegacySupabase|realtime-legacy|supabase-config|integrations\/supabase|booking-repo|pricing\.server|email\.server|captcha\.server|reservations\.functions|staff\.functions|availability\.functions|contact\.functions/.test(
          f.text,
        ),
      )
      .map((f) => f.path);
    expect(references).toEqual([]);
  });

  it("keeps user-facing copy free of the retired provider name", () => {
    const offenders = files
      .filter((f) => f.path.startsWith("lib/tuple-copy/") && /supabase/i.test(f.text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("keeps dependency, env, compose, Dockerfile, scripts, and folder cleanup final", () => {
    const root = process.cwd();
    expect(existsSync(join(root, "supabase"))).toBe(false);
    expect(existsSync(join(root, "scripts/qa-permissions.ts"))).toBe(false);
    expect(existsSync(join(root, "scripts/seed-listing-content.ts"))).toBe(false);
    for (const name of [
      "package.json",
      "bun.lock",
      ".env.example",
      ".env.staging.example",
      "docker-compose.staging.yml",
      "Dockerfile",
      ".dockerignore",
    ]) {
      expect(readFileSync(join(root, name), "utf8"), name).not.toMatch(/supabase/i);
    }
  });
});
