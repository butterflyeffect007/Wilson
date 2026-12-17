import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRootRunCompletion } from "../../src/terminal/rootShellResult.ts";

test("a workflow with no parsed exit marker is an error, never a successful command", () => {
  const r = normalizeRootRunCompletion({
    code: null,
    stdout: "",
    stderr: "[wilson] The VM run completed (success), but its output could not be retrieved.",
    diagnostic: "GitHub job-log API returned 403.",
  }, 1234);
  assert.equal(r.status, "error");
  assert.equal(r.code, null);
  assert.match(r.error || "", /403/);
  assert.equal(r.finishedAt, 1234);
});

test("a verified nonzero command exit remains a completed result for diagnosis", () => {
  const r = normalizeRootRunCompletion({ code: 2, stdout: "", stderr: "missing file", ms: 90 }, 5678);
  assert.equal(r.status, "done");
  assert.equal(r.code, 2);
  assert.equal(r.stderr, "missing file");
});

test("a verified zero exit is successful", () => {
  const r = normalizeRootRunCompletion({ code: 0, stdout: "ok\n", stderr: "", ms: 4 }, 99);
  assert.equal(r.status, "done");
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "ok\n");
});
