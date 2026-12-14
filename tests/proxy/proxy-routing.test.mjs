import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\\.(ts|tsx|js|jsx)$/.test(entry.name) ? [path] : [];
  });
}

test("Wilson source does not fall back to the legacy, mismatched Worker hostname", () => {
  const files = sourceFiles("src");
  const legacyHost = "wilson-proxy.butterfly-effect.workers.dev";
  const matches = files.filter((path) => readFileSync(path, "utf8").includes(legacyHost));
  assert.deepEqual(matches, [], `Legacy proxy hostname remains in: ${matches.join(", ")}`);
});

test("preview workflow keeps its isolated preview Worker", () => {
  const workflow = readFileSync(".github/workflows/preview-pr.yml", "utf8");
  assert.match(workflow, /VITE_WILSON_PROXY_URL:\\s*https:\\/\\/wilson-proxy-preview\\.butterflyeffect007\\.workers\\.dev/);
});
