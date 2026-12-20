import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const messages = readFileSync("src/routes/_authenticated/admin.messages.tsx", "utf8");
const users = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");
const css = readFileSync("src/admin.css", "utf8");

describe("compact premium messages and aligned users page", () => {
  it("keeps the message detail compact instead of a tall reading page", () => {
    expect(messages).toContain("messages-compact-page");
    expect(messages).toContain("lg:grid-cols-[340px_minmax(0,1fr)]");
    expect(messages).toContain("messages-detail");
    expect(messages).toContain("min-h-24 whitespace-pre-wrap");
    expect(messages).not.toContain("lg:min-h-[640px]");
    expect(messages).not.toContain("sm:text-4xl");
    expect(messages).not.toContain("py-7 text-[17px]");
  });

  it("aligns every users section with the premium design language", () => {
    expect(users).toContain('data-deep-premium="users"');
    expect(users).toContain("users-premium-page");
    expect(users).toContain("users-section-head");
    expect(users).toContain("users-segmented");
    expect(users).toContain("users-action-panel");
    expect(users).toContain("users-invite-row");
    expect(users).toContain("users-status-pill");
    expect(users).toContain("users-inset-panel");
    expect(users).not.toContain("rounded-md border border-border bg-background");
    expect(users).not.toContain("shadow-[0_18px_45px");
  });

  it("uses flat scoped surfaces without obvious shadows", () => {
    expect(css).toContain(".users-premium-page .premium-hero");
    expect(css).toContain(".users-section-icon");
    expect(css).toContain(".users-field > input");
    expect(css).toContain("box-shadow: none");
  });
});
