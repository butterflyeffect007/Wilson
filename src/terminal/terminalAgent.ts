/** Wilson's unified Terminal agent (client side). The worker plans; the phone keeps the conversation and runs steps. */
import { storedAdminKey } from "../lib/admin";
import { fetchSourceFile, type SelfFixProposal } from "./selfFix";
import { diffForFiles, isWritablePath, cleanPath, validateChange, type ChangedFile } from "./selfFixPipeline";
import { titleFromRequest } from "./selfFixIntent";
export { parseFileBlocks } from "./fileBlocks";
import { parseFileBlocks } from "./fileBlocks";

const WILSON_PROXY_URL: string =
  ((import.meta.env.VITE_WILSON_PROXY_URL as string | undefined)?.trim()) ||
  "https://wilson-proxy.butterflyeffect007.workers.dev";

// Keep the client in sync with the Worker agent's hard limit.
export const MAX_AGENT_STEPS = 16;

export type AgentAction = {
  action: "run" | "done" | "ask" | "selffix" | "handoff" | "mcp_result";
  say?: string; why?: string; script?: string; request?: string; title?: string; summary?: string; model?: string | null; diagnostic?: string; server?: string; tool?: string; result?: unknown;
};
export type AgentTurn =
  | { role: "user"; text: string }
  | ({ role: "wilson" } & AgentAction)
  | { role: "run"; code: number | null; ms?: number; stdout?: string; stderr?: string; truncated?: boolean; files?: string[] }
  | { role: "note"; text: string }
  | { role: "mcp"; server: string; tool: string; text: string };

export async function agentStep(turns: AgentTurn[], steps: number, signal?: AbortSignal): Promise<AgentAction> {
  let res: Response;
  try {
    res = await fetch(`${WILSON_PROXY_URL}/admin/shell/agent`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${storedAdminKey()}` },
      body: JSON.stringify({ turns, steps }),
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    const detail = error instanceof Error ? error.message : String(error);
    const origin = typeof window !== "undefined" ? window.location.origin : "unknown";
    throw new Error(`Terminal agent could not reach the Wilson proxy from ${origin}. Browser network/CORS failure: ${detail}. No VM command was dispatched.`);
  }
  const data = (await res.json().catch(() => ({}))) as AgentAction & { error?: string; diagnostic?: string };
  if (res.status === 401) throw new Error("Only the Architect can do this. Sign in as Architect again.");
  if (!res.ok) {
    const message = data.error || `Wilson's brain had a problem (${res.status}).`;
    const diagnostic = typeof data.diagnostic === "string" ? data.diagnostic.trim() : "";
    throw new Error(diagnostic ? `${message}\nProvider trace: ${diagnostic}` : message);
  }
  return data;
}

/** Turn the files Wilson printed from a tested sandbox run into a normal self-fix proposal (preview → Approve → Live). */
export async function proposalFromSandbox(stdout: string, title: string, summary: string, request: string): Promise<SelfFixProposal> {
  const blocks = parseFileBlocks(stdout).filter((b) => isWritablePath(b.path));
  if (!blocks.length) throw new Error("My sandbox run didn't capture any app files to hand off.");
  if (blocks.length > 6) throw new Error("That change touches too many files for one preview. Ask me for something smaller.");
  const files: ChangedFile[] = [];
  for (const b of blocks) {
    const path = cleanPath(b.path);
    const cur = await fetchSourceFile(path);
    if (cur.exists && cur.content === b.content) continue;
    files.push({ path, status: cur.exists ? "edited" : "added", content: b.content, previous: cur.exists ? cur.content : "", baseSha: cur.sha });
  }
  if (!files.length) throw new Error("The tested files match the live code already, so there's nothing to change.");
  const problems = files.flatMap((f) => validateChange(f));
  if (problems.length) throw new Error(`I won't hand this off yet:\n- ${problems.join("\n- ")}`);
  const t = (title || titleFromRequest(request)).slice(0, 80);
  return {
    id: `draft-${Date.now().toString(36)}`,
    title: t,
    summary: summary || t,
    changelogTitle: t,
    changelogBody: summary || t,
    files: files.map((f) => ({ path: f.path, status: f.status, content: f.content, baseSha: f.baseSha ?? null })),
    diff: diffForFiles(files),
    status: "draft",
    request,
    createdAt: new Date().toISOString(),
  };
}
