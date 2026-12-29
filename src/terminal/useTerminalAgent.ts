import { useCallback, useEffect, useRef, useState } from "react";
import { agentStep, proposalFromSandbox, MAX_AGENT_STEPS, type AgentTurn } from "./terminalAgent";
import { parseFileBlocks } from "./fileBlocks";
import { pollRootRun, startRootRun } from "./rootShell";
import type { SelfFixProposal } from "./selfFix";

export type StepCard = {
  id: string;
  script: string;
  why?: string;
  direct?: boolean;
  runId?: string;
  status: "proposed" | "starting" | "queued" | "running" | "done" | "skipped" | "error";
  startedAt?: number;
  code?: number | null;
  ms?: number;
  stdout?: string;
  stderr?: string;
  truncated?: boolean;
  error?: string;
};

const STORE = "wilson_term_agent_v1";
const AUTO = "wilson_term_autorun";
const POLL_MS = 3000;
const GIVE_UP_MS = 15 * 60 * 1000;

function load(): { cards: StepCard[]; turns: AgentTurn[] } {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "{}");
    const cards: StepCard[] = Array.isArray(v.cards) ? v.cards : [];
    // A run that was waiting for a tap when the app closed can't continue; mark it so.
    for (const c of cards) if (c.status === "proposed" || c.status === "starting") c.status = "skipped";
    return { cards, turns: Array.isArray(v.turns) ? v.turns : [] };
  } catch { return { cards: [], turns: [] }; }
}
function save(cards: StepCard[], turns: AgentTurn[]) {
  try {
    const slim = (s?: string) => (s && s.length > 20000 ? s.slice(0, 8000) + "\n…\n" + s.slice(-8000) : s);
    localStorage.setItem(STORE, JSON.stringify({
      cards: cards.slice(-30).map((c) => ({ ...c, stdout: slim(c.stdout), stderr: slim(c.stderr) })),
      turns: turns.slice(-40).map((t) => (t.role === "run" ? { ...t, stdout: slim(t.stdout), stderr: slim(t.stderr) } : t)),
    }));
  } catch { /* storage full: keep in memory */ }
}
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("Stopped", "AbortError")); }, { once: true });
});

export type AgentHooks = {
  pushChat: (role: "user" | "wilson", text: string) => void;
  /** Existing Terminal self-fix (Wilson writes the change, preview, Approve). */
  selfFix: (request: string) => Promise<void>;
  /** A tested sandbox change, already turned into a proposal, sent for its preview. */
  handoff: (p: SelfFixProposal) => Promise<void>;
};

