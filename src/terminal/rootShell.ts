/** Wilson's root shell: one command at a time, run as root on a fresh Linux VM by Wilson's server (Architect only). */
import { storedAdminKey } from "../lib/admin";

const WILSON_PROXY_URL: string =
  ((import.meta.env.VITE_WILSON_PROXY_URL as string | undefined)?.trim()) ||
  "https://wilson-proxy.butterflyeffect007.workers.dev";

export const ROOT_STORE = "wilson_root_shell_runs";
export const MAX_CMD = 4000;
const KEEP = 25;
const KEEP_CHARS = 20000;

export type RootRun = {
  key: string;
  cmd: string;
  startedAt: number;
  id?: string;
  status: "starting" | "queued" | "running" | "done" | "error";
  code?: number | null;
  ms?: number;
  stdout?: string;
  stderr?: string;
  truncated?: boolean;
  error?: string;
  finishedAt?: number;
};

async function api(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const res = await fetch(`${WILSON_PROXY_URL}/admin/shell${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${storedAdminKey()}`, ...(init.headers || {}) },
  });
  const raw = await res.text().catch(() => "");
  let data: Record<string, unknown> = {};
  try { data = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { /* retain response text below */ }
  if (res.status === 401) throw new Error("Only the Architect can use the root shell. Sign in as Architect again.");
  if (!res.ok) {
    const detail = String(data.error || raw || res.statusText || "No response body").slice(0, 500);
    throw new Error(`Root shell API ${res.status}: ${detail}`);
  }
  if (raw && !Object.keys(data).length) throw new Error(`Root shell returned an unreadable response: ${raw.slice(0, 300)}`);
  return data;
}

export async function startRootRun(cmd: string, timeout = 600): Promise<string> {
  const d = await api("/run", { method: "POST", body: JSON.stringify({ cmd, timeout }) });
  if (!d.id) throw new Error(`The shell API accepted the request but returned no GitHub run ID. Response: ${JSON.stringify(d).slice(0, 400)}`);
  return String(d.id);
}

export async function pollRootRun(id: string): Promise<Partial<RootRun>> {
  const d = await api(`/run/${encodeURIComponent(id)}`);
  if (d.status !== "completed") return { status: d.status === "queued" || d.status === "waiting" || d.status === "pending" ? "queued" : "running", error: d.diagnostic ? String(d.diagnostic).slice(0, 500) : undefined };
  return {
    status: "done",
    code: typeof d.code === "number" ? d.code : null,
    ms: Number(d.ms) || 0,
    stdout: String(d.stdout || ""),
    stderr: String(d.stderr || ""),
    truncated: !!d.truncated,
    finishedAt: Date.now(),
  };
}

export function loadRootRuns(): RootRun[] {
  try {
    const v = JSON.parse(localStorage.getItem(ROOT_STORE) || "[]");
    return Array.isArray(v) ? v.slice(-KEEP) : [];
  } catch { return []; }
}

export function saveRootRuns(runs: RootRun[]): void {
  try {
    const slim = runs.slice(-KEEP).map((r) => ({ ...r, stdout: r.stdout?.slice(0, KEEP_CHARS), stderr: r.stderr?.slice(0, KEEP_CHARS) }));
    localStorage.setItem(ROOT_STORE, JSON.stringify(slim));
  } catch { /* storage full: keep in memory only */ }
}

export function runText(r: RootRun): string {
  const parts = [`# ${r.cmd}`];
  if (r.stdout) parts.push(r.stdout.replace(/\n$/, ""));
  if (r.stderr) parts.push(r.stderr.replace(/\n$/, ""));
  if (r.status === "done") parts.push(`[exit ${r.code ?? "?"}]`);
  if (r.error) parts.push(r.error);
  return parts.join("\n");
}

/** `#terminal?root` opens straight into the root shell. */
export function rootShellHash(): boolean {
  try { return /^#\/?terminal[?&](?:.*&)?root(?:&|=|$)/.test(location.hash); } catch { return false; }
}

/** Terminal bridge status check for the Architect. */
export function checkTerminalBridge(): boolean {
  return typeof window !== "undefined" && !!WILSON_PROXY_URL;
}
