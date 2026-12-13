/**
 * Long-term memory — on-device vector search (fallback mode).
 * Embeddings: transformers.js Xenova/all-MiniLM-L6-v2 (384-d), lazy-loaded.
 * Storage: IndexedDB in this browser only. (Cloudflare Vectorize/D1 sync is not
 * enabled: the current API token lacks those permissions.)
 */
export interface MemoryItem {
  id: string;
  text: string;
  speakerId: string;
  emotion: string | null;
  ts: string;
  vec: number[];
  score?: number;
  source?: "fact" | "conversation";
  threadId?: string;
  threadTitle?: string;
}

import { isIOS } from "./ortSetup";
import { memoryTokens } from "./memoryTokens.ts";
import { getPuckState } from "./puckVoice";
import { loadConversationArchive } from "./conversationArchive";
import { searchArchivedThreads } from "./archiveRecall";
import { buildArchiveSemanticChunks } from "./archiveSemantic";
import { isRemoteArchiveBackfillComplete } from "../accounts/sync";

const MODEL = "Xenova/all-MiniLM-L6-v2";
const DB = "wilson_memory", STORE = "items";
const FACTS_KEY = "wilson_facts_v1";
let extractor: Promise<any> | null = null;

/** Text-only facts that sync with a signed-in account (no vectors). */
export type TextFact = { id: string; text: string; speakerId: string; emotion: string | null; ts: string };

export function loadTextFacts(): TextFact[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FACTS_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((f) => f && typeof f.text === "string") : [];
  } catch { return []; }
}
export function saveTextFacts(facts: TextFact[]): void {
  localStorage.setItem(FACTS_KEY, JSON.stringify(facts));
}
export function replaceTextFacts(facts: TextFact[]): void {
  saveTextFacts(facts);
}
export function recordTextFact(fact: TextFact): void {
  const cur = loadTextFacts().filter((f) => f.id !== fact.id && f.text.toLowerCase() !== fact.text.toLowerCase());
  saveTextFacts([...cur, fact]);
}
export function forgetTextFact(id: string): void {
  saveTextFacts(loadTextFacts().filter((f) => f.id !== id));
}
export function clearTextFacts(): void {
  try { localStorage.removeItem(FACTS_KEY); } catch { /* ignore */ }
}

/** Same speaker, or the default typed-memory bucket (voice ids don't travel across devices). */
export function speakerMatch(itemSpeaker: string, querySpeaker: string): boolean {
  const a = itemSpeaker || "default";
  const b = querySpeaker || "default";
  return a === b || a === "default" || b === "default";
}

const STOP = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "is", "it", "that", "this", "with", "you", "we", "i", "me", "my", "was", "be"]);
function tokens(s: string): string[] {
  return memoryTokens(s).filter((word) => (word.length > 2 || /[^\x00-\x7F]/u.test(word)) && !STOP.has(word));
}

