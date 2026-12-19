import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isTestMarkedName } from "../src/public-inventory.js";

describe("public inventory test filter", () => {
  it("marks clearly-test localized names", () => {
    assert.equal(isTestMarkedName({ en: "Test room" }), true);
    assert.equal(isTestMarkedName({ en: "Flexible (sample)" }), true);
    assert.equal(isTestMarkedName({ en: "x" }), true);
    assert.equal(isTestMarkedName({ ar: "غرفة تجريبية" }), true);
    assert.equal(isTestMarkedName({ en: "Double room", ar: "اختبار" }), true);
  });

  it("keeps real names public", () => {
    assert.equal(isTestMarkedName({ en: "Latest suite" }), false);
    assert.equal(isTestMarkedName({ en: "Double room" }), false);
    assert.equal(isTestMarkedName({ en: "Single" }), false);
    assert.equal(isTestMarkedName(null), false);
    assert.equal(isTestMarkedName({}), false);
    assert.equal(isTestMarkedName("Test room"), false);
  });
});
