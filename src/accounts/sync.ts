/**
 * Chat sync for signed-in accounts. Local storage stays the source of truth for the UI;
 * the server keeps a copy so chats come back on any device. Signed-out chats never leave the device.
 */
import type { StoredThread, StoredMessage } from "../memory/LocalMemory";
import { pickMergedTitle } from "../lib/autoTitle";
import { api } from "./api";
import { getToken, getUser } from "./store";
import { threadSignature } from "../lib/threadSignature";

type Meta = { uid: string; since: number; cursorId?: string; cursorVersion?: number; backfillComplete?: boolean; sent: Record<string, string>; dels: string[] };
const KEY = "wilson_sync_meta";
export type RemoteChat = { id: string; updated_at: number; srv_at: number; deleted: boolean; thread: StoredThread | null };

function loadMeta(uid: string): Meta {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) || "null") as Meta | null;
    if (m && m.uid === uid) {
      // One-time full backfill: the old timestamp-only cursor could skip records sharing a timestamp.
      if (m.cursorVersion !== 1) return { ...m, since: 0, cursorId: "", cursorVersion: 1, backfillComplete: false };
      if (m.backfillComplete === undefined) m.backfillComplete = false;
      return m;
    }
  } catch { /* ignore */ }
  return { uid, since: 0, cursorId: "", cursorVersion: 1, backfillComplete: false, sent: {}, dels: [] };
}
function saveMeta(m: Meta) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* full */ } }

/** True only after the complete remote conversation archive has been paged and merged. */
export function isRemoteArchiveBackfillComplete(ownerId: string): boolean {
  return ownerId === "device" || loadMeta(ownerId).backfillComplete === true;
}

const last = (t: StoredThread) => t.messages[t.messages.length - 1];
/** Full-thread fingerprint; older-message edits are detected too. */
export const sig = threadSignature;
export const updatedAt = (t: StoredThread) => Date.parse(last(t)?.timestamp || t.createdAt) || 0;
const worthSyncing = (t: StoredThread) => t.messages.some((m) => m.role === "user");

function mergeThread(a: StoredThread, b: StoredThread): StoredThread {
  const byId = new Map<string, StoredMessage>();
  for (const m of a.messages) byId.set(m.id, m);
  for (const m of b.messages) if (!byId.has(m.id) || (byId.get(m.id)!.content.length < m.content.length)) byId.set(m.id, m);
  const messages = [...byId.values()].sort((x, y) => (Date.parse(x.timestamp) || 0) - (Date.parse(y.timestamp) || 0));
  const newer = updatedAt(b) > updatedAt(a) ? b : a;
  return { ...newer, messages, ...pickMergedTitle(a, b, newer) };
}

/** Pure: fold remote changes into the current local list (used inside setThreads). */
export function applyRemote(prev: StoredThread[], changes: RemoteChat[]): StoredThread[] {
  if (!changes.length) return prev;
  const map = new Map(prev.map((t) => [t.id, t]));
  for (const c of changes) {
    const local = map.get(c.id);
    if (c.deleted) { if (local && updatedAt(local) <= c.srv_at) map.delete(c.id); continue; }
    if (!c.thread || !Array.isArray(c.thread.messages)) continue;
    map.set(c.id, local ? mergeThread(local, c.thread) : c.thread);
  }
  return [...map.values()].sort((x, y) => updatedAt(y) - updatedAt(x));
}

let busy = false;
let pendingMeta: Meta | null = null;
let pendingChanges: RemoteChat[] | null = null;
/** Fetch everything that changed on the server since the last acknowledged merge. */
export async function pullRemote(): Promise<RemoteChat[] | null> {
  const u = getUser(); if (!u || !getToken() || busy) return null;
  if (pendingMeta) {
    if (pendingMeta.uid === u.id && pendingChanges) return pendingChanges;
    pendingMeta = null;
    pendingChanges = null;
  }
  busy = true;
  try {
    const meta = loadMeta(u.id); const out: RemoteChat[] = [];
    while (true) {
      const previousCursor = String(meta.since || 0) + ":" + (meta.cursorId || "");
      const params = new URLSearchParams({ cursor_at: String(meta.since || 0), cursor_id: meta.cursorId || "" });
      const d = await api<{ now: number; chats: RemoteChat[]; more: boolean; next_cursor?: { srv_at: number; thread_id: string } | null }>("/acct/chats?" + params.toString());
      out.push(...d.chats);
      for (const c of d.chats) { if (c.thread) meta.sent[c.id] = sig(c.thread); else delete meta.sent[c.id]; }
      if (d.next_cursor) { meta.since = d.next_cursor.srv_at; meta.cursorId = d.next_cursor.thread_id; }
      if (!d.more) { meta.backfillComplete = true; break; }
      const nextCursor = String(meta.since || 0) + ":" + (meta.cursorId || "");
      if (!d.next_cursor || nextCursor === previousCursor) {
        throw new Error("Remote archive pagination did not advance; refusing to mark the backfill complete.");
      }
    }
    // Do not advance the durable cursor until the caller has merged these records into local state.
    if (out.length) { pendingMeta = meta; pendingChanges = out; }
    else saveMeta(meta);
    return out;
  } finally { busy = false; }
}

/** Commit a staged cursor only after the fetched archive records have been merged locally. */
export function acknowledgeRemoteMerge(): void {
  if (!pendingMeta) return;
  saveMeta(pendingMeta);
  pendingMeta = null;
  pendingChanges = null;
}

/** Drop an unacknowledged in-memory page if its account signs out or changes mid-pull. */
export function discardPendingRemoteMerge(ownerId: string): void {
  if (pendingMeta?.uid === ownerId) { pendingMeta = null; pendingChanges = null; }
}

let pushing = false;
/** Upload threads whose content changed since they were last sent, plus deletions. */
export async function pushChanges(threads: StoredThread[]): Promise<{ saved: number } | null> {
  const u = getUser(); if (!u || !getToken() || pushing || busy || pendingMeta) return null;
  pushing = true;
  try {
    const meta = loadMeta(u.id);
    // Never upload local snapshots until the complete remote archive has been paged in and merged.
    if (!meta.backfillComplete) return null;
    const signatures = new Map(threads.map((t) => [t.id, sig(t)]));
    const ups = threads.filter((t) => worthSyncing(t) && meta.sent[t.id] !== signatures.get(t.id));
    const dels = meta.dels.slice();
    if (!ups.length && !dels.length) return { saved: 0 };
    let saved = 0;
    const batches = Math.max(Math.ceil(ups.length / 20), Math.ceil(dels.length / 500), 1);
    for (let i = 0; i < batches; i++) {
      const batch = ups.slice(i * 20, (i + 1) * 20);
      const deleteBatch = dels.slice(i * 500, (i + 1) * 500);
      await api("/acct/chats", { method: "PUT", body: { upserts: batch.map((t) => ({ id: t.id, updated_at: updatedAt(t), thread: t })), deletes: deleteBatch } });
      for (const t of batch) meta.sent[t.id] = signatures.get(t.id)!;
      saved += batch.length;
    }
    meta.dels = meta.dels.filter((x) => !dels.includes(x));
    saveMeta(meta); return { saved };
  } catch { return null; } finally { pushing = false; }
}

export function noteDeleted(id: string) {
  const u = getUser(); if (!u) return;
  const meta = loadMeta(u.id); delete meta.sent[id];
  if (!meta.dels.includes(id)) meta.dels.push(id);
  saveMeta(meta);
}
