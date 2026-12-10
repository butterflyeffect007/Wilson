import type { StoredThread } from "../memory/LocalMemory";
import { memoryTokens } from "./memoryTokens.ts";

export interface ArchiveRecallHit {
  id: string;
  threadId: string;
  threadTitle: string;
  text: string;
  ts: string;
  score: number;
}

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "is", "it",
  "that", "this", "with", "you", "we", "i", "me", "my", "was", "be", "what",
  "remember", "about", "from", "your", "have", "told", "said", "talked", "before",
  "previously", "our", "did", "do", "know", "who", "can", "could", "please",
  "would", "should", "there", "then", "when", "where", "why", "how",
]);

function words(value: string): string[] {
  return [...new Set(memoryTokens(value)
    .filter((word) => (word.length > 2 || /[^\x00-\x7F]/u.test(word)) && !STOP_WORDS.has(word)))];
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function daysOld(timestamp: string): number {
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? Math.max(0, (Date.now() - parsed) / 86_400_000) : 3650;
}

/**
 * Search every message in the latest owner-scoped conversation snapshots.
 * Results are grouped into nearby conversational windows, not capped by a hit count.
 * maxChars is a prompt-context budget, not a number-of-memories limit.
 */
export function searchArchivedThreads(
  threads: StoredThread[],
  query: string,
  maxChars = 24_000,
): ArchiveRecallHit[] {
  const queryWords = words(query);
  const phrase = normalize(query);
  const candidates: ArchiveRecallHit[] = [];

  for (const thread of threads) {
    const messages = Array.isArray(thread.messages) ? thread.messages : [];
    if (!messages.length) continue;

    const titleWords = new Set(words(thread.title || ""));
    const matches: { index: number; score: number }[] = [];

    if (!queryWords.length) {
      const start = Math.max(0, messages.length - 8);
      for (let index = start; index < messages.length; index++) {
        const message = messages[index];
        matches.push({
          index,
          score: 0.2 + 0.1 * Math.pow(0.5, daysOld(message.timestamp) / 30),
        });
      }
    } else {
      for (let index = 0; index < messages.length; index++) {
        const message = messages[index];
        const content = message.content || "";
        const contentWords = new Set(words(content));
        const hits = queryWords.filter((word) => contentWords.has(word)).length;
        if (!hits) continue;

        const titleHits = queryWords.filter((word) => titleWords.has(word)).length;
        const exactPhrase = phrase.length >= 8 && normalize(content).includes(phrase) ? 2 : 0;
        const coverage = hits / queryWords.length;
        const recency = Math.pow(0.5, daysOld(message.timestamp) / 30);
        matches.push({
          index,
          score: hits * 2 + coverage * 2 + titleHits * 0.35 + exactPhrase + 0.08 * recency,
        });
      }
    }

    if (!matches.length) continue;
    matches.sort((a, b) => a.index - b.index);

    const ranges: { start: number; end: number; score: number; latest: string }[] = [];
    for (const match of matches) {
      const start = Math.max(0, match.index - 1);
      const end = Math.min(messages.length - 1, match.index + 1);
      const previous = ranges[ranges.length - 1];
      if (previous && start <= previous.end + 1) {
        previous.end = Math.max(previous.end, end);
        previous.score = Math.max(previous.score, match.score) + Math.min(0.5, match.score * 0.05);
        previous.latest = messages[match.index].timestamp || previous.latest;
      } else {
        ranges.push({ start, end, score: match.score, latest: messages[match.index].timestamp || thread.createdAt });
      }
    }

    for (const range of ranges) {
      const lines = [
        `Conversation: ${thread.title || "Untitled"}`,
        ...messages.slice(range.start, range.end + 1).map((message) => {
          const role = message.role === "user" ? "User" : "Wilson";
          return `${role}: ${message.content || ""}`;
        }),
      ];
      candidates.push({
        id: `archive:${thread.id}:${range.start}-${range.end}`,
        threadId: thread.id,
        threadTitle: thread.title || "Untitled",
        text: lines.join("\n"),
        ts: range.latest || thread.createdAt,
        score: range.score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.ts.localeCompare(a.ts));

  const selected: ArchiveRecallHit[] = [];
  let used = 0;
  for (const candidate of candidates) {
    const remaining = maxChars - used;
    if (remaining <= 0) break;
    if (candidate.text.length > remaining) {
      if (remaining < 240) continue;
      selected.push({ ...candidate, text: candidate.text.slice(0, remaining - 28) + "\n[excerpt shortened for context]" });
      break;
    }
    selected.push(candidate);
    used += candidate.text.length;
  }
  return selected;
}
