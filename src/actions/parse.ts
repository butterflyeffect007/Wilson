/**
 * Action cards: read Wilson's <action>{...}</action> lines, validate them, and fill in obvious
 * intents from her own message when Wilson forgot. Pure functions, no DOM; nothing here runs an action.
 */
import { CARD_ACTION_TYPES, MAX_CARDS, type CardAction, type TravelMode } from "./types.ts";
import { parseTime } from "../lib/organizer.ts";

const CLOSED_RE = /<action\b[^>]*>([\s\S]*?)<\/action\s*>/gi;

/** Remove action lines for display and speech, including a half-streamed one at the end. */
export function stripActionTags(text: string): string {
  return text
    .replace(CLOSED_RE, "")
    .replace(/<action\b[\s\S]*$/i, "")
    .replace(/<(?:a(?:c(?:t(?:i(?:o(?:n)?)?)?)?)?)?$/i, "");
}

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
function str(v: unknown, max: number): string | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const s = String(v).replace(CTRL, "").trim().slice(0, max);
  return s || undefined;
}
const ONE_LINE = (s: string | undefined) => s?.replace(/\s+/g, " ").trim() || undefined;

/** A phone number she could dial: 7-15 digits, optional leading +. Anything else is not a number. */
export function cleanPhone(v: unknown): string | undefined {
  const s = str(v, 40);
  if (!s || /[a-z]/i.test(s)) return undefined;
  const digits = s.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  const n = digits.replace(/\D/g, "").length;
  return n >= 7 && n <= 15 ? digits : undefined;
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
/** Real addresses only; "me"/"myself" and names become blank so the Mail app asks. */
export function cleanEmails(v: unknown): string | undefined {
  const s = str(v, 300);
  if (!s) return undefined;
  const ok = s.split(/[,;\s]+/).filter((x) => EMAIL_RE.test(x));
  return ok.length ? ok.slice(0, 5).join(",") : undefined;
}

/** Local wall-clock time "YYYY-MM-DDTHH:mm" (seconds optional). Zones are dropped on purpose: her phone's time. */
export function cleanLocalTime(v: unknown): string | undefined {
  const s = str(v, 40);
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?/);
  if (!m) return undefined;
  const [y, mo, d, h = "09", mi = "00"] = m.slice(1);
  const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  if (isNaN(dt.getTime()) || dt.getMonth() !== Number(mo) - 1) return undefined;
  return `${y}-${mo}-${d}T${h}:${mi}`;
}

export function toLocalTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function cleanUrl(v: unknown): string | undefined {
  const s = str(v, 2000);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch { return undefined; }
}

/** Validate one proposed action. Returns null when it is not something we can safely make a button for. */
export function sanitizeAction(raw: unknown): CardAction | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const type = String(o.type || "").toLowerCase() as CardAction["type"];
  if (!CARD_ACTION_TYPES.includes(type)) return null;
  switch (type) {
    case "directions": {
      const to = ONE_LINE(str(o.to ?? o.destination ?? o.query, 200));
      const mode = (["drive", "walk", "transit"] as TravelMode[]).find((x) => x === o.mode);
      return to ? { type, to, ...(mode ? { mode } : {}) } : null;
    }
    case "place": {
      const query = ONE_LINE(str(o.query ?? o.name ?? o.to, 200));
      return query ? { type, query } : null;
    }
    case "email": {
      const to = cleanEmails(o.to), subject = ONE_LINE(str(o.subject, 200)), body = str(o.body, 4000);
      return subject || body ? { type, ...(to ? { to } : {}), ...(subject ? { subject } : {}), ...(body ? { body } : {}) } : null;
    }
    case "calendar": {
      const title = ONE_LINE(str(o.title, 140)), start = cleanLocalTime(o.start);
      if (!title || !start) return null;
      let end = cleanLocalTime(o.end);
      if (end && end <= start) end = undefined;
      const location = ONE_LINE(str(o.location, 200)), notes = str(o.notes, 1000);
      const al = Number(o.alertMinutes);
      const alertMinutes = Number.isFinite(al) && al >= 0 && al <= 10080 ? Math.round(al) : undefined;
      return { type, title, start, ...(end ? { end } : {}), ...(location ? { location } : {}), ...(notes ? { notes } : {}), ...(alertMinutes !== undefined ? { alertMinutes } : {}) };
    }
    case "text": {
      const phone = cleanPhone(o.phone ?? o.to), to = ONE_LINE(str(o.to ?? o.name, 80)), body = str(o.body ?? o.message, 1000);
      return body || phone ? { type, ...(to ? { to } : {}), ...(phone ? { phone } : {}), ...(body ? { body } : {}) } : null;
    }
    case "call": {
      const phone = cleanPhone(o.phone ?? o.to), to = ONE_LINE(str(o.to ?? o.name, 80));
      return phone || to ? { type, ...(to ? { to } : {}), ...(phone ? { phone } : {}) } : null;
    }
    case "shortcut": {
      const name = ONE_LINE(str(o.name, 100)), input = str(o.input, 1000);
      return name ? { type, name, ...(input ? { input } : {}) } : null;
    }
    case "search": {
      const query = ONE_LINE(str(o.query, 300));
      return query ? { type, query } : null;
    }
    case "link": {
      const url = cleanUrl(o.url), title = ONE_LINE(str(o.title, 140));
      return url ? { type, url, ...(title ? { title } : {}) } : null;
    }
  }
  return null;
}

