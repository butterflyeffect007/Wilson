import type { StoredThread } from "../memory/LocalMemory";
import type { MemoryItem } from "./longMemory";

export type ArchiveSemanticChunk = MemoryItem & {
  source: "conversation";
  threadId: string;
  threadTitle: string;
};

/**
 * Build small overlapping conversation windows. Stable IDs let the index update
 * edited windows without retaining stale embeddings for the same thread position.
 */
export function buildArchiveSemanticChunks(
  threads: StoredThread[],
  ownerId: string,
): ArchiveSemanticChunk[] {
  if (!ownerId) return [];
  const chunks: ArchiveSemanticChunk[] = [];
  const stride = 2;
  const windowSize = 3;

  for (const thread of threads) {
    const messages = Array.isArray(thread.messages) ? thread.messages : [];
    for (let start = 0; start < messages.length; start += stride) {
      const window = messages.slice(start, start + windowSize);
      if (!window.length) continue;
      const text = [
        `Conversation: ${thread.title || "Untitled"}`,
        ...window.map((message) => {
          const role = message.role === "user" ? "User" : "Wilson";
          return `${role}: ${message.content || ""}`;
        }),
      ].join("\\n");
      if (!text.trim()) continue;
      const last = window[window.length - 1];
      const id = [
        "archive-vector",
        encodeURIComponent(ownerId),
        encodeURIComponent(thread.id),
        String(start),
      ].join(":");
      chunks.push({
        id,
        text,
        speakerId: "default",
        emotion: null,
        ts: last.timestamp || thread.createdAt,
        vec: [],
        source: "conversation",
        threadId: thread.id,
        threadTitle: thread.title || "Untitled",
      });
    }
  }
  return chunks;
}
