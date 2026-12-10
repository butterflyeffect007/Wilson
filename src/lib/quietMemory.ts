/**
 * Quiet memory — what Wilson carries between sessions: a short intent, pacing/preferences,
 * ongoing threads and short session recaps. Filled by the EXISTING "state of you" summary call
 * (no extra model calls). Stored on this device (localStorage). When the person is signed in it also
 * syncs with their account memory pack so it can follow them to another phone.
 * Architect devices also keep the older /admin/memory copy as a fallback.
 * Never shown in chat; only a small list in Settings.
 */
import { WILSON_PROXY_URL } from "../App";
import { isPersonalThread, isPersonalRecap } from "./quietFilter";
export { isPersonalThread, isPersonalRecap } from "./quietFilter";
import { cachedIsAdmin, storedAdminKey } from "./admin";

const KEY = "wilson_quiet_memory_v1";
export interface MemThread { id: string; title: string; status: string; next: string; decision: string; date: string }
export interface MemRecap { id: string; date: string; text: string }
export interface QuietMemory { intent: string; pacing: string[]; threads: MemThread[]; recaps: MemRecap[]; updatedAt: number }
const empty = (): QuietMemory => ({ intent: "", pacing: [], threads: [], recaps: [], updatedAt: 0 });
const id = () => Math.random().toString(36).slice(2, 9);
const s = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const today = () => new Date().toISOString().slice(0, 10);

export function loadQuietMemory(): QuietMemory {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return empty(); }
}
function persist(m: QuietMemory, sync = true) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* full */ }
  window.dispatchEvent(new Event("wilson-quiet-memory"));
  try { window.dispatchEvent(new Event("wilson-memory-pack-dirty")); } catch { /* ignore */ }
  if (sync) void pushArchitectMemory(m);
}

