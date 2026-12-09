/**
 * Append-only conversation archive.
 *
 * The compact localStorage thread list remains a UI cache. This IndexedDB archive
 * keeps complete thread revisions independently, scoped to a signed-in account or
 * to this device when signed out. A later edit creates a new snapshot; it never
 * overwrites the earlier snapshot. Deletions are represented by tombstones.
 */
import type { StoredThread } from "../memory/LocalMemory";
import { threadSignature } from "./threadSignature.ts";

const DB_NAME = "wilson_conversation_archive";
const DB_VERSION = 1;
const STORE = "snapshots";

export type ArchiveSource = "device" | "account-sync" | "local-edit" | "local-delete" | "remote-delete";

export interface ConversationArchiveEntry {
  snapshotId: string;
  ownerId: string;
  threadId: string;
  revision: number;
  capturedAt: string;
  signature: string;
  kind: "thread" | "tombstone";
  source: ArchiveSource;
  thread?: StoredThread;
}

export interface ArchiveChange {
  id: string;
  thread: StoredThread | null;
  deleted?: boolean;
}

export interface ConversationArchive {
  ownerId: string;
  threads: StoredThread[];
  tombstones: ConversationArchiveEntry[];
  snapshotCount: number;
}

function openArchive(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "snapshotId" });
        store.createIndex("ownerId", "ownerId", { unique: false });
        store.createIndex("ownerThread", ["ownerId", "threadId"], { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open conversation archive"));
    request.onblocked = () => reject(new Error("Conversation archive upgrade is blocked by another tab"));
  });
}

function latestByThread(entries: ConversationArchiveEntry[]): Map<string, ConversationArchiveEntry> {
  const latest = new Map<string, ConversationArchiveEntry>();
  for (const entry of entries) {
    const key = entry.ownerId + "\u0000" + entry.threadId;
    const previous = latest.get(key);
    if (!previous || entry.revision > previous.revision ||
      (entry.revision === previous.revision && entry.capturedAt > previous.capturedAt)) {
      latest.set(key, entry);
    }
  }
  return latest;
}

function makeSnapshotId(ownerId: string, threadId: string, revision: number, signature: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return [ownerId, threadId, revision, signature, random].join(":");
}

/** Pure selector exported for deterministic tests and archive integrity checks. */
export function selectLatestArchiveEntries(entries: ConversationArchiveEntry[]): ConversationArchiveEntry[] {
  return [...latestByThread(entries).values()].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
}

/**
 * Append changed thread snapshots in one IndexedDB transaction.
 * Existing revisions remain untouched. Identical content is not duplicated.
 */
export async function archiveConversationThreads(
  ownerId: string,
  threads: StoredThread[],
  source: ArchiveSource = "local-edit",
): Promise<number> {
  if (!ownerId) throw new Error("An archive owner is required");
  const db = await openArchive();
  try {
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const all = store.index("ownerId").getAll(IDBKeyRange.only(ownerId));
      let added = 0;
      all.onsuccess = () => {
        const existing = all.result as ConversationArchiveEntry[];
        const latest = latestByThread(existing);
        const now = new Date().toISOString();
        for (const thread of threads) {
          const signature = threadSignature(thread);
          const key = ownerId + "\u0000" + thread.id;
          const previous = latest.get(key);
          if (previous?.kind === "thread" && previous.signature === signature) continue;
          const revision = (previous?.revision || 0) + 1;
          const entry: ConversationArchiveEntry = {
            snapshotId: makeSnapshotId(ownerId, thread.id, revision, signature),
            ownerId, threadId: thread.id, revision, capturedAt: now,
            signature, kind: "thread", source, thread: structuredClone(thread),
          };
          store.put(entry);
          latest.set(key, entry);
          added++;
        }
      };
      all.onerror = () => reject(all.error || new Error("Could not inspect conversation archive"));
      tx.oncomplete = () => resolve(added);
      tx.onerror = () => reject(tx.error || new Error("Could not write conversation archive"));
      tx.onabort = () => reject(tx.error || new Error("Conversation archive write was aborted"));
    });
  } finally {
    db.close();
  }
}

