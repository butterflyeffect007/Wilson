import test from "node:test";
import assert from "node:assert/strict";
import { buildArchiveSemanticChunks } from "../../src/lib/archiveSemantic.ts";

function makeThread(id: string, messages: string[]) {
  return {
    id,
    title: "Memory architecture",
    createdAt: "2026-12-01T00:00:00.000Z",
    messages: messages.map((content, index) => ({
      id: `${id}-${index}`,
      role: index % 2 === 0 ? "user" as const : "assistant" as const,
      content,
      timestamp: `2026-12-01T00:00:0${index}.000Z`,
    })),
  };
}

test("semantic archive chunks overlap to preserve conversational context", () => {
  const chunks = buildArchiveSemanticChunks(
    [makeThread("thread-a", ["first", "second", "third", "fourth", "fifth"])],
    "account-a",
  );
  assert.equal(chunks.length, 3);
  assert.match(chunks[0].text, /User: first/);
  assert.match(chunks[0].text, /Wilson: second/);
  assert.match(chunks[0].text, /User: third/);
  assert.match(chunks[1].text, /User: third/);
  assert.match(chunks[1].text, /Wilson: fourth/);
  assert.match(chunks[1].text, /User: fifth/);
});

test("semantic archive IDs are stable and isolated by owner and thread", () => {
  const thread = makeThread("thread-a", ["same text"]);
  const a = buildArchiveSemanticChunks([thread], "account-a")[0];
  const b = buildArchiveSemanticChunks([thread], "account-b")[0];
  const other = buildArchiveSemanticChunks([makeThread("thread-b", ["same text"])], "account-a")[0];
  assert.equal(a.id, buildArchiveSemanticChunks([thread], "account-a")[0].id);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.id, other.id);
});

test("semantic archive chunks retain source and thread metadata", () => {
  const chunk = buildArchiveSemanticChunks([makeThread("thread-a", ["remember this"])], "device")[0];
  assert.equal(chunk.source, "conversation");
  assert.equal(chunk.threadId, "thread-a");
  assert.equal(chunk.threadTitle, "Memory architecture");
  assert.equal(chunk.speakerId, "default");
});
