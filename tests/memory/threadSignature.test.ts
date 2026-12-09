import test from "node:test";
import assert from "node:assert/strict";
import { threadSignature } from "../../src/lib/threadSignature.ts";
import type { StoredThread } from "../../src/memory/LocalMemory.ts";

const thread = (): StoredThread => ({
  id: "thread-1", title: "A long conversation", createdAt: "2026-12-01T00:00:00.000Z",
  messages: [
    { id: "m1", role: "user", content: "Original first message", timestamp: "2026-12-01T00:00:01.000Z" },
    { id: "m2", role: "assistant", content: "Original reply", timestamp: "2026-12-01T00:00:02.000Z" },
    { id: "m3", role: "user", content: "Latest message", timestamp: "2026-12-01T00:00:03.000Z" },
  ],
});

test("thread signature is stable for identical complete records", () => {
  assert.equal(threadSignature(thread()), threadSignature(thread()));
});

test("thread signature changes when an older message is edited", () => {
  const before = thread();
  const after = thread();
  after.messages[0].content = "Corrected first message";
  assert.notEqual(threadSignature(before), threadSignature(after));
});

test("thread signature includes metadata and every message", () => {
  const before = thread();
  const after = thread();
  after.title = "Renamed conversation";
  assert.notEqual(threadSignature(before), threadSignature(after));
  const another = thread();
  another.messages[1].degraded = true;
  assert.notEqual(threadSignature(before), threadSignature(another));
});