/** Models often put real line breaks inside JSON strings (an email body). Escape them, only inside strings. */
export function escapeNewlinesInStrings(json: string): string {
  let out = "", inStr = false, esc = false;
  for (const ch of json) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === "\\") { esc = true; out += ch; continue; }
      if (ch === '"') inStr = false;
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") continue;
      if (ch === "\t") { out += "\\t"; continue; }
      out += ch;
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

function parseLoose(body: string): unknown {
  try { return JSON.parse(body); } catch { /* try the forgiving form */ }
  return JSON.parse(escapeNewlinesInStrings(body).replace(/,\s*([}\]])/g, "$1"));
}

/** Pull Wilson's proposed actions out of a finished reply. Bad JSON is ignored, never shown. */
export function extractActions(raw: string): CardAction[] {
  const out: CardAction[] = [];
  for (const m of raw.matchAll(CLOSED_RE)) {
    const body = m[1].trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    try {
      const parsed = parseLoose(body);
      for (const p of Array.isArray(parsed) ? parsed : [parsed]) {
        const a = sanitizeAction(p);
        if (a) out.push(a);
      }
    } catch { /* not JSON: drop it */ }
  }
  return out;
}

const trimEnd = (s: string) => s.replace(/[\s.!?]+$/, "").trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Pull "Subject: ..." out of Wilson's drafted email so the card can prefill it. */
export function emailFromReply(reply: string): { subject?: string; body?: string } {
  const text = stripActionTags(reply).replace(/\*\*/g, "").trim();
  const sm = text.match(/^\s*(?:#+\s*)?subject\s*:\s*(.+)$/im);
  if (!sm) return {};
  const after = text.slice((sm.index ?? 0) + sm[0].length).replace(/^\s*\n/, "");
  // Stop at a closing line of Wilson's own commentary after the sign-off (a "---" rule), if any.
  const body = after.split(/\n-{3,}\s*\n/)[0].trim();
  return { subject: sm[1].trim().slice(0, 200), ...(body ? { body: body.slice(0, 4000) } : {}) };
}

/**
 * Obvious intents in HER message, used only when Wilson did not propose that kind of card himself.
 * Kept narrow on purpose: a wrong button is worse than no button.
 */
export function inferFromUser(userText: string, reply = "", now = new Date()): CardAction[] {
  const t = userText.trim().replace(/^(?:hey |ok |okay )?wilson[,:]?\s*/i, "").replace(/^(?:please|can you|could you|would you)\s+/i, "");
  const out: CardAction[] = [];
  let m: RegExpMatchArray | null;

  if ((m = t.match(/^(?:get me |give me |show me |find )?(?:directions|navigate|route|take me|drive|walk)\s+(?:me\s+)?(?:to|for)\s+(?:the\s+)?(.{2,120})$/i))
    || (m = t.match(/^how (?:do|can) i get to\s+(.{2,120})$/i))) {
    const mode: TravelMode | undefined = /^walk/i.test(t) || /\bwalking\b/i.test(t) ? "walk" : /\b(transit|bus|train)\b/i.test(t) ? "transit" : undefined;
    const to = trimEnd(m[1].replace(/\s+(?:by|on) (?:foot|bus|train|transit|car)$/i, "").replace(/\s+walking$/i, ""));
    if (to) out.push({ type: "directions", to, ...(mode ? { mode } : {}) });
  }

  if ((m = t.match(/^(?:[Tt]ext|[Mm]essage|SMS|sms|[Ii][Mm]essage)\s+(\+?[\d][\d\s().-]{6,}\d|my [a-z]+|[A-Z][\w'-]*(?:\s(?!I\b|I'm\b|I'll\b|I've\b|I'd\b|Im\b)[A-Z][\w'-]*)?)\s*(?:that|saying|and say|to say|:|,|-)?\s+(.{1,500})$/))) {
    const phone = cleanPhone(m[1]);
    const body = trimEnd(m[2]).replace(/^["“]|["”]$/g, "");
    out.push({ type: "text", ...(phone ? { phone } : { to: m[1] }), ...(body ? { body: /[.!?]$/.test(m[2].trim()) ? m[2].trim() : body } : {}) });
  }

  if ((m = t.match(/^(?:[Cc]all|[Pp]hone|[Rr]ing|[Dd]ial)\s+(\+?[\d][\d\s().-]{6,}\d|my [a-z]+|[A-Z][\w'-]*(?:\s(?!I\b|I'm\b|I'll\b|I've\b|I'd\b|Im\b)[A-Z][\w'-]*)?)\s*[.!?]?$/))) {
    const phone = cleanPhone(m[1]);
    out.push({ type: "call", ...(phone ? { phone } : { to: m[1] }) });
  }

  if ((m = t.match(/^(?:draft|write|compose|send|start)\s+(?:me\s+)?(?:an?\s+)?(?:quick\s+|short\s+)?e-?mail\s+(?:to\s+(.{1,80}?))?\s*(?:about|re|regarding|on)\s+(.{2,200})$/i))
    || (m = t.match(/^e-?mail\s+(.{1,80}?)\s+(?:about|re|regarding)\s+(.{2,200})$/i))) {
    const to = cleanEmails(m[1]);
    const fromReply = emailFromReply(reply);
    const subject = fromReply.subject || cap(trimEnd(m[2]));
    out.push({ type: "email", ...(to ? { to } : {}), subject, ...(fromReply.body ? { body: fromReply.body } : {}) });
  }

  if ((m = t.match(/^(?:remind me|set a reminder|reminder|add|put|schedule|book)\s+(?:to\s+|that\s+|about\s+|for\s+|:\s*)?(.{2,200}?)(?:\s+(?:to|on|in) my calendar)?[.!]?$/i))) {
    const { due, rest } = parseTime(m[1], now);
    const title = cap(trimEnd(rest.replace(/^(?:to|that|about|for|a|an)\s+/i, "").replace(/\s+(?:to|on|in) (?:my )?calendar$/i, "")));
    if (due && title) {
      const isReminder = /^(?:remind|set a reminder|reminder)/i.test(t);
      const end = new Date(due.getTime() + (isReminder ? 30 : 60) * 60e3);
      out.push({ type: "calendar", title, start: toLocalTime(due), end: toLocalTime(end), alertMinutes: isReminder ? 0 : 15 });
    }
  }

  if ((m = t.match(/^run\s+(?:my\s+)?(?:the\s+)?(?:shortcut\s+)?["“]?(.{1,80}?)["”]?(?:\s+shortcut)?(?:\s+with\s+(.{1,300}))?[.!]?$/i)) && /\bshortcut\b/i.test(t)) {
    out.push({ type: "shortcut", name: m[1].trim(), ...(m[2] ? { input: m[2].trim() } : {}) });
  }

  if ((m = t.match(/^(?:search|google|look up|search the web)\s+(?:for\s+)?(.{2,200})$/i))) out.push({ type: "search", query: trimEnd(m[1]) });

  if ((m = t.match(/^(?:open|pull up|go to)\s+(https?:\/\/\S+)/i))) { const url = cleanUrl(m[1]); if (url) out.push({ type: "link", url }); }

  return out;
}