/** Keyword + recency rank — returns every relevant fact, not an arbitrary top-k. */
export function rankMemoriesText(items: MemoryItem[], q: string, speakerId: string): MemoryItem[] {
  const qt = tokens(q);
  if (!qt.length) {
    return items
      .filter((m) => speakerMatch(m.speakerId, speakerId))
      .sort((a, b) => b.ts.localeCompare(a.ts))
      .map((m) => ({ ...m, score: 0.08 }));
  }
  return items
    .filter((m) => speakerMatch(m.speakerId, speakerId))
    .map((m) => {
      const mt = new Set(tokens(m.text));
      const hits = qt.filter((w) => mt.has(w)).length;
      const days = Math.max(0, (Date.now() - Date.parse(m.ts)) / 86400000);
      const recency = Math.pow(0.5, days / 30);
      const feeling = m.emotion && m.emotion !== "neutral" ? 0.03 : 0;
      return { m, s: hits + 0.08 * recency + feeling };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map(({ m, s }) => ({ ...m, score: s }));
}

function extractorReady(): boolean {
  return !!extractor;
}

function loadExtractor() {
  // iPhone: one page gets one memory budget. Don't load the memory-search model while Puck's voice is still loading
  // (this turn just skips recall); once Puck is ready both fit.
  if (!extractor && isIOS() && getPuckState() === "loading") return Promise.reject(new Error("waiting for Puck to finish loading"));
  if (!extractor) {
    extractor = import("@huggingface/transformers")
      .then(async (t) => { (await import("./ortSetup")).configureOrt(t.env); return t; })
      .then((t) => t.pipeline("feature-extraction", MODEL, { dtype: "q8" } as any))
      .catch((e) => { extractor = null; throw e; });
  }
  return extractor;
}

export async function embedText(text: string): Promise<number[]> {
  const fe = await loadExtractor();
  const out = await fe(text, { pooling: "mean", normalize: true });
  return Array.from(out.data as Float32Array);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((res, rej) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

export const listMemories = async (): Promise<MemoryItem[]> => {
  let idb: MemoryItem[] = [];
  // Retrieval must know when IndexedDB failed; silently returning facts alone can falsely imply a complete search.
  idb = await tx<MemoryItem[]>("readonly", (s) => s.getAll() as IDBRequest<MemoryItem[]>);
  const byId = new Map<string, MemoryItem>();
  for (const f of loadTextFacts()) byId.set(f.id, { ...f, vec: [] });
  for (const m of idb) byId.set(m.id, { ...byId.get(m.id), ...m });
  return [...byId.values()];
};
export const deleteMemory = async (id: string) => {
  forgetTextFact(id);
  try { window.dispatchEvent(new Event("wilson-memory-pack-dirty")); } catch { /* ignore */ }
  await tx("readwrite", (s) => s.delete(id));
};
export const clearMemories = async () => {
  clearTextFacts();
  try { window.dispatchEvent(new Event("wilson-memory-pack-dirty")); } catch { /* ignore */ }
  await tx("readwrite", (s) => s.clear());
};

export async function upsertMemory(text: string, speakerId: string, emotion: string | null): Promise<void> {
  const item: MemoryItem = { id: Math.random().toString(36).slice(2) + Date.now().toString(36), text, speakerId, emotion, ts: new Date().toISOString(), vec: [] };
  recordTextFact(item);
  try { window.dispatchEvent(new Event("wilson-memory-pack-dirty")); } catch { /* ignore */ }
  try {
    item.vec = await embedText(text);
    await tx("readwrite", (s) => s.put(item));
  } catch { /* text fact is enough; vectors can catch up later */ }
}

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

/** Relevance-ranked vector recall; result count is governed by context budget, not top-k. */
export function rankMemories(items: MemoryItem[], q: number[], speakerId: string, min = 0.3): MemoryItem[] {
  return items
    .filter((m) => speakerMatch(m.speakerId, speakerId) && Array.isArray(m.vec) && m.vec.length > 0)
    .map((m) => ({ m, sim: dot(m.vec, q) }))
    .filter((x) => x.sim >= min)
    .map(({ m, sim }) => {
      const days = Math.max(0, (Date.now() - Date.parse(m.ts)) / 86400000);
      const recency = Math.pow(0.5, days / 30);
      const feeling = m.emotion && m.emotion !== "neutral" ? 0.03 : 0;
      return { m, s: sim + 0.08 * recency + feeling };
    })
    .sort((a, b) => b.s - a.s)
    .map(({ m, s }) => ({ ...m, score: s }));
}


const ARCHIVE_INDEX_BATCH = 8;

/** Embed a small number of archive windows per turn; never start the model while iPhone voice is loading. */
async function indexArchiveChunks(
  threads: import("../memory/LocalMemory").StoredThread[],
  ownerId: string,
  currentItems: MemoryItem[],
): Promise<{ items: MemoryItem[]; complete: boolean }> {
  const chunks = buildArchiveSemanticChunks(threads, ownerId);
  const ownerPrefix = `archive-vector:${encodeURIComponent(ownerId)}:`;
  const activeThreadIds = new Set(threads.map((thread) => thread.id));
  const indexed = new Map(currentItems.filter((item) => item.source === "conversation" && item.id.startsWith(ownerPrefix) && activeThreadIds.has(item.threadId || "")).map((item) => [item.id, item]));
  const pending = chunks.filter((chunk) => {
    const previous = indexed.get(chunk.id);
    return !previous || previous.text !== chunk.text || !previous.vec?.length;
  });

  for (const chunk of pending.slice(0, ARCHIVE_INDEX_BATCH)) {
    try {
      const item: MemoryItem = { ...chunk, vec: await embedText(chunk.text) };
      await tx("readwrite", (store) => store.put(item));
      indexed.set(item.id, item);
    } catch {
      break;
    }
  }

  const complete = chunks.every((chunk) => {
    const item = indexed.get(chunk.id);
    return !!item && item.text === chunk.text && item.vec.length > 0;
  });
  const nonArchive = currentItems.filter((item) => item.source !== "conversation");
  return { items: [...nonArchive, ...indexed.values()], complete };
}

export type MemoryRetrievalStatus = "FOUND" | "NOT_FOUND" | "INCOMPLETE" | "FAILED";
export interface MemoryRetrievalResult {
  items: MemoryItem[];
  status: MemoryRetrievalStatus;
  sources: string[];
  archiveThreadsSearched: number;
  backfillComplete: boolean;
  semanticIndexComplete: boolean;
  semanticSearchAvailable: boolean;
  error?: string;
}

const MEMORY_CONTEXT_BUDGET = 24_000;

/** Search extracted facts and the complete owner-scoped conversation archive. */
export async function searchMemories(
  text: string,
  speakerId: string,
  ownerId = "device",
): Promise<MemoryRetrievalResult> {
  const facts = loadTextFacts();
  let idb: MemoryItem[] = [];
  let factStoreFailed = false;
  try { idb = await listMemories(); } catch { factStoreFailed = true; }

  let queryVector: number[] | null = null;
  const factHits = new Map<string, MemoryItem>();
  const initialItems = idb;
  for (const hit of rankMemoriesText(initialItems, text, speakerId)) {
    if (hit.source === "conversation") continue;
    factHits.set(hit.id, { ...hit, source: hit.source || "fact" });
  }
  // Reuse the existing model only after it is loaded; never interrupt iPhone voice startup.
  if (extractorReady()) {
    try {
      queryVector = await embedText(text);
      for (const hit of rankMemories(initialItems, queryVector, speakerId)) {
        if (hit.source === "conversation") continue;
        const previous = factHits.get(hit.id);
        if (!previous || (hit.score ?? 0) > (previous.score ?? 0)) {
          factHits.set(hit.id, { ...previous, ...hit, source: hit.source || "fact" });
        }
      }
    } catch { /* keyword retrieval remains available */ }
  }

  let archiveReady = false;
  let archiveThreadsSearched = 0;
  let archiveError: string | undefined;
  let semanticIndexComplete = false;
  const semanticSearchAvailable = !!queryVector;
  const archiveHits: MemoryItem[] = [];
  const semanticArchiveHits: MemoryItem[] = [];
  try {
    const archive = await loadConversationArchive(ownerId);
    archiveReady = true;
    archiveThreadsSearched = archive.threads.length;

    for (const hit of searchArchivedThreads(archive.threads, text, MEMORY_CONTEXT_BUDGET)) {
      archiveHits.push({
        id: hit.id, text: hit.text, speakerId: "default", emotion: null,
        ts: hit.ts, vec: [], score: hit.score, source: "conversation",
        threadId: hit.threadId, threadTitle: hit.threadTitle,
      });
    }

    if (queryVector && !factStoreFailed) {
      const indexed = await indexArchiveChunks(archive.threads, ownerId, idb);
      idb = indexed.items;
      semanticIndexComplete = indexed.complete;
      const lexicalThreadIds = new Set(archiveHits.map((hit) => hit.threadId));
      for (const hit of rankMemories(idb, queryVector, "default", 0.36)) {
        if (hit.source !== "conversation" || !hit.threadId || lexicalThreadIds.has(hit.threadId)) continue;
        semanticArchiveHits.push(hit);
      }
    } else {
      const chunks = buildArchiveSemanticChunks(archive.threads, ownerId);
      const ownerPrefix = `archive-vector:${encodeURIComponent(ownerId)}:`;
      const activeThreadIds = new Set(archive.threads.map((thread) => thread.id));
      const existing = new Map(idb.filter((item) => item.source === "conversation" && item.id.startsWith(ownerPrefix) && activeThreadIds.has(item.threadId || "")).map((item) => [item.id, item]));
      semanticIndexComplete = chunks.every((chunk) => {
        const item = existing.get(chunk.id);
        return !!item && item.text === chunk.text && item.vec.length > 0;
      });
    }
  } catch (error) {
    archiveError = error instanceof Error ? error.message : String(error);
  }

  const combined = [...factHits.values(), ...archiveHits, ...semanticArchiveHits];
  combined.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.ts.localeCompare(a.ts));

  const selected: MemoryItem[] = [];
  let usedChars = 0;
  for (const item of combined) {
    const remaining = MEMORY_CONTEXT_BUDGET - usedChars;
    if (remaining <= 0) break;
    if (item.text.length > remaining) {
      if (remaining < 240) continue;
      selected.push({ ...item, text: item.text.slice(0, remaining - 28) + "\n[excerpt shortened for context]" });
      break;
    }
    selected.push(item);
    usedChars += item.text.length;
  }

  const backfillComplete = isRemoteArchiveBackfillComplete(ownerId);
  const sources = [
    ...(facts.length || idb.length ? ["fact-index"] : []),
    ...(archiveReady ? ["conversation-archive-keyword"] : []),
    ...(semanticIndexComplete ? ["conversation-archive-semantic"] : []),
    ...(semanticSearchAvailable ? ["semantic-query-vector"] : []),
  ];
  let status: MemoryRetrievalStatus;
  if (!archiveReady && !selected.length) status = "FAILED";
  else if (!archiveReady || !backfillComplete || factStoreFailed || !semanticIndexComplete || (archiveThreadsSearched > 0 && !semanticSearchAvailable)) status = "INCOMPLETE";
  else status = selected.length ? "FOUND" : "NOT_FOUND";

  return {
    items: selected,
    status,
    sources,
    archiveThreadsSearched,
    backfillComplete,
    semanticIndexComplete,
    semanticSearchAvailable,
    ...(archiveError ? { error: archiveError } : {}),
  };
}

/** Compatibility wrapper; no default top-four limit. */
export async function queryMemories(text: string, speakerId: string, ownerId = "device"): Promise<MemoryItem[]> {
  return (await searchMemories(text, speakerId, ownerId)).items;
}

export function summarizeExchange(user: string, reply: string, who: string): string {
  return `${who || "User"} said: "${user}" — Wilson replied: "${reply.replace(/\s+/g, " ")}"`;
}
