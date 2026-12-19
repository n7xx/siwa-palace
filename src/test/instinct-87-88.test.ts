import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("Instinct 87-88", () => {
  it("renders team profiles as a semantic table with localized column headers", () => {
    const users = read("src/routes/_authenticated/admin.users.tsx");
    const teamSection = users.slice(
      users.indexOf('dc("teamProfiles")'),
      users.indexOf("{editingProfile && ("),
    );

    expect(teamSection).toContain("<table");
    expect(teamSection).toContain('<caption className="sr-only">{dc("teamProfiles")}</caption>');
    for (const key of [
      "fullName",
      "saveFieldEmail",
      "username",
      "role",
      "phone",
      "country",
      "accountStatus",
    ]) {
      expect(teamSection).toContain(`dc("${key}")`);
    }
    expect(teamSection.match(/<th scope="col"/g)).toHaveLength(7);
    expect(teamSection).toContain('<th scope="row"');
    expect(teamSection).not.toContain("md:grid-cols-2");
  });

  it("keeps gallery category slugs out of the visible category list", () => {
    const gallery = read("src/routes/_authenticated/admin.gallery.tsx");
    const categoryList = gallery.slice(
      gallery.indexOf('<ol className="mt-4 divide-y divide-border border-y border-border">'),
      gallery.indexOf("</ol>"),
    );

    expect(categoryList).toContain('title={`${dc("galleryCategorySlug")}: ${category.slug}`}');
    expect(categoryList).not.toContain("{category.slug}\n                    </span>");
    expect(categoryList).not.toContain('className="font-mono"');
    expect(categoryList).toContain("{categoryName(category)}");
  });
});
