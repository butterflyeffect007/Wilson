import test from "node:test";
import assert from "node:assert/strict";
import { buildSystemContext } from "../../src/core/wilson/WilsonCore.ts";

test("ordinary Architect chat context does not inject Terminal handoff instructions", () => {
  const context = buildSystemContext({ isArchitect: true, personName: "Jenny" });
  assert.doesNotMatch(context, /\[Self-changes\]/);
  assert.doesNotMatch(context, /\[Root shell\]/);
  assert.match(context, /\[Independent collaborator\]/);
});
