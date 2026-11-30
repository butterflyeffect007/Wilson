/** Wilson's self-build loop: he builds his own roadmap one small step at a time; Jenny approves each step. */
import { storedAdminKey } from "../lib/admin";
import { getToken } from "../accounts/store";
import { liveSignInForPreview } from "../lib/previewIsolation";
import type { DiffLine } from "./selfFix";
import { isE2ESelfBuildHost } from "./access";

const WILSON_PROXY_URL: string =
  ((import.meta.env.VITE_WILSON_PROXY_URL as string | undefined)?.trim()) ||
  "https://wilson-proxy.butterflyeffect007.workers.dev";

export type BuildItemStatus = "todo" | "waiting" | "live" | "needs-help" | "declined" | "blocked" | "too-big";
export type BuildItem = {
  id: string; title: string; roadmap: string; size: string; goal: string;
  status: BuildItemStatus; next: boolean; attempts: number;
  lastError: string | null; declineReason: string | null; prNumber: number | null;
};
export type BuildProposal = {
  prNumber: number; itemId: string; roadmap: string; step: string; title: string; summary: string;
  files: { path: string; status: string }[]; diff: DiffLine[]; prUrl: string; previewUrl: string; createdAt: string;
};
export type BuildRun = { at?: string; trigger?: string; ok?: boolean; skipped?: string; error?: string; itemId?: string; prNumber?: number; title?: string; needsHelp?: boolean };
export type BuildOverview = {
  enabled: boolean; schedule?: string; items: BuildItem[]; proposals: BuildProposal[];
  lastRun: BuildRun | null; manualLeft?: number; error?: string;
};
export type BuildPreview = { state: "waiting" | "building" | "publishing" | "ready" | "failed" | "gone"; url?: string };
export type BuildPrStatus = { prNumber: number; state: string; check: { state: string }; preview: BuildPreview };

/** On a preview build, Jenny's live sign-in (checked read-only by the server). Live builds: "". */
export const previewArchitect = (): boolean => !!liveSignInForPreview();

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const live = liveSignInForPreview();
  const res = await fetch(`${WILSON_PROXY_URL}/admin/selfbuild${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${storedAdminKey() || getToken() || ""}`,
      ...(live ? { "X-Wilson-Live-Auth": live } : {}),
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error;
    throw new Error(msg || (res.status === 401 ? "Sign in to Wilson as the Architect first (on the live app, in this same browser)." : `Wilson's server said ${res.status}.`));
  }
  return data as T;
}

export const loadBuild = () => (isE2ESelfBuildHost() ? Promise.resolve(E2E_OVERVIEW) : call<BuildOverview>(""));
export const buildNext = () => call<BuildRun>("/run", { method: "POST", body: "{}" });
export const buildStatus = (n: number) => (isE2ESelfBuildHost()
  ? Promise.resolve<BuildPrStatus>({ prNumber: n, state: "open", check: { state: "passed" }, preview: { state: "ready", url: `https://butterflyeffect007.github.io/Wilson/preview/pr-${n}/` } })
  : call<BuildPrStatus>(`/pr/${n}/status`));
export const approveBuild = (n: number) => call<{ ok: boolean }>(`/pr/${n}/approve`, { method: "POST", body: "{}" });
export const declineBuild = (n: number, reason = "") => call<{ ok: boolean }>(`/pr/${n}/decline`, { method: "POST", body: JSON.stringify({ reason }) });
export const retryItem = (id: string) => call<{ ok: boolean }>(`/item/${encodeURIComponent(id)}/retry`, { method: "POST", body: "{}" });

export function statusLabel(s: BuildItemStatus): string {
  switch (s) {
    case "todo": return "Up next";
    case "waiting": return "Waiting for you";
    case "live": return "Live";
    case "needs-help": return "Needs help";
    case "declined": return "Declined";
    case "blocked": return "After an earlier step";
    case "too-big": return "Too big alone";
  }
}

/** Plain sentence for the last run. Exported for tests. */
export function runLine(r: BuildRun | null): string {
  if (!r) return "He hasn't built anything yet.";
  if (r.prNumber) return `Last run: he built “${r.title || "a step"}” and it's waiting for you.`;
  if (r.skipped) return `Last run: nothing new, ${r.skipped}.`;
  if (r.error) return `Last run didn't work: ${r.error}${r.needsHelp ? " He's stopped on that step until someone helps." : " He'll try once more."}`;
  return "Last run finished.";
}

/* ---------- localhost screenshot mode (?e2e_selfbuild=1): example data, no server ---------- */
export const isE2ESelfBuild = isE2ESelfBuildHost;

const E2E_OVERVIEW: BuildOverview = {
  enabled: true,
  schedule: "Once a day on his own (about 8 AM Central), plus whenever you tap Build next.",
  manualLeft: 3,
  lastRun: { at: "2026-11-30T13:00:00.000Z", trigger: "manual", ok: true, prNumber: 71, title: "Quiet hours helper" },
  proposals: [{
    prNumber: 71, itemId: "quiet-hours", roadmap: "Speaks first", step: "Quiet hours helper", title: "Quiet hours helper",
    summary: "Wilson now knows your quiet hours (10 PM to 7 AM Central by default), so when he starts messaging you first he'll wait until morning instead of pinging you at night.",
    files: [{ path: "src/lib/quietHours.ts", status: "added" }],
    diff: [
      { kind: "file", text: "quietHours.ts" },
      { kind: "add", text: "export function isQuietHour(date: Date, startHour = 22, endHour = 7): boolean {" },
      { kind: "add", text: "  const h = chicagoHour(date);" },
      { kind: "add", text: "  return startHour > endHour ? h >= startHour || h < endHour : h >= startHour && h < endHour;" },
      { kind: "add", text: "}" },
    ],
    prUrl: "https://github.com/butterflyeffect007/Wilson/pull/71", previewUrl: "https://butterflyeffect007.github.io/Wilson/preview/pr-71/", createdAt: "2026-11-30T13:00:00.000Z",
  }],
  items: [
    { id: "quiet-hours", title: "Quiet hours helper", roadmap: "Speaks first", size: "S", goal: "", status: "waiting", next: false, attempts: 0, lastError: null, declineReason: null, prNumber: 71 },
    { id: "pull-up-intent", title: "Understand \"pull it up\"", roadmap: "Pull it up", size: "S", goal: "", status: "todo", next: true, attempts: 0, lastError: null, declineReason: null, prNumber: null },
    { id: "pull-up-links", title: "Free links for \"pull it up\"", roadmap: "Pull it up", size: "S", goal: "", status: "blocked", next: false, attempts: 0, lastError: null, declineReason: null, prNumber: null },
    { id: "learned-when", title: "\"You told me this on…\"", roadmap: "Long-term memory", size: "S", goal: "", status: "needs-help", next: false, attempts: 2, lastError: "An edit in src/lib/learnedWhen.ts didn't match the file.", declineReason: null, prNumber: null },
    { id: "long-term-memory", title: "Long-term memory (Vectorize)", roadmap: "Long-term memory", size: "L", goal: "", status: "too-big", next: false, attempts: 0, lastError: null, declineReason: null, prNumber: null },
  ],
};
