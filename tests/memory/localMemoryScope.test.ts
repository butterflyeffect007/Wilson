import test from "node:test";
import assert from "node:assert/strict";
import { threadStorageKey } from "../../src/memory/LocalMemory.ts";

test("device cache keeps its legacy key", () => {
  assert.equal(threadStorageKey("wilson_threads_v1"), "wilson_threads_v1");
});

test("account caches use independent owner-scoped keys", () => {
  const a = threadStorageKey("wilson_threads_v1", "account-a");
  const b = threadStorageKey("wilson_threads_v1", "account-b");
  assert.notEqual(a, b);
  assert.equal(a, "wilson_threads_v1:account-a");
});

test("owner identifiers are encoded before becoming storage keys", () => {
  assert.equal(threadStorageKey("wilson_active_thread_v1", "user/with space"), "wilson_active_thread_v1:user%2Fwith%20space");
});
