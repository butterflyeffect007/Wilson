import test from "node:test";
import assert from "node:assert/strict";
import { memoryTokens } from "../../src/lib/memoryTokens.ts";

test("memory tokenization preserves accented and non-Latin words", () => {
  const tokens = memoryTokens("Café déjà-vu — Москва العربية");
  assert.ok(tokens.includes("café"));
  assert.ok(tokens.includes("déjà"));
  assert.ok(tokens.includes("москва"));
  assert.ok(tokens.includes("العربية"));
});

test("word segmentation handles scripts that do not use spaces when supported", () => {
  const tokens = memoryTokens("昨日は東京で会いました");
  if ("Segmenter" in Intl) {
    assert.ok(tokens.length > 1);
    assert.ok(tokens.some((token) => token.includes("東京")));
  } else {
    assert.ok(tokens.some((token) => token.includes("東京")));
  }
});

test("normalization makes compatibility forms searchable", () => {
  assert.deepEqual(memoryTokens("Ｆｕｌｌ Ｗｉｄｔｈ"), ["full", "width"]);
});