/** Wilson's own cards first; her message fills in a kind he skipped. One card per kind, max three. */
export function collectActions(userText: string, rawReply: string, now = new Date()): CardAction[] {
  const own = extractActions(rawReply);
  const seen = new Set(own.map((a) => a.type));
  // Her own words fill in what his card left out (e.g. who a text is to), and a time she said wins over his guess.
  const inferred = inferFromUser(userText, rawReply, now);
  const fixed = own.map((a) => {
    const mine = inferred.find((b) => b.type === a.type);
    if (!mine) return a;
    if (a.type === "calendar" && mine.type === "calendar") return { ...a, start: mine.start, end: mine.end };
    return { ...mine, ...a } as CardAction;
  });
  const extra = inferred.filter((a) => !seen.has(a.type));
  const out: CardAction[] = [];
  for (const a of [...fixed, ...extra]) {
    if (out.some((b) => b.type === a.type && JSON.stringify(b) === JSON.stringify(a))) continue;
    out.push(a);
  }
  return out.slice(0, MAX_CARDS);
}

/** The instruction Wilson gets. Includes her local time so "Friday 3pm" lands on the right date. */
export function actionCardsPrompt(now = new Date()): string {
  let zone = "";
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* old browser */ }
  const when = now.toLocaleString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `[Action cards — one-tap buttons]
When your reply sets up something they can do with a tap — directions to or finding a place, an email, a calendar event or reminder, a text, a call, running one of their iPhone Shortcuts, a web search, or opening a link — end the reply with one line per action, exactly like:
<action>{"type":"place","query":"Pike Place Market, Seattle"}</action>
The app turns each line into a card with a button; nothing happens until they tap it. So never say you sent, called, texted, booked, or scheduled anything — say it's ready to tap. Never mention these lines or their format.
Fields (JSON, double quotes):
- directions {to, mode?: "drive"|"walk"|"transit"} · place {query}
- email {to?, subject, body} — "to" only if they gave a real address; for "myself" leave it out. Put the full drafted email in "body" (and you may show it in the reply too).
- calendar {title, start: "YYYY-MM-DDTHH:mm" in their local time, end?, location?, notes?, alertMinutes?}
- text {to?, phone?, body} · call {to?, phone?}
- shortcut {name: exact Shortcut name, input?} · search {query} · link {url: full https URL, title?}
Only use phone numbers, emails, and addresses they gave you or that are in memory; never invent one. A text without a number is fine (Messages lets them pick the contact), so don't ask for one; a call needs a real number. At most 3 actions. Skip action lines entirely for ordinary conversation.
Right now it is ${when}${zone ? ` (${zone})` : ""}.`;
}

const ONLY_LINE: Record<CardAction["type"], string> = {
  directions: "Here's the route. Tap to open it in Maps.",
  place: "Here it is on the map.",
  email: "Your draft is ready. Tap to open it, then you press Send.",
  calendar: "Ready for your calendar. Tap to add it.",
  text: "Your text is ready. Tap to open it in Messages, then you press Send.",
  call: "Tap to call.",
  shortcut: "Tap to run your Shortcut.",
  search: "Here's the search, ready to open.",
  link: "Here's the link.",
};

/** When a reply is nothing but action lines, give it one honest sentence instead of treating it as empty. */
export function actionsOnlyReply(raw: string, userText = ""): string {
  const a = extractActions(raw);
  if (a.length) return ONLY_LINE[a[0].type];
  // His action line was unreadable, but her words make the card on their own.
  const mine = /<action\b/i.test(raw) && userText ? inferFromUser(userText, raw) : [];
  return mine.length ? ONLY_LINE[mine[0].type] : "";
}
