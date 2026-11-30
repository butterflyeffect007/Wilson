/**
 * Detect truncated chat replies, decide whether to auto-continue, and strip
 * overlap when the model repeats words it already wrote (a common continue habit).
 */

/** Safety cap sent as max_tokens. High enough that thinking cannot eat a full answer; the app also continues. */
export const REPLY_MAX_TOKENS = 16384;

/** How many automatic continue passes after the first stream. */
export const MAX_CONTINUES = 3;

/** Wait this long for a continue stream before first attaching it, so overlap can be trimmed. */
export const CONTINUE_HOLD_CHARS = 100;

const WEAK_END = /[,;:—–-]\s*$/;
const FUNCTION_TAIL = /\b(the|a|an|and|or|but|if|to|for|of|in|on|at|with|by|as|from|that|this|these|those|we|they|i|he|she|it|need|needs|each|when|while|because|which|who|than|then|so|its|it's|into|onto|over|under|about|after|before|between|without)\s*$/i;
const PREAMBLE = /^(?:(?:sure|okay|ok|right|got it|of course|yes)[,.]?\s+)*(?:(?:i(?:'ll| will)?\s+)?continu(?:e|ing)(?:\s+on|\s+exactly)?(?:\s+where I left off)?|picking up(?:\s+where I left off)?|as I was saying|to (?:finish|continue))[:.\s—–-]*/i;

function lastSegment(t: string): string {
  const parts = t.split(/(?<=[.!?])\s+/);
  return parts[parts.length - 1] || t;
}

/** True when the visible text looks like it stopped mid-sentence / mid-clause. */
export function looksMidSentence(text: string): boolean {
  const t = text.replace(/\s+$/g, "").replace(/\*+$/g, "").trim();
  if (t.length < 40) return false;
  if (/[.!?]["')\]]*$/.test(t)) return false;
  if (WEAK_END.test(t) || FUNCTION_TAIL.test(t)) return true;
  const last = lastSegment(t);
  // A leftover clause ("Instead, they apply") or a dangling word ("for each historical").
  return last.length >= 12 && /[A-Za-z0-9]$/.test(last);
}

function strongMidClause(text: string): boolean {
  const t = text.replace(/\s+$/g, "").replace(/\*+$/g, "").trim();
  return WEAK_END.test(t) || FUNCTION_TAIL.test(t);
}

/** A finished sentence followed by a leftover clause, e.g. "...value. Instead, they apply" */
function danglingAfterComplete(text: string): boolean {
  const t = text.replace(/\s+$/g, "").replace(/\*+$/g, "").trim();
  if (/[.!?]["')\]]*$/.test(t)) return false;
  const last = lastSegment(t);
  return last !== t && last.length >= 8 && /[A-Za-z0-9]$/.test(last);
}

/**
 * Continue when the model hit a token cap, or the stream died mid-sentence.
 * A clean finish_reason=stop is not enough — many complete answers omit a
 * final period, and continuing those makes him repeat himself.
 */
export function shouldContinue(finishReason: string | undefined, text: string): boolean {
  const raw = (text || "").trim();
  if (!raw) return false;
  if (finishReason === "aborted" || finishReason === "content_filter" || finishReason === "SAFETY") return false;
  if (finishReason === "length") return true;
  if (finishReason === "stop") return strongMidClause(raw) || danglingAfterComplete(raw);
  return looksMidSentence(raw);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * If `incoming` starts by repeating a suffix of `previous` (or a short
 * "Continuing:" preamble), return the new tail only. Pure and safe for
 * both the text bubble and the speech queue.
 */
export function trimContinuationOverlap(previous: string, incoming: string): string {
  let next = (incoming || "").replace(/^\s+/, "");
  if (!next) return "";
  next = next.replace(PREAMBLE, "").replace(/^\s+/, "");
  if (!next) return "";
  const prev = (previous || "").trimEnd();
  if (!prev) return next;

  const max = Math.min(prev.length, next.length, 1200);
  let cut = 0;
  for (let n = max; n >= 12; n--) {
    if (next.startsWith(prev.slice(-n))) { cut = n; break; }
  }
  if (!cut) {
    const words = prev.split(/\s+/).filter(Boolean);
    const top = Math.min(words.length, 40);
    for (let w = top; w >= 4; w--) {
      const suf = words.slice(-w).join(" ");
      if (next.startsWith(suf)) { cut = suf.length; break; }
      const re = new RegExp("^" + escapeRe(suf).replace(/\\s+/g, "\\s+"), "i");
      const m = next.match(re);
      if (m) { cut = m[0].length; break; }
    }
  }
  if (cut) next = next.slice(cut).replace(/^\s+/, "");
  return next;
}

/** After trimming, true when the continue pass added nothing useful (don't keep looping). */
export function continueAddedNothing(incoming: string, trimmed: string): boolean {
  const inc = (incoming || "").trim();
  const out = (trimmed || "").trim();
  if (!inc) return true;
  if (!out) return true;
  if (out.length < 24 && inc.length >= 80) return true;
  return false;
}

/** Collapse whitespace so streamed pieces and the final text can be compared fairly. */
function packWords(s: string): string {
  return (s || "").replace(/\s+/g, " ").trim();
}

/**
 * The part of `finalText` that has not already been handed to the speaker.
 *
 * This is the opposite of trimContinuationOverlap: that helper looks for a *suffix*
 * of the previous text at the *start* of a continue chunk, and only searches 1200
 * characters. Using it on a finished reply re-queued the opening of any blurb
 * longer than 1200 characters (and any reply whose leftover buffer still had
 * markdown), so Wilson would repeat the top and sometimes never reach the end.
 *
 * Never returns a string that restarts from the beginning once something has
 * already been spoken. If we cannot find a safe sync point, return "" rather
 * than repeating the opening; the leftover buffer should be flushed first.
 */
export function unspokenTail(alreadySpoken: string, finalText: string): string {
  const already = packWords(alreadySpoken);
  const final = packWords(finalText);
  if (!final) return "";
  if (!already) return final;
  if (final === already) return "";
  if (final.startsWith(already)) return final.slice(already.length).trim();
  if (already.startsWith(final)) return ""; // final is a prefix of what was queued (tags stripped)

  const a = already.toLowerCase();
  const b = final.toLowerCase();
  let i = 0;
  const n = Math.min(a.length, b.length);
  while (i < n && a[i] === b[i]) i++;
  if (i > 0 && i < already.length) {
    const midWord = !/\s/.test(already[i - 1]) && (i >= final.length || !/\s/.test(final[i] ?? " "));
    if (midWord) {
      const prev = already.lastIndexOf(" ", i - 1);
      i = prev >= 0 ? prev + 1 : 0;
    }
  }
  const minOk = Math.min(24, Math.max(8, Math.floor(already.length * 0.5)));
  if (i >= minOk) return final.slice(i).trim();

  const words = already.split(" ").filter(Boolean);
  const top = Math.min(words.length, 12);
  for (let w = top; w >= 5; w--) {
    const suf = words.slice(-w).join(" ");
    const at = b.lastIndexOf(suf.toLowerCase());
    if (at >= 0) return final.slice(at + suf.length).trim();
  }

  const sentences = already.split(/(?<=[.!?])\s+/).filter((s) => s.length >= 12);
  if (sentences.length) {
    const last = sentences[sentences.length - 1];
    const at = b.lastIndexOf(last.toLowerCase());
    if (at >= 0) return final.slice(at + last.length).trim();
  }

  return "";
}
