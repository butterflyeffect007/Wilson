import { useCallback, useEffect, useRef, useState } from "react";
import { DiffView } from "./SelfFixViews";
import {
  approveBuild, buildNext, buildStatus, declineBuild, loadBuild, retryItem, runLine, statusLabel,
  type BuildOverview, type BuildPreview, type BuildProposal,
} from "./selfBuildApi";
import "./SelfBuild.css";

/** Wilson's roadmap inside the Terminal: he builds the next small step himself; Jenny previews and approves. */
export function SelfBuildPanel({ onPreview }: { onPreview: (url: string) => void }) {
  const [data, setData] = useState<BuildOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [building, setBuilding] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);

  const refresh = useCallback(async () => {
    try { setData(await loadBuild()); setErr(""); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const onBuild = async () => {
    setBuilding(true); setErr(""); setNote("");
    try {
      const r = await buildNext();
      setNote(runLine(r));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBuilding(false);
    void refresh();
  };

  if (loading && !data) {
    return <section className="sf-card sb-card" data-testid="sb-card" data-state="loading"><p className="sf-kicker">Wilson's roadmap</p><p className="sf-lead soft">Checking his roadmap…</p></section>;
  }
  if (!data && err) {
    return (
      <section className="sf-card sb-card" data-testid="sb-card" data-state="error">
        <p className="sf-kicker">Wilson's roadmap</p>
        <p className="sf-error" role="alert">{err}</p>
        <button type="button" className="sf-btn soft" onClick={() => { setLoading(true); void refresh(); }}>Try again</button>
      </section>
    );
  }
  if (data && !data.enabled) {
    return (
      <section className="sf-card sb-card" data-testid="sb-card" data-state="off">
        <p className="sf-kicker muted">Wilson's roadmap</p>
        <p className="sf-lead soft">{data.error || "Self-build isn't turned on yet."}</p>
      </section>
    );
  }
  const items = data?.items || [];
  const proposals = data?.proposals || [];
  const next = items.find((i) => i.next);
  const live = items.filter((i) => i.status === "live").length;
  const help = items.filter((i) => i.status === "needs-help");
  const full = proposals.length >= 2;
  const noneLeft = (data?.manualLeft ?? 1) <= 0;

  return (
    <section className="sf-card sb-card" data-testid="sb-card" data-state={building ? "building" : "ready"} aria-live="polite">
      <p className="sf-kicker">Wilson's roadmap</p>
      <h2>He builds the next step himself</h2>
      <p className="sf-lead soft">{data?.schedule || "Whenever you tap Build next."} Every step waits for your tap before it goes live.</p>
      <div className="sb-meter" aria-label={`${live} of ${items.length} steps live`}>
        <span style={{ width: `${items.length ? Math.round((live / items.length) * 100) : 0}%` }} />
      </div>
      <p className="sb-meter-l">{live} of {items.length} steps live{help.length ? ` · ${help.length} need${help.length === 1 ? "s" : ""} help` : ""}</p>

      {building ? (
        <div className="sf-status" data-testid="sb-building"><span className="i" aria-hidden="true">◌</span><span><b>Wilson is building{next ? ` “${next.title}”` : ""}.</b> This takes about a minute. Stay on this screen.</span></div>
      ) : (
        <button type="button" className="sf-btn approve" data-testid="sb-build" disabled={!next || full || noneLeft} onClick={() => void onBuild()}>
          {full ? "Two steps are waiting for you" : noneLeft ? "He's built enough for today" : next ? `✦ Build next: ${next.title}` : "Nothing small is ready"}
        </button>
      )}
      {note && <p className="sb-run" data-testid="sb-note">{note}</p>}
      {!note && <p className="sb-run">{runLine(data?.lastRun || null)}</p>}
      {err && <p className="sf-error" role="alert">{err}</p>}

      {proposals.map((p) => <ProposalCard key={p.prNumber} p={p} onPreview={onPreview} onDone={() => void refresh()} />)}

      <button type="button" className="sf-expander" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>The whole roadmap ({items.length} steps)</span><span className="chev">{open ? "Hide ▴" : "Show ▾"}</span>
      </button>
      {open && (
        <div className="sb-list" data-testid="sb-list">
          {items.map((it) => (
            <div className={`sb-row ${it.status}${it.next ? " next" : ""}`} key={it.id}>
              <div className="nm">
                <b>{it.title}</b>
                <s>{it.roadmap}{it.size ? ` · ${it.size === "S" ? "small" : it.size === "M" ? "medium" : "large"}` : ""}</s>
                {(it.status === "needs-help" || it.status === "declined") && it.lastError && <em>{it.lastError}</em>}
              </div>
              {(it.status === "needs-help" || it.status === "declined") ? (
                <button type="button" className="sb-retry" onClick={() => void retryItem(it.id).then(refresh).catch((e) => setErr(String(e?.message || e)))}>Try again</button>
              ) : (
                <span className={`sf-chip sb-${it.status}`}>{it.next ? "Next" : statusLabel(it.status)}</span>
              )}
            </div>
          ))}
          <p className="sf-legend">Wilson only writes the files each step lists. He can't change his approval flow, sign-in, keys, or his safety and honesty rules.</p>
        </div>
      )}
    </section>
  );
}

function ProposalCard({ p, onPreview, onDone }: { p: BuildProposal; onPreview: (url: string) => void; onDone: () => void }) {
  const [preview, setPreview] = useState<BuildPreview | null>(null);
  const [check, setCheck] = useState("waiting");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<"" | "live" | "declined">("");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState(false);
  const stop = useRef(false);

  useEffect(() => {
    stop.current = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const s = await buildStatus(p.prNumber);
        if (stop.current) return;
        setPreview(s.preview); setCheck(s.check?.state || "waiting");
        if (s.preview?.state === "ready" || s.preview?.state === "failed" || s.check?.state === "failed") return;
      } catch { /* try again shortly */ }
      if (!stop.current) timer = setTimeout(() => void tick(), 20000);
    };
    void tick();
    return () => { stop.current = true; if (timer) clearTimeout(timer); };
  }, [p.prNumber]);

  const approve = async () => {
    setBusy(true); setErr("");
    try { await approveBuild(p.prNumber); setDone("live"); setTimeout(onDone, 2500); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const decline = async () => {
    setBusy(true); setErr("");
    try { await declineBuild(p.prNumber, reason.trim()); setDone("declined"); setTimeout(onDone, 1500); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  const ready = preview?.state === "ready" && !!preview.url;
  const failed = check === "failed" || preview?.state === "failed";
  return (
    <div className="sb-prop" data-testid="sb-proposal" data-pr={p.prNumber}>
      <p className="sf-kicker">{done === "live" ? "Going live" : done === "declined" ? "Declined" : "Waiting for you"} · {p.roadmap || "Roadmap"}</p>
      <h3>{p.title}</h3>
      <p className="sf-lead">{p.summary}</p>
      {done === "live" && <div className="sf-status live"><span className="i" aria-hidden="true">✦</span><span><b>Approved.</b> The real Wilson updates in a few minutes.</span></div>}
      {done === "declined" && <div className="sf-status done"><span className="i" aria-hidden="true">•</span><span><b>Declined.</b> He'll remember why and move on.</span></div>}
      {!done && (
        <>
          <div className={`sf-status${ready ? " ok" : failed ? " warn" : ""}`}>
            <span className="i" aria-hidden="true">{ready ? "✓" : failed ? "!" : "◌"}</span>
            <span>{ready ? <><b>Preview is ready.</b> Try it before you approve.</> : failed ? <><b>The preview build failed.</b> Decline it and he'll try again.</> : <><b>Building the preview…</b> About 2 minutes.</>}</span>
          </div>
          <button type="button" className="sf-expander" aria-expanded={code} onClick={() => setCode((o) => !o)}>
            <span>See the code ({p.files.length} file{p.files.length === 1 ? "" : "s"})</span><span className="chev">{code ? "Hide ▴" : "Show ▾"}</span>
          </button>
          {code && (
            <div className="sf-code">
              <DiffView lines={p.diff} full />
              <a className="sf-link" href={p.prUrl} target="_blank" rel="noopener">See it on GitHub ↗</a>
            </div>
          )}
          {err && <p className="sf-error" role="alert">{err}</p>}
          {!asking ? (
            <>
              <button type="button" className="sf-btn approve" data-testid="sb-approve" disabled={busy || failed} onClick={() => void approve()}>{busy ? "Working…" : "✦ Approve & go live"}</button>
              <div className="sf-row">
                <button type="button" className="sf-btn soft" data-testid="sb-preview" disabled={busy || !ready} onClick={() => preview?.url && onPreview(preview.url)}>{ready ? "Preview it" : "Preparing preview…"}</button>
                <button type="button" className="sf-btn rose" data-testid="sb-decline" disabled={busy} onClick={() => setAsking(true)}>Decline</button>
              </div>
            </>
          ) : (
            <div className="sb-why">
              <label htmlFor={`why-${p.prNumber}`}>Why? (optional, he learns from it)</label>
              <input id={`why-${p.prNumber}`} value={reason} maxLength={200} placeholder="Not useful yet, wrong idea…" onChange={(e) => setReason(e.target.value)} />
              <div className="sf-row">
                <button type="button" className="sf-btn soft" disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
                <button type="button" className="sf-btn rose" data-testid="sb-decline-confirm" disabled={busy} onClick={() => void decline()}>{busy ? "Working…" : "Decline"}</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
