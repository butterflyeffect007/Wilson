import { useEffect, useState } from "react";
import type { StepCard } from "./useTerminalAgent";
import { hideFileBlobs } from "./fileBlocks";
import "./RootShell.css";

function secs(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
function pillOf(c: StepCard, now: number): { text: string; cls: string } {
  if (c.status === "proposed") return { text: "ready to run", cls: "" };
  if (c.status === "skipped") return { text: "skipped", cls: "" };
  if (c.status === "error") return { text: "didn't run", cls: " bad" };
  if (c.status === "done") return c.code === 0 ? { text: `exit 0 · ${(c.ms || 0) < 1000 ? `${c.ms || 0}ms` : secs(c.ms || 0)}`, cls: " ok" } : { text: `exit ${c.code ?? "?"}`, cls: " bad" };
  const t = secs(now - (c.startedAt || now));
  return { text: c.status === "running" ? `running… ${t}` : `booting VM… ${t}`, cls: "" };
}
function text(c: StepCard) {
  return [`# ${c.script}`, hideFileBlobs(c.stdout || "").replace(/\n$/, ""), (c.stderr || "").replace(/\n$/, ""), c.error || "", c.status === "done" ? `[exit ${c.code ?? "?"}]` : ""].filter(Boolean).join("\n");
}

/** The hint line + Auto-run switch shown at the top of Wilson's unified Terminal. */
export function AgentHint({ autoRun, onAutoRun }: { autoRun: boolean; onAutoRun: (v: boolean) => void }) {
  return (
    <div className="ag-hint" data-testid="agent-hint">
      <p>Ask for anything. Wilson runs commands and code on his own Linux computer, and any change to his app comes to you as a preview to Approve.</p>
      <button type="button" className={`ag-auto${autoRun ? " on" : ""}`} role="switch" aria-checked={autoRun} data-testid="agent-autorun" onClick={() => onAutoRun(!autoRun)}>
        <span className="ag-knob" aria-hidden="true" />Auto-run steps
      </button>
    </div>
  );
}

export default function AgentSteps({ cards, onDecide, onClear, busy }: {
  cards: StepCard[];
  onDecide: (id: string, go: boolean) => void;
  onClear: () => void;
  busy: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const live = cards.some((c) => c.status === "starting" || c.status === "queued" || c.status === "running");
  useEffect(() => { if (!live) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [live]);
  // Keep the newest step in view (it's where the action is).
  const lastKey = cards.length ? `${cards[cards.length - 1].id}:${cards[cards.length - 1].status}` : "";
  useEffect(() => {
    if (!lastKey) return;
    requestAnimationFrame(() => {
      const els = document.querySelectorAll('[data-testid="agent-step"]');
      els[els.length - 1]?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [lastKey]);
  if (!cards.length) return null;
  const copy = async (c: StepCard) => {
    const t = text(c);
    try { await navigator.clipboard.writeText(t); } catch {
      const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* ignore */ } ta.remove();
    }
    setCopied(c.id); setTimeout(() => setCopied(""), 1500);
  };
  return (
    <div className="ag-steps" data-testid="agent-steps">
      {cards.map((c) => {
        const p = pillOf(c, now);
        const lines = c.script.split("\n");
        const long = lines.length > 8 && !open[c.id];
        const shown = long ? lines.slice(0, 8).join("\n") : c.script;
        const waiting = c.status === "starting" || c.status === "queued" || c.status === "running";
        return (
          <section className="win rs-run" key={c.id} data-testid="agent-step" data-status={c.status} data-code={c.code ?? ""}>
            <div className="chrome">
              <span className="dots" aria-hidden="true"><i className="a" /><i className="b" /><i className="c" /></span>
              <span className="fn">{c.runId ? `GitHub run #${c.runId}` : "root@wilson-vm"}</span>
              <span className="sp" />
              <span className={`pill${p.cls}`}>{p.text}</span>
            </div>
            {c.why && <p className="ag-why">{c.why}</p>}
            <div className="term rs-term" data-testid="agent-output">
              <div className="prompt"><span className="u">root</span>@<span className="h">wilson-vm</span>:<span className="d">~</span># <span className="cmd ag-script">{shown}</span></div>
              {long && <button type="button" className="ag-more" onClick={() => setOpen((o) => ({ ...o, [c.id]: true }))}>Show all {lines.length} lines</button>}
              {waiting && <div className="out rs-wait"><span className="rs-spin" aria-hidden="true" />{c.status === "running" ? "running…" : "starting a fresh VM…"}</div>}
              {c.stdout && <div className="out">{hideFileBlobs(c.stdout)}</div>}
              {c.stderr && <div className="out err">{c.stderr}</div>}
              {c.error && <div className="out err">{c.error}</div>}
              {c.status === "done" && !c.stdout && !c.stderr && <div className="out rs-dim">(no output)</div>}
              {c.truncated && <div className="out rs-dim">[output capped at 60 KB]</div>}
            </div>
            {c.status === "proposed" && (
              <div className="rs-acts">
                <button type="button" className="ag-run" data-testid="agent-run" onClick={() => onDecide(c.id, true)}>▶ Run</button>
                <button type="button" className="btn ghost" data-testid="agent-skip" onClick={() => onDecide(c.id, false)}>Skip</button>
              </div>
            )}
            {(c.status === "done" || c.status === "error") && (
              <div className="rs-acts">
                <button type="button" className="btn ghost" data-testid="agent-copy" onClick={() => void copy(c)}>{copied === c.id ? "Copied" : "Copy output"}</button>
              </div>
            )}
          </section>
        );
      })}
      {!busy && <div className="rs-clear"><button type="button" className="btn ghost" data-testid="agent-clear" onClick={onClear}>Clear steps</button></div>}
    </div>
  );
}
