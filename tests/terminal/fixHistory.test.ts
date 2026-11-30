import test from "node:test";
import assert from "node:assert/strict";
import {
  sortFixesNewestFirst, mergeFixList, loadFixHistory, saveFixHistory, fixStatusLabel,
} from "../../src/terminal/fixHistory.ts";
import type { SelfFixProposal } from "../../src/terminal/selfFix.ts";

function stubStorage() {
  const mem = new Map<string, string>();
  const storage = {
    getItem(key: string) { return mem.has(key) ? mem.get(key)! : null; },
    setItem(key: string, value: string) { mem.set(key, String(value)); },
    removeItem(key: string) { mem.delete(key); },
  };
  (globalThis as { localStorage?: typeof storage }).localStorage = storage;
  return mem;
}

function fix(partial: Partial<SelfFixProposal> & { title: string }): SelfFixProposal {
  return { files: [], diff: [], summary: partial.summary || partial.title, ...partial };
}

test("status labels are plain and readable", () => {
  assert.equal(fixStatusLabel("review"), "Waiting for you");
  assert.equal(fixStatusLabel("live"), "Live");
  assert.equal(fixStatusLabel("declined"), "Declined");
  assert.equal(fixStatusLabel("undone"), "Undone");
  assert.equal(fixStatusLabel("draft"), "Not sent");
  assert.equal(fixStatusLabel(undefined), "Not sent");
});

test("recent fixes are sorted newest first", () => {
  const items = [
    fix({ id: "old", title: "Older live fix", status: "live", createdAt: "2026-11-15T18:00:00Z" }),
    fix({ id: "new", title: "Newest waiting fix", status: "review", createdAt: "2026-11-27T06:31:00Z" }),
    fix({ id: "mid", title: "Middle one", status: "declined", createdAt: "2026-11-20T09:00:00Z" }),
  ];
  assert.deepEqual(sortFixesNewestFirst(items).map((p) => p.id), ["new", "mid", "old"]);
});

test("the open card stays in the list even if it was only saved on this phone", () => {
  const server = [
    fix({ id: "wait-old", title: "Gold sparkle", status: "review", createdAt: "2026-11-27T06:31:00Z" }),
  ];
  const draft = fix({ id: "draft-1", title: "Unsent draft", status: "draft", createdAt: "2026-11-30T08:00:00Z" });
  const merged = mergeFixList(server, draft);
  assert.deepEqual(merged.map((p) => p.id), ["draft-1", "wait-old"]);
  const again = mergeFixList(merged, { ...draft, summary: "updated" });
  assert.equal(again.length, 2);
  assert.equal(again[0].summary, "updated");
});

test("the recent-fix list is saved on the phone and comes back after a reload", () => {
  stubStorage();
  const items = [
    fix({ id: "wait-old", title: "Gold sparkle", status: "review", createdAt: "2026-11-27T06:31:00Z" }),
    fix({ id: "old-1", title: "Bigger Back button", status: "live", createdAt: "2026-11-15T18:00:00Z", liveAt: "2026-11-15T18:05:00Z" }),
  ];
  saveFixHistory(items);
  const loaded = loadFixHistory();
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].id, "wait-old");
  assert.equal(loaded[0].status, "review");
  assert.equal(loaded[1].id, "old-1");
});
