/**
 * Detect when Jenny is asking Wilson to change his own app / look / code,
 * even if she said it in Python mode or in the main chat.
 */
const PENDING_KEY = "wilson_selffix_pending";

const PYTHON_WORK = /\b(python|matplotlib|numpy|pyplot|pyodide|micropip|pandas|jupyter|fibonacci|hello world|plot a|graph a|script that|write a (script|program|function)|run this code)\b/i;

// Things that are part of Wilson's own app. A request must point at one of these
// (or at his code / himself) to count as a self-fix.
// Parts that only exist in Wilson's app count on their own…
const APP_PART = /\b(yourself|app|application|ui|interface|css|orb|glow|shimmer|sparkle|iridescent|sidebar|dashboard|settings|welcome|header|footer|mic|microphone|keyboard|terminal|observatory|chat (title|bubble|input|box))\b/i;
// …generic words only when they point at his ("the font", "your colors", "wilson's look").
const APP_GENERIC = /\b(the|your|this|wilson'?s)\s+(\w+\s+){0,2}(look|design|theme|style|layout|screen|page|button|title|font|colou?rs?|animation|code|bug|feature|preview|patch|fix|voice)\b/i;
const APP_TARGET = { test: (x: string) => APP_PART.test(x) || APP_GENERIC.test(x) };

// Direct build/change instructions. Must be the first word of the request (after polite lead-ins).
const DIRECTIVE = /^(add|change|fix|update|edit|tweak|adjust|make|put|give|improve|redesign|restyle|rewrite|modify|remove|replace|do|build|code|deploy|ship|implement|refactor|debug|move|resize|hide|rename|recode)\b/i;

// Polite lead-ins that still make it an instruction: "hey Wilson, can you please …".
const LEAD_IN = /^((hey|hi|ok(ay)?|yo|so|and|also|now)[,!.\s]+)*(wilson[,!.:\s]+)?((can|could|would|will) you\s+|i (want|need) you to\s+|go ahead and\s+|let'?s\s+|please\s+)*/i;

// Opening the Terminal by name.
const OPEN_TERMINAL = /\b(open|launch|bring up|pull up|show( me)?|go to|take me to|start)\b[^.?!]{0,24}\bterminal\b/i;

const STRONG_SELF = /\b(change yourself|fix yourself|edit yourself|recode yourself|edit your (own )?code|change your (own )?code|fix your (own )?code)\b/i;

/**
 * Only an explicit ask opens the Terminal: "open the terminal", or a direct instruction to
 * build / code / fix / change / deploy something in Wilson's own app. Questions, opinions,
 * jokes, and ordinary conversation ("what do you think about your orb?") stay in chat.
 */
export function isSelfFixIntent(text: string, opts?: { mode?: "fix" | "python" | "chat" }): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  if (opts?.mode === "fix") return true;
  if (OPEN_TERMINAL.test(t)) return true;
  if (STRONG_SELF.test(t)) return true;

  const ask = t.replace(LEAD_IN, "").trim();
  if (!DIRECTIVE.test(ask)) return false;
  if (PYTHON_WORK.test(t) && !/\b(your app|your code|the (wilson )?app|chat title|the orb|your look|your ui)\b/i.test(t)) return false;
  return APP_TARGET.test(ask.replace(DIRECTIVE, ""));
}

/** Title in her words, not a model invention. */
export function titleFromRequest(request: string, fallback = "Wilson self-update"): string {
  const cleaned = String(request || "").replace(/\s+/g, " ").trim().replace(/[.?!]+$/g, "");
  if (!cleaned) return fallback.slice(0, 80);
  const cut = cleaned.length <= 72 ? cleaned : `${cleaned.slice(0, 69).replace(/\s+\S*$/, "")}…`;
  return (cut.charAt(0).toUpperCase() + cut.slice(1)).slice(0, 80);
}

export function stashSelfFixRequest(text: string): void {
  const t = String(text || "").trim();
  if (!t) return;
  try { sessionStorage.setItem(PENDING_KEY, t); } catch { /* ignore */ }
}

export function takeSelfFixRequest(): string | null {
  try {
    const t = sessionStorage.getItem(PENDING_KEY);
    if (t) sessionStorage.removeItem(PENDING_KEY);
    return t && t.trim() ? t.trim() : null;
  } catch {
    return null;
  }
}

export const SELF_FIX_HANDOFF = "That's a change to my own app, so I'm opening the Terminal to make a real preview. You'll see what I change, and nothing goes live until you Approve.";
export const SELF_FIX_ROUTED = "That's a change to my app, so I'm doing it as a real self-fix, not as Python on this phone. You'll get a preview — nothing goes live until you Approve.";