/** Record explicit user deletions without erasing any earlier conversation revisions. */
export async function archiveConversationTombstones(
  ownerId: string,
  threadIds: string[],
  source: ArchiveSource = "local-delete",
): Promise<number> {
  if (!ownerId) throw new Error("An archive owner is required");
  if (!threadIds.length) return 0;
  const db = await openArchive();
  try {
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const all = store.index("ownerId").getAll(IDBKeyRange.only(ownerId));
      let added = 0;
      all.onsuccess = () => {
        const latest = latestByThread(all.result as ConversationArchiveEntry[]);
        const now = new Date().toISOString();
        for (const threadId of new Set(threadIds)) {
          const key = ownerId + "\u0000" + threadId;
          const previous = latest.get(key);
          if (previous?.kind === "tombstone") continue;
          const revision = (previous?.revision || 0) + 1;
          const signature = "deleted";
          const entry: ConversationArchiveEntry = {
            snapshotId: makeSnapshotId(ownerId, threadId, revision, signature),
            ownerId, threadId, revision, capturedAt: now,
            signature, kind: "tombstone", source,
          };
          store.put(entry);
          latest.set(key, entry);
          added++;
        }
      };
      all.onerror = () => reject(all.error || new Error("Could not inspect conversation archive"));
      tx.oncomplete = () => resolve(added);
      tx.onerror = () => reject(tx.error || new Error("Could not record conversation tombstones"));
      tx.onabort = () => reject(tx.error || new Error("Conversation tombstone write was aborted"));
    });
  } finally {
    db.close();
  }
}

/** Persist fetched server changes before the caller acknowledges its sync cursor. */
export async function archiveRemoteConversationChanges(
  ownerId: string,
  changes: ArchiveChange[],
): Promise<number> {
  if (!ownerId) throw new Error("An archive owner is required");
  const db = await openArchive();
  try {
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const all = store.index("ownerId").getAll(IDBKeyRange.only(ownerId));
      let added = 0;
      all.onsuccess = () => {
        const latest = latestByThread(all.result as ConversationArchiveEntry[]);
        const now = new Date().toISOString();
        for (const change of changes) {
          const key = ownerId + "\u0000" + change.id;
          const previous = latest.get(key);
          if (change.deleted) {
            if (previous?.kind === "tombstone") continue;
            const signature = "deleted";
            const revision = (previous?.revision || 0) + 1;
            store.put({
              snapshotId: makeSnapshotId(ownerId, change.id, revision, signature),
              ownerId, threadId: change.id, revision, capturedAt: now,
              signature, kind: "tombstone", source: "remote-delete",
            } satisfies ConversationArchiveEntry);
            latest.set(key, {
              snapshotId: "", ownerId, threadId: change.id, revision, capturedAt: now,
              signature, kind: "tombstone", source: "remote-delete",
            });
            added++;
            continue;
          }
          if (!change.thread) continue;
          const signature = threadSignature(change.thread);
          if (previous?.kind === "thread" && previous.signature === signature) continue;
          const revision = (previous?.revision || 0) + 1;
          const entry: ConversationArchiveEntry = {
            snapshotId: makeSnapshotId(ownerId, change.id, revision, signature),
            ownerId, threadId: change.id, revision, capturedAt: now,
            signature, kind: "thread", source: "account-sync", thread: structuredClone(change.thread),
          };
          store.put(entry);
          latest.set(key, entry);
          added++;
        }
      };
      all.onerror = () => reject(all.error || new Error("Could not inspect conversation archive"));
      tx.oncomplete = () => resolve(added);
      tx.onerror = () => reject(tx.error || new Error("Could not archive remote conversations"));
      tx.onabort = () => reject(tx.error || new Error("Remote conversation archive write was aborted"));
    });
  } finally {
    db.close();
  }
}

/** Read the latest live snapshot per thread while retaining all historical revisions in IndexedDB. */
export async function loadConversationArchive(ownerId: string): Promise<ConversationArchive> {
  if (!ownerId) throw new Error("An archive owner is required");
  const db = await openArchive();
  try {
    const entries = await new Promise<ConversationArchiveEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).index("ownerId").getAll(IDBKeyRange.only(ownerId));
      request.onsuccess = () => resolve(request.result as ConversationArchiveEntry[]);
      request.onerror = () => reject(request.error || new Error("Could not read conversation archive"));
    });
    const latest = selectLatestArchiveEntries(entries);
    return {
      ownerId,
      threads: latest.filter((entry) => entry.kind === "thread" && entry.thread).map((entry) => entry.thread!),
      tombstones: latest.filter((entry) => entry.kind === "tombstone"),
      snapshotCount: entries.length,
    };
  } finally {
    db.close();
  }
}

/** Return every preserved revision for an owner/thread pair, oldest first. */
export async function loadConversationRevisions(ownerId: string, threadId: string): Promise<ConversationArchiveEntry[]> {
  if (!ownerId || !threadId) throw new Error("Archive owner and thread ID are required");
  const db = await openArchive();
  try {
    const entries = await new Promise<ConversationArchiveEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).index("ownerThread").getAll(IDBKeyRange.only([ownerId, threadId]));
      request.onsuccess = () => resolve(request.result as ConversationArchiveEntry[]);
      request.onerror = () => reject(request.error || new Error("Could not read conversation revisions"));
    });
    return entries.sort((a, b) => a.revision - b.revision || a.capturedAt.localeCompare(b.capturedAt));
  } finally {
    db.close();
  }
}
