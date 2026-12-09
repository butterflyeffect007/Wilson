// Regression coverage for append-only archive revisions and account isolation.
import test from "node:test";
import assert from "node:assert/strict";
import { selectLatestArchiveEntries, type ConversationArchiveEntry } from "../../src/lib/conversationArchive.ts";

const entry = (overrides: Partial<ConversationArchiveEntry>): ConversationArchiveEntry => ({
  snapshotId: "snapshot",
  ownerId: "account-a",
  threadId: "thread-1",
  revision: 1,
  capturedAt: "2026-12-09T00:00:00.000Z",
  signature: "sig-1",
  kind: "thread",
  source: "account-sync",
  thread: {
    id: "thread-1", title: "Conversation", createdAt: "2026-12-01T00:00:00.000Z",
    messages: [{ id: "m1", role: "user", content: "Hello", timestamp: "2026-12-01T00:00:01.000Z" }],
  },
  ...overrides,
});

test("latest archive selection keeps the newest revision per thread", () => {
  const first = entry({ revision: 1, snapshotId: "v1", signature: "old" });
  const second = entry({ revision: 2, snapshotId: "v2", signature: "new" });
  const other = entry({ threadId: "thread-2", snapshotId: "other" });
  const selected = selectLatestArchiveEntries([first, second, other]);
  assert.equal(selected.length, 2);
  assert.equal(selected.find((x) => x.threadId === "thread-1")?.snapshotId, "v2");
});

test("a tombstone is the latest state without erasing earlier revisions", () => {
  const live = entry({ revision: 1, snapshotId: "live" });
  const deleted = entry({
    revision: 2, snapshotId: "deleted", kind: "tombstone", signature: "deleted",
    source: "remote-delete", thread: undefined,
    capturedAt: "2026-12-09T00:01:00.000Z",
  });
  const selected = selectLatestArchiveEntries([live, deleted]);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].kind, "tombstone");
  assert.equal(live.thread?.messages[0].content, "Hello");
});

test("archive owner and thread identity are preserved independently", () => {
  const a = entry({ ownerId: "account-a", snapshotId: "a" });
  const b = entry({ ownerId: "account-b", snapshotId: "b" });
  assert.notEqual(a.ownerId, b.ownerId);
  assert.equal(selectLatestArchiveEntries([a, b]).length, 2);
});