export function useTerminalAgent(hooks: AgentHooks) {
  const init = useRef(load());
  const [cards, setCards] = useState<StepCard[]>(init.current.cards);
  const [busy, setBusy] = useState(false);
  const [autoRun, setAutoRunState] = useState(() => { try { return sessionStorage.getItem(AUTO) === "1"; } catch { return false; } });
  const turns = useRef<AgentTurn[]>(init.current.turns);
  const cardsRef = useRef(cards); cardsRef.current = cards;
  const autoRef = useRef(autoRun); autoRef.current = autoRun;
  const waits = useRef(new Map<string, (go: boolean) => void>());
  const abort = useRef<AbortController | null>(null);
  const hooksRef = useRef(hooks); hooksRef.current = hooks;

  const setAutoRun = (v: boolean) => {
    setAutoRunState(v);
    try { sessionStorage.setItem(AUTO, v ? "1" : "0"); } catch { /* ignore */ }
    if (v) for (const [id, go] of waits.current) { waits.current.delete(id); go(true); }
  };
  const patch = useCallback((id: string, p: Partial<StepCard>) => {
    setCards((cs) => { const next = cs.map((c) => (c.id === id ? { ...c, ...p } : c)); save(next, turns.current); return next; });
  }, []);
  const addCard = (c: StepCard) => setCards((cs) => { const next = [...cs, c]; save(next, turns.current); return next; });

  /** Run one script on a fresh VM and wait for it. */
  const execute = async (card: StepCard, signal: AbortSignal) => {
    patch(card.id, { status: "starting", startedAt: Date.now() });
    let runId: string;
    try { runId = await startRootRun(card.script, 600); }
    catch (e) { const error = e instanceof Error ? e.message : String(e); patch(card.id, { status: "error", error }); return { code: null, stdout: "", stderr: error, ms: 0 }; }
    patch(card.id, { status: "queued", runId });
    const t0 = Date.now();
    for (;;) {
      await sleep(POLL_MS, signal);
      if (Date.now() - t0 > GIVE_UP_MS) { patch(card.id, { status: "error", error: "Gave up waiting for this run." }); return { code: null, stdout: "", stderr: "gave up waiting", ms: 0 }; }
      try {
        const r = await pollRootRun(runId);
        if (r.status === "error" || typeof r.code !== "number") {
          const error = r.error || r.stderr || "The shell result could not be verified.";
          patch(card.id, { status: "error", code: null, ms: r.ms, stdout: r.stdout, stderr: r.stderr, truncated: r.truncated, error });
          return { code: null, stdout: r.stdout || "", stderr: r.stderr || error, ms: r.ms || 0, truncated: r.truncated };
        }
        if (r.status === "done") {
          patch(card.id, { status: "done", code: r.code, ms: r.ms, stdout: r.stdout, stderr: r.stderr, truncated: r.truncated });
          return { code: r.code, stdout: r.stdout || "", stderr: r.stderr || "", ms: r.ms || 0, truncated: r.truncated };
        }
        patch(card.id, { status: r.status === "queued" ? "queued" : "running" });
      } catch (e) {
        // Retry transient transport failures briefly, but never hide a concrete
        // HTTP/API error (for example GitHub Actions 403 on job-log access).
        const message = e instanceof Error ? e.message : String(e);
        const transient = e instanceof TypeError || /Root shell error \((?:408|425|429|500|502|503|504)\)/.test(message);
        const failures = (card as StepCard & { pollFailures?: number }).pollFailures || 0;
        if (transient && failures < 2) {
          (card as StepCard & { pollFailures?: number }).pollFailures = failures + 1;
          await sleep(1500, signal);
          continue;
        }
        patch(card.id, { status: "error", code: null, error: message, stderr: message });
        return { code: null, stdout: "", stderr: message, ms: Date.now() - t0 };
      }
    }
  };

  // Resume polling runs that were in flight when the app closed (they finish on their own).
  useEffect(() => {
    const live = cardsRef.current.filter((c) => c.runId && (c.status === "queued" || c.status === "running"));
    if (!live.length) return;
    const ctl = new AbortController();
    void (async () => {
      for (const c of live) {
        for (let i = 0; i < 300 && !ctl.signal.aborted; i++) {
          try {
            const r = await pollRootRun(c.runId!);
            if (r.status === "done") { patch(c.id, { ...r, status: "done" } as Partial<StepCard>); break; }
            if (r.status === "error") { patch(c.id, { ...r, status: "error" } as Partial<StepCard>); break; }
          } catch { /* keep trying */ }
          await sleep(POLL_MS, ctl.signal).catch(() => {});
        }
      }
    })();
    return () => ctl.abort();
  }, [patch]);

  const start = useCallback(async (text: string, opts?: { quietUser?: boolean; attachments?: { name: string; content: string }[] }) => {
    const goal = text.trim();
    if ((!goal && !opts?.attachments?.length) || abort.current) return;
    const attachmentContext = (opts?.attachments || []).map((f) => `\n\n[ATTACHED FILE: ${f.name}]\n${f.content}\n[END ATTACHED FILE]`).join("");
    const agentGoal = goal + attachmentContext;
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    const { pushChat } = hooksRef.current;
    try {
      // "$ cmd" runs exactly that, no planning.
      const direct = /^\s*\$\s+([\s\S]+)$/.exec(goal);
      if (direct) {
        if (!opts?.quietUser) pushChat("user", goal);
        const card: StepCard = { id: `s${Date.now()}`, script: direct[1].trim(), direct: true, status: "starting" };
        addCard(card);
        const r = await execute(card, ctl.signal);
        turns.current = [...turns.current, { role: "user", text: `I ran this myself: ${card.script}` }, { role: "run", ...r, files: [] }];
        save(cardsRef.current, turns.current);
        if (r.code === null) pushChat("wilson", `I couldn't verify that command's result, so I stopped instead of guessing. ${String(r.stderr || "").slice(0, 500)}`.trim());
        return;
      }
      if (!opts?.quietUser) pushChat("user", goal);
      turns.current = [...turns.current, { role: "user", text: agentGoal }];
      let steps = 0;
      let lastStdout = "";
      for (let guard = 0; guard < MAX_AGENT_STEPS + 4; guard++) {
        const a = await agentStep(turns.current, steps, ctl.signal);
        turns.current = [...turns.current, { role: "wilson", ...a }];
        save(cardsRef.current, turns.current);
        if (a.action === "mcp_result") {
          const resultText = String(JSON.stringify(a.result ?? null) ?? "null").slice(0, 12000);
          turns.current = [...turns.current, {
            role: "mcp",
            server: String(a.server || "unknown").slice(0, 48),
            tool: String(a.tool || "unknown").slice(0, 80),
            text: resultText,
          }];
          steps++;
          save(cardsRef.current, turns.current);
          if (a.say) pushChat("wilson", a.say);
          continue;
        }
        if (a.action === "run" && a.script && steps < MAX_AGENT_STEPS) {
          // Model narration is withheld until the VM returns a verified exit code.
          const card: StepCard = { id: `s${Date.now()}${guard}`, script: a.script, why: a.why, status: "proposed" };
          addCard(card);
          const go = autoRef.current ? true : await new Promise<boolean>((res) => {
            waits.current.set(card.id, res);
            ctl.signal.addEventListener("abort", () => res(false), { once: true });
          });
          waits.current.delete(card.id);
          if (ctl.signal.aborted) return;
          if (!go) {
            patch(card.id, { status: "skipped" });
            turns.current = [...turns.current, { role: "note", text: "Jenny skipped that step. Wait for her next message." }];
            pushChat("wilson", "Skipped. Tell me what you'd like instead.");
            return;
          }
          const r = await execute(card, ctl.signal);
          steps++;
          lastStdout = r.stdout;
          const files = parseFileBlocks(r.stdout).map((f) => f.path);
          turns.current = [...turns.current, { role: "run", ...r, files }];
          save(cardsRef.current, turns.current);
          if (r.code === null) {
            pushChat("wilson", `I couldn't verify that step's result, so I stopped the workflow rather than building on an unknown state. ${String(r.stderr || "").slice(0, 500)}`.trim());
            return;
          }
          if (a.say) pushChat("wilson", a.say);
          continue;
        }
        if (a.action === "handoff") {
          pushChat("wilson", a.say || "I tested it in my sandbox. Turning it into a preview for you now.");
          try {
            const p = await proposalFromSandbox(lastStdout, a.title || "", a.summary || "", goal);
            await hooksRef.current.handoff(p);
          } catch (e) {
            pushChat("wilson", `${e instanceof Error ? e.message : String(e)}\nNothing was sent anywhere.`);
          }
          return;
        }
        if (a.action === "selffix") {
          if (a.say) pushChat("wilson", a.say);
          await hooksRef.current.selfFix(a.request || goal);
          return;
        }
        pushChat("wilson", a.say || "Done.");
        return;
      }
    } catch (e) {
      if (ctl.signal.aborted || (e as Error)?.name === "AbortError") pushChat("wilson", "Stopped.");
      else pushChat("wilson", e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      abort.current = null;
      setBusy(false);
      save(cardsRef.current, turns.current);
    }
  }, [patch]);

  const decide = (id: string, go: boolean) => { const w = waits.current.get(id); if (w) { waits.current.delete(id); w(go); } };
  const stop = () => { abort.current?.abort(); };
  const clear = () => {
    if (abort.current) return;
    turns.current = []; setCards([]); save([], []);
  };
  return { cards, busy, autoRun, setAutoRun, start, decide, stop, clear };
}
