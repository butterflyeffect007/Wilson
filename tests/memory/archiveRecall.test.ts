import test from "node:test";
import assert from "node:assert/strict";
import { searchArchivedThreads } from "../../src/lib/archiveRecall.ts";

function thread(id: string, title: string, content: string) {
  return {
    id,
    title,
    createdAt: "2026-01-01T00:00:00.000Z",
    messages: [
      { id: id + "-u", role: "user" as const, content, timestamp: "2026-12-01T00:00:00.000Z" },
      { id: id + "-a", role: "assistant" as const, content: "We preserved the full conversation context.", timestamp: "2026-12-01T00:00:01.000Z" },
    ],
  };
}

test("archive recall returns more than four relevant conversations", () => {
  const threads = Array.from({ length: 70 }, (_, i) =>
    thread("thread-" + i, "Memory architecture " + i, "We discussed cognitive memory retrieval design " + i),
  );
  const hits = searchArchivedThreads(threads, "cognitive memory retrieval", 100_000);
  assert.equal(hits.length, 70);
  assert.ok(hits.every((hit) => hit.text.includes("Wilson: We preserved")));
});

test("archive recall includes nearby dialogue for context", () => {
  const hits = searchArchivedThreads([
    thread("decision", "Archive decision", "We agreed to preserve the full archive before acknowledging sync."),
  ], "acknowledging sync", 5_000);
  assert.equal(hits.length, 1);
  assert.match(hits[0].text, /Conversation: Archive decision/);
  assert.match(hits[0].text, /User: We agreed to preserve/);
  assert.match(hits[0].text, /Wilson: We preserved the full conversation context/);
});

test("broad recall prompts use recent conversation context when no search terms remain", () => {
  const hits = searchArchivedThreads([
    thread("broad", "About me", "We discussed my preferences and goals."),
  ], "what do you remember about me", 5_000);
  assert.equal(hits.length, 1);
  assert.match(hits[0].text, /preferences and goals/);
});

test("archive recall respects a character budget without imposing a result-count limit", () => {
  const threads = Array.from({ length: 20 }, (_, i) =>
    thread("budget-" + i, "Memory " + i, "Cognitive memory " + i + " " + "context ".repeat(20)),
  );
  const hits = searchArchivedThreads(threads, "cognitive memory", 2_000);
  assert.ok(hits.length > 4);
  assert.ok(hits.reduce((sum, hit) => sum + hit.text.length, 0) <= 2_000);
});
