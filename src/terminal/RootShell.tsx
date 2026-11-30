import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_CMD, loadRootRuns, pollRootRun, runText, saveRootRuns, startRootRun, type RootRun } from "./rootShell";
import "./RootShell.css";

const QUICK = ["whoami", "uname -a", "df -h", "free -h", "ls -la /", "curl -sI https://example.com"];
const POLL_MS = 3000;
const GIVE_UP_MS = 15 * 60 * 1000;

function secs(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

const QUICK = ["uptime", "df -h", "free -m", "uname -a", "ps aux", "docker ps", "systemctl status"];

function pillOf(r: RootRun, now: number): { text: string; cls: string } {
  if (r.status === "error") return { text: "didn't run", cls: " bad" };
  if (r.status === "done") return r.code === 0 ? { text: `exit 0 · ${(r.ms || 0) < 1000 ? `${r.ms || 0}ms` : secs(r.ms || 0)}`, cls: " ok" } : { text: `exit ${r.code ?? "?"}`, cls: " bad" };
  const t = secs(now - r.startedAt);
  return { text: r.status === "starting" ? "starting…" : r.status === "queued" ? `booting VM… ${t}` : `running… ${t}`, cls: "" };
}

/** Full-screen root shell inside Wilson's Terminal. Every command runs as root on a fresh Linux VM. */
export default function RootShell({ onBack }: { onBack: () => void }) {
  const [runs, setRuns] = useState<RootRun[]>(() => loadRootRuns());
  const [cmd, setCmd] = useState("");
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const runsRef = useRef(runs);
  runsRef.current = runs;

  const patch = useCallback((key: string, p: Partial<RootRun>) => {
    setRuns((rs) => {
      const next = rs.map((r) => (r.key === key ? { ...r, ...p } : r));
      saveRootRuns(next);
      return next;
    });
  }, []);

  const busy = runs.some((r) => r.status === "starting" || r.status === "queued" || r.status === "running");

  // Poll every unfinished run (also resumes after the app was closed mid-run).
  useEffect(() => {
    if (!busy) return;
    let stop = false;
    const tick = async () => {
      setNow(Date.now());
      for (const r of runsRef.current) {
        if (stop || !r.id || (r.status !== "queued" && r.status !== "running")) continue;
        if (Date.now() - r.startedAt > GIVE_UP_MS) { patch(r.key, { status: "error", error: "[wilson] gave up waiting for this run." }); continue; }
        try { patch(r.key, await pollRootRun(r.id)); } catch { /* offline for a moment: keep polling */ }
      }
    };
    const t = setInterval(() => void tick(), POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    void tick();
    return () => { stop = true; clearInterval(t); clearInterval(clock); };
  }, [busy, patch]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [runs.length]);

  const run = async (raw: string) => {
    const c = raw.replace(/^\s*[$#]\s?/, "").trim();
    if (!c || busy) return;
    const key = `r${Date.now()}`;
    const r: RootRun = { key, cmd: c, startedAt: Date.now(), status: "starting" };
    setRuns((rs) => { const next = [...rs, r]; saveRootRuns(next); return next; });
    setCmd("");
    try {
      const id = await startRootRun(c);
      patch(key, { id, status: "queued" });
    } catch (e) {
      patch(key, { status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  };

  const copy = async (r: RootRun) => {
    const text = runText(r);
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* ignore */ } ta.remove();
    }
    setCopied(r.key); setTimeout(() => setCopied(""), 1500);
  };

  const clear = () => { if (busy) return; setRuns([]); saveRootRuns([]); };

  return (
    <div className="rootsh" role="dialog" aria-modal="true" aria-label="Wilson's root shell" data-testid="root-shell">
      <div className="top">
        <button type="button" className="back" aria-label="Back to Terminal" data-testid="root-back" onClick={onBack}>‹</button>
        <div className="mark">#</div>
        <div className="titles">
          <h1>Root shell</h1>
          <div className="sub">Fresh Linux VM each run · full root</div>
        </div>
        <div className="badge">root@<br />wilson-vm</div>
      </div>

      <div className="rs-scroll" ref={scrollRef}>
        {!runs.length && (
          <div className="win rs-intro">
            <p>Type any Linux command and tap <b>Run</b>. Wilson starts a brand-new Ubuntu computer, runs it as root, and shows you the output.</p>
            <p className="rs-note">Each run takes about 10–40 seconds to start and has up to 10 minutes. Nothing carries over between runs, so chain steps with <code>&amp;&amp;</code>.</p>
          </div>
        )}
        {runs.map((r) => {
          const p = pillOf(r, now);
          const done = r.status === "done" || r.status === "error";
          return (
            <section className="win rs-run" key={r.key} data-testid="root-run" data-status={r.status} data-code={r.code ?? ""}>
              <div className="chrome">
                <span className="dots" aria-hidden="true"><i className="a" /><i className="b" /><i className="c" /></span>
                <span className="fn">root@wilson-vm</span>
                <span className="sp" />
                <span className={`pill${p.cls}`}>{p.text}</span>
              </div>
              <div className="term rs-term" data-testid="root-output">
                <div className="prompt"><span className="u">root</span>@<span className="h">wilson-vm</span>:<span className="d">~</span># <span className="cmd">{r.cmd}</span></div>
                {!done && <div className="out rs-wait"><span className="rs-spin" aria-hidden="true" />{r.status === "running" ? "running…" : "starting a fresh VM…"}</div>}
                {r.stdout && <div className="out">{r.stdout}</div>}
                {r.stderr && <div className="out err">{r.stderr}</div>}
                {r.error && <div className="out err">{r.error}</div>}
                {done && r.status === "done" && !r.stdout && !r.stderr && <div className="out rs-dim">(no output)</div>}
                {r.truncated && <div className="out rs-dim">[output capped at 60 KB]</div>}
              </div>
              {done && (
                <div className="rs-acts">
                  <button type="button" className="btn ghost" data-testid="root-copy" onClick={() => void copy(r)}>{copied === r.key ? "Copied" : "Copy output"}</button>
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => { setCmd(r.cmd); inputRef.current?.focus(); }}>Edit</button>
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => void run(r.cmd)}>Run again</button>
                </div>
              )}
            </section>
          );
        })}
        {runs.length > 0 && !busy && <div className="rs-clear"><button type="button" className="btn ghost" onClick={clear}>Clear history</button></div>}
      </div>

      <div className="rs-dock">
        <div className="rs-quick" aria-label="Quick commands">
          {QUICK.map((q) => <button type="button" key={q} disabled={busy} onClick={() => void run(q)}>{q}</button>)}
        </div>
        <form className="rs-composer" onSubmit={(e) => { e.preventDefault(); void run(cmd); }}>
          <span className="rs-hash" aria-hidden="true">#</span>
          <textarea
            ref={inputRef}
            className="rs-field"
            data-testid="root-input"
            rows={1}
            value={cmd}
            maxLength={MAX_CMD}
            placeholder={busy ? "Waiting for the last command…" : "Type a command, e.g. whoami"}
            aria-label="Root shell command"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            onChange={(e) => setCmd(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !(e.nativeEvent as KeyboardEvent).isComposing) { e.preventDefault(); void run(cmd); } }}
          />
          <button type="submit" className="rs-run-btn" data-testid="root-run-btn" disabled={busy || !cmd.trim()}>Run</button>
        </form>
      </div>
    </div>
  );
}