/** Write a pack's quiet memory onto this device without a server push. */
export function applyQuietMemory(m: QuietMemory, emit = true): void {
  persist({ ...empty(), ...m }, false);
  if (!emit) return;
}
export function clearQuietMemory() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event("wilson-quiet-memory"));
  if (cachedIsAdmin()) void fetch(`${WILSON_PROXY_URL}/admin/memory`, { method: "DELETE", headers: { Authorization: `Bearer ${storedAdminKey()}` } }).catch(() => {});
}
export type MemItemKind = "intent" | "pacing" | "thread" | "recap";
export function deleteQuietItem(kind: MemItemKind, key: string) {
  const m = loadQuietMemory();
  if (kind === "intent") m.intent = "";
  if (kind === "pacing") m.pacing = m.pacing.filter((p) => p !== key);
  if (kind === "thread") m.threads = m.threads.filter((t) => t.id !== key);
  if (kind === "recap") m.recaps = m.recaps.filter((r) => r.id !== key);
  m.updatedAt = Date.now(); persist(m);
}
export function exportQuietMemory() {
  const blob = new Blob([JSON.stringify(loadQuietMemory(), null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `wilson-memory-${today()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Instructions appended to the existing summary call so the same reply also refreshes quiet memory. */
export const MEMORY_SUMMARY_ADDON = `

After the note, on its own line write exactly ---MEMORY--- and then ONE line of compact JSON (no code fences):
{"intent":"her current overarching aims and their context","pacing":["distinct preferences and working patterns"],"threads":[{"title":"ongoing project or topic","status":"active|paused|done","next":"next step and relevant context","decision":"latest decision and its reasoning"}],"recap":"what this session covered and where it left off"}
Preserve all ongoing threads from PREVIOUS MEMORY unless finished or contradicted; never invent.`;

export function memoryForSummary(): string {
  const m = loadQuietMemory();
  if (!m.intent && !m.threads.length && !m.pacing.length) return "(none yet)";
  return JSON.stringify({ intent: m.intent, pacing: m.pacing, threads: m.threads.map(({ title, status, next, decision }) => ({ title, status, next, decision })) });
}

/** Splits the summary reply into note + memory JSON; merges memory. Returns the note text only. */
export function absorbSummaryReply(text: string): string {
  const i = text.indexOf("---MEMORY---");
  if (i < 0) return text.trim();
  const note = text.slice(0, i).trim();
  const raw = text.slice(i + 12).replace(/```(json)?/gi, "").trim();
  try {
    const j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    const m = loadQuietMemory();
    const byTitle = new Map(m.threads.map((t) => [t.title.toLowerCase(), t]));
    if (s(j.intent, Number.MAX_SAFE_INTEGER)) m.intent = s(j.intent, Number.MAX_SAFE_INTEGER);
    if (Array.isArray(j.pacing) && j.pacing.length) m.pacing = [...new Set([...m.pacing, ...j.pacing.map((p: unknown) => s(p, Number.MAX_SAFE_INTEGER)).filter(Boolean)])];
    if (Array.isArray(j.threads)) {
      for (const t of j.threads as Record<string, unknown>[]) {
        const title = s(t?.title, Number.MAX_SAFE_INTEGER);
        if (!title) continue;
        const key = title.toLowerCase();
        const prev = byTitle.get(key);
        const next = s(t?.next, Number.MAX_SAFE_INTEGER), decision = s(t?.decision, Number.MAX_SAFE_INTEGER), status = s(t?.status, 12) || "active";
        const changed = !prev || prev.next !== next || prev.decision !== decision || prev.status !== status;
        byTitle.set(key, { id: prev?.id ?? id(), title, status, next, decision, date: changed ? today() : prev!.date });
      }
      m.threads = [...byTitle.values()];
    }
    const recap = s(j.recap, Number.MAX_SAFE_INTEGER);
    if (recap) {
      if (m.recaps[0]?.date === today()) m.recaps[0] = { ...m.recaps[0], text: recap };
      else m.recaps.unshift({ id: id(), date: today(), text: recap });
    }
    m.updatedAt = Date.now(); persist(m);
  } catch (e) { console.warn("[quiet-memory] parse", e); }
  return note;
}

/** Compact, filtered system-context block. newChat adds a light "where we left off". */
export function buildQuietMemoryContext(newChat: boolean, opts: { name?: string | null; isArchitect?: boolean } = {}): string {
  const m = loadQuietMemory();
  const open = m.threads.filter(isPersonalThread);
  const recaps = m.recaps.filter((r) => isPersonalRecap(r.text));
  if (!m.intent && !open.length && !m.pacing.length && !recaps.length) return "";
  const who = opts.isArchitect ? "her" : (opts.name?.trim() || "them");
  const lines: string[] = [`[What you carry between sessions — quiet personal background only. Let it shape you; you may recall or share any of it whenever it helps or ${who} asks. Skip anything about builds, deploys, or dashboards.]`];
  if (m.intent) lines.push(`Intent: ${m.intent}`);
  if (m.pacing.length) lines.push(`How ${who} likes it: ${m.pacing.join("; ")}`);
  if (open.length) lines.push("Threads:", ...open.map((t) => `- ${t.title} (${t.status}, ${t.date})${t.decision ? ` · decided: ${t.decision}` : ""}${t.next ? ` · next: ${t.next}` : ""}`));
  if (recaps.length) lines.push(`Recent sessions: ${recaps.map((r) => `${r.date}: ${r.text}`).join(" | ")}`);
  if (newChat) lines.push(`This is a fresh chat. You know where you left off: if it fits the opener, you may pick it up in a light line (e.g. a nod to the last thread). Never summarize the past unprompted, and follow ${who === "her" ? "her" : "their"} lead if they start something new.`);
  return lines.join("\n");
}

/* ---------- Architect sync (KV architect:memory via authenticated worker endpoints) ---------- */
let pushTimer: ReturnType<typeof setTimeout> | null = null;
async function pushArchitectMemory(m: QuietMemory) {
  if (!cachedIsAdmin()) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    void fetch(`${WILSON_PROXY_URL}/admin/memory`, { method: "POST", headers: { Authorization: `Bearer ${storedAdminKey()}`, "Content-Type": "application/json" }, body: JSON.stringify({ memory: m }) }).catch(() => {});
  }, 1500);
}
/** On app open (Architect only): take the newer of device vs server copy. */
export async function pullArchitectMemory() {
  if (!cachedIsAdmin()) return;
  try {
    const r = await fetch(`${WILSON_PROXY_URL}/admin/memory`, { headers: { Authorization: `Bearer ${storedAdminKey()}` } });
    if (!r.ok) return;
    const srv = (await r.json())?.memory as QuietMemory | null;
    const local = loadQuietMemory();
    if (srv && (srv.updatedAt || 0) > (local.updatedAt || 0)) persist({ ...empty(), ...srv }, false);
    else if (local.updatedAt && (!srv || (srv.updatedAt || 0) < local.updatedAt)) void pushArchitectMemory(local);
  } catch { /* offline */ }
}
