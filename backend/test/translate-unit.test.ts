import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TRANSLATE_LANGS,
  chunkText,
  googleLangCode,
  isTranslateLang,
  readTranslateAnswer,
  translateText,
} from "../src/translate.js";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const noPause = async () => undefined;

describe("dashboard automatic translation proxy", () => {
  it("covers all 43 website languages and maps Google codes", () => {
    assert.equal(TRANSLATE_LANGS.length, 43);
    assert.equal(googleLangCode("en-GB"), "en");
    assert.equal(googleLangCode("es-MX"), "es");
    assert.equal(googleLangCode("tl"), "fil");
    assert.equal(googleLangCode("zh-TW"), "zh-TW");
    assert.equal(isTranslateLang("xx"), false);
  });

  it("reads both endpoint answer shapes", () => {
    assert.equal(readTranslateAnswer(["Chambre"]), "Chambre");
    assert.equal(readTranslateAnswer([["Chambre", "en"]]), "Chambre");
    assert.equal(
      readTranslateAnswer([
        [
          ["Bonjour ", "Hello "],
          ["le monde", "world"],
        ],
        null,
        "en",
      ]),
      "Bonjour le monde",
    );
    assert.equal(readTranslateAnswer({}), "");
  });

  it("fills every other language from one source text", async () => {
    const asked = new Set<string>();
    const fake = async (url: string) => {
      const tl = new URL(url).searchParams.get("tl")!;
      asked.add(tl);
      return reply(200, [`text-${tl}`]);
    };
    const targets = TRANSLATE_LANGS.filter((code) => code !== "ar");
    const result = await translateText("سياسة الإلغاء", "ar", [...targets], fake, noPause);
    assert.equal(targets.length, 42);
    assert.equal(Object.keys(result.translations).length, 42);
    assert.deepEqual(result.failed, []);
    assert.ok(asked.has("fil"));
    assert.ok(asked.has("zh-CN"));
  });

  it("falls back to the second endpoint when the first refuses", async () => {
    const fake = async (url: string) =>
      url.includes("clients5.google.com")
        ? reply(403, null)
        : reply(200, [[["Chambre", "Room"]], null, "en"]);
    const result = await translateText("Room", "en", ["fr"], fake, noPause);
    assert.equal(result.translations.fr, "Chambre");
    assert.deepEqual(result.failed, []);
  });

  it("retries after a rate limit instead of failing the field", async () => {
    let calls = 0;
    const fake = async () => {
      calls++;
      return calls <= 2 ? reply(429, null) : reply(200, ["Chambre"]);
    };
    const result = await translateText("Room", "en", ["fr"], fake, noPause);
    assert.equal(result.translations.fr, "Chambre");
    assert.equal(result.rateLimited, false);
  });

  it("reports failed languages when both endpoints stay down", async () => {
    const fake = async () => reply(503, null);
    const result = await translateText("Room", "en", ["fr", "ja"], fake, noPause);
    assert.deepEqual(result.translations, {});
    assert.deepEqual(result.failed.sort(), ["fr", "ja"]);
  });

  it("chunks a long cancellation policy and joins the parts", async () => {
    const policy = Array.from({ length: 80 }, (_, i) => `Clause ${i} applies.`).join(" ");
    assert.ok(chunkText(policy).length > 1);
    const fake = async (url: string) => {
      const q = new URL(url).searchParams.get("q")!;
      assert.ok(q.length <= 1200);
      return reply(200, [q.toUpperCase()]);
    };
    const result = await translateText(policy, "en", ["fr"], fake, noPause);
    assert.ok(result.translations.fr?.includes("CLAUSE 0"));
    assert.ok(result.translations.fr?.includes("CLAUSE 79"));
  });
});
