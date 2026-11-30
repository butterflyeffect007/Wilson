/**
 * Detect when Jenny is asking Wilson to change his own app / look / code,
 * even if she said it in Python mode or in the main chat.
 */
const PENDING_KEY = "wilson_selffix_pending";

const PYTHON_WORK = /\b(python|matplotlib|numpy|pyplot|pyodide|micropip|pandas|jupyter|fibonacci|hello world|plot a|graph a|script that|write a (script|program|function)|run this code)\b/i;

// Parts of Wilson's own app. A build/change request must point at one of these.
// These count on their own…
const APP_PART = /\b(yourself|app|application|ui|interface|css|orb|glow|shimmer|sparkle|iridescent|sidebar|dashboard|settings|welcome|header|footer|mic|microphone|keyboard|terminal|observatory|features?|dark mode|light mode|chat (title|titles|bubble|bubbles|input|box|search|list|history)|chats)\b/i;
// …generic words only when they point at his ("the font", "your colors", "wilson's look").
const APP_GENERIC = /\b(the|your|this|wilson'?s)\s+(\w+\s+){0,2}(look|design|theme|style|layout|screen|page|button|title|font|colou?rs?|animation|code|bug|preview|patch|fix|voice|chat|scroll(ing)?|message|messages|reply|replies|menu|icon|logo|background)\b/i;
const pointsAtApp = (x: string) => APP_PART.test(x) || APP_GENERIC.test(x);

// Build / change verbs.
const VERB = "add|change|fix|update|edit|tweak|adjust|make|put|give|improve|redesign|restyle|rewrite|modify|remove|replace|do|build|code|deploy|implement|refactor|debug|move|resize|hide|rename|recode|create|set up|turn off|turn on";
// Coding verbs that mean app work even without naming a part ("implement chat search").
const CODE_ONLY_VERB = /\b(implement|refactor|deploy|recode)\b/i;
// A verb at the start of a clause, or right after a request lead-in.
const REQUEST = new RegExp(
  String.raw`(^|[,.;!?]\s*|\b(and|then|so|now|just|please|can you|could you|will you|would you|can we|could we|i want you to|i need you to|i'?d like you to|i want to|i wanna|i'?d like to|we need to|go ahead and|let'?s|let us|help me)\s+)(please\s+)?(${VERB})\b`,
  "i",
);

// Clearly aimed at the Terminal or at self-work, wherever it appears in the message.
const TERMINAL_ASK = /(\b(open|launch|bring up|pull up|show( me)?|go (in)?to|go back to|get into|take me to|start|switch to|enter|jump into|use)\b[^.?!]{0,24}\bterminal\b|\bterminal mode\b|^\W*(the |wilson'?s )?terminal\W*(please)?\W*$)/i;
const SELF_WORK = /\b(self[- ]?fix(es|ing)?|work on (yourself|your (own )?(code|app)|the app|wilson)|recode yourself|update yourself|upgrade yourself|change yourself|fix yourself|edit yourself|(edit|change|fix|update|rewrite|improve) your (own )?code|let'?s (code|build)\b|lets (code|build)\b)/i;

// Fillers from typing or the mic ("um wilson can you …").
const FILLER = /\b(um+|uh+|erm|hmm+|okay|ok|hey|hi|yo|wilson|actually|basically|just)\b[,.]?\s*/gi;
// Plain questions and opinions stay in chat ("do you like the new orb?", "what would you change about yourself?").
const QUESTION = /^(what|what'?s|whats|how|why|when|where|who|which|is|are|am|do you|does|did|have you|has|should|shall|tell me|describe|explain|any idea|thoughts on|i wonder)\b/i;

/**
 * Opens the Terminal for anything clearly aimed at it or at building / changing Wilson's app:
 * "open the terminal", "terminal mode", "self-fix", "let's code", "work on yourself",
 * "um wilson can you fix the mic button", "make it so the mic doesn't auto send".
 * Questions, opinions, jokes, and ordinary conversation stay in chat.
 */
export function isSelfFixIntent(text: string, opts?: { mode?: "fix" | "python" | "chat" }): boolean {
  const raw = String(text || "").trim();
  if (!raw) return false;
  if (opts?.mode === "fix") return true;
  const t = raw.replace(/[\u2018\u2019]/g, "'").replace(FILLER, " ").replace(/\s+/g, " ").replace(/^[\s,.!]+/, "").trim();

  if (TERMINAL_ASK.test(t)) return true;
  if (QUESTION.test(t) && !/^(what|how) about (you )?(we )?(fix|add|change|build|code|make|updat)/i.test(t)) return false;
  if (SELF_WORK.test(t)) return true;
  if (PYTHON_WORK.test(t) && !/\b(your app|your code|the (wilson )?app|chat title|the orb|your look|your ui)\b/i.test(t)) return false;

  // "the mic button is broken, fix it" / "…can you fix that"
  if (/\bfix (it|that|this|them)\b/i.test(t) && pointsAtApp(t)) return true;
  const m = REQUEST.exec(t);
  if (!m) return false;
  if (CODE_ONLY_VERB.test(m[0])) return true;
  return pointsAtApp(t);
}

/** True when she only wants the Terminal opened ("open the terminal", "terminal mode") with no change to make yet. */
export function isOpenTerminalOnly(text: string): boolean {
  const t = String(text || "").replace(/[\u2018\u2019]/g, "'").replace(FILLER, " ").replace(/\s+/g, " ").trim();
  if (!TERMINAL_ASK.test(t)) return false;
  const rest = t.replace(TERMINAL_ASK, " ").replace(/\b(and|then|so|please|now|for me|up|mode)\b/gi, " ").replace(/[\s,.!?]+/g, " ").trim();
  return !rest || !isSelfFixIntent(rest, { mode: "chat" });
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
export const TERMINAL_OPENED = "Opening the Terminal. Tell me what you want to build or change and I'll make a preview — nothing goes live until you Approve.";
export const SELF_FIX_ROUTED = "That's a change to my app, so I'm doing it as a real self-fix, not as Python on this phone. You'll get a preview — nothing goes live until you Approve.";
