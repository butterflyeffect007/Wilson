import type { SelfFixProposal } from "./selfFix";

const HISTORY_STORE = "wilson_selffix_history";
const HISTORY_MAX = 20;

function isProposal(v: unknown): v is SelfFixProposal {
  if (!v || typeof v !== "object") return false;
  const p = v as SelfFixProposal;
  return typeof p.title === "string" && Array.isArray(p.files) && Array.isArray(p.diff);
}

export function sortFixesNewestFirst(items: SelfFixProposal[]): SelfFixProposal[] {
  return [...items].sort((a, b) => {
    const ta = Date.parse(a.createdAt || a.liveAt || a.undoneAt || "") || 0;
    const tb = Date.parse(b.createdAt || b.liveAt || b.undoneAt || "") || 0;
    return tb - ta;
  });
}

/** Keep the open card in the list even if it is only saved on this phone (a draft that never sent). */
export function mergeFixList(history: SelfFixProposal[], current: SelfFixProposal | null): SelfFixProposal[] {
  const items = history.filter(isProposal);
  if (current && isProposal(current)) {
    const key = current.id || "local-draft";
    const idx = items.findIndex((h) => (h.id || "local-draft") === key);
    if (idx >= 0) items[idx] = { ...items[idx], ...current };
    else items.unshift(current);
  }
  return sortFixesNewestFirst(items).slice(0, HISTORY_MAX);
}

export function loadFixHistory(): SelfFixProposal[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORE);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return sortFixesNewestFirst(parsed.filter(isProposal)).slice(0, HISTORY_MAX);
  } catch {
    return [];
  }
}

export function saveFixHistory(items: SelfFixProposal[]): void {
  try {
    localStorage.setItem(HISTORY_STORE, JSON.stringify(sortFixesNewestFirst(items.filter(isProposal)).slice(0, HISTORY_MAX)));
  } catch { /* ignore */ }
}

export function fixStatusLabel(status?: SelfFixProposal["status"]): string {
  if (status === "review") return "Waiting for you";
  if (status === "live") return "Live";
  if (status === "declined") return "Declined";
  if (status === "undone") return "Undone";
  return "Not sent";
}
