import { useCallback, useEffect, useState } from "react";
import { copyText } from "../lib/clipboard";
import { closeOutreachHash, isE2EOutreach } from "./access";
import { itemAction, loadOutreach, runNow, saveConfig } from "./api";
import { EXAMPLE_STATE } from "./exampleData";
import { isSafeHref, sendLink } from "./links";
import type { OutreachItem, OutreachState } from "./types";
import "../jobs/JobsRoom.css";
import "./OutreachRoom.css";

const KIND: Record<string, string> = {
  post_x: "X post", post_substack: "Substack Note", tester: "Tester invite", press: "Press pitch",
  program: "Free program", investor: "Investor", followup: "Follow-up",
};
const STAGES: { id: OutreachState["config"]["stage"]; label: string; blurb: string }[] = [
  { id: "social", label: "1 · Posts", blurb: "Raw-clip posts + your free signup form, plus one tester invite." },
  { id: "testers", label: "2 · Testers & press", blurb: "One post, an indie AI writer, and a free launch/program." },
  { id: "investors", label: "3 · Investors", blurb: "Only after real replies. Press, a program, and one pre-seed investor." },
];
const when = (iso: string) => {
  try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) + " Central"; } catch { return iso; }
};

export default function OutreachRoom({ allowed, onClose }: { allowed: boolean; onClose?: () => void }) {
  const e2e = isE2EOutreach();
  const [st, setSt] = useState<OutreachState | null>(() => (e2e ? EXAMPLE_STATE : null));
  const [tab, setTab] = useState<"queue" | "done" | "log">("queue");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string; subject: string } | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [form, setForm] = useState("");
  const close = () => { onClose?.(); closeOutreachHash(); };

  const apply = useCallback((r: OutreachState) => {
    if (r.error) { setMsg(r.error); if (!r.queue) return; } else setMsg("");
    if (r.queue) { setSt(r); setForm((f) => f || r.config?.formUrl || ""); }
  }, []);
  useEffect(() => { if (allowed && !e2e) void loadOutreach().then(apply); }, [allowed, e2e, apply]);

  const act = async (it: OutreachItem, action: string, extra: Record<string, string> = {}) => {
    if (e2e) { setSt((s) => s && { ...s, queue: s.queue.map((q) => q.id === it.id ? { ...q, status: action === "approve" ? "approved" : action === "decline" ? "declined" : action === "edit" ? q.status : (action as OutreachItem["status"]), text: extra.text ?? q.text } : q) }); return; }
    setBusy(true); apply(await itemAction(it.id, action, extra)); setBusy(false);
  };
  const approve = (it: OutreachItem) => {
    const link = sendLink(it);
    if (link.copyFirst || it.channel === "x") void copyText(it.subject ? `${it.subject}\n\n${it.text}` : it.text);
    if (isSafeHref(link.href)) {
      if (link.href.startsWith("mailto:")) window.location.href = link.href;
      else window.open(link.href, "_blank", "noopener");
    }
    void act(it, "approve");
  };

  if (!allowed) {
    return (
      <div className="wjobs wout" role="dialog" aria-modal="true" aria-label="Outreach Queue">
        <div className="bg"><div className="orb o1" /><div className="orb o2" /></div>
        <div className="phone">
          <div className="top"><button type="button" className="back" aria-label="Back" onClick={close}>‹</button><div className="mark">W</div><div className="titles"><h1>Outreach Queue</h1><div className="sub">Architect only</div></div></div>
          <section className="locked"><p>Only the Architect can see Wilson's outreach drafts. Unlock Architect access first.</p></section>
        </div>
      </div>
    );
  }

  const q = st?.queue || [];
  const pending = q.filter((x) => x.status === "pending");
  const done = q.filter((x) => x.status !== "pending");
  const list = tab === "queue" ? pending : done;
  const stage = st?.config.stage || "social";

  return (
    <div className="wjobs wout" role="dialog" aria-modal="true" aria-label="Outreach Queue" data-testid="outreach-room">
      <div className="bg"><div className="orb o1" /><div className="orb o2" /></div>
      <div className="phone">
        <div className="top">
          <button type="button" className="back" aria-label="Back" onClick={close}>‹</button>
          <div className="mark">W</div>
          <div className="titles"><h1>Outreach Queue</h1><div className="sub">Wilson drafts. You tap send.</div></div>
          <div className="badge">Architect<br />only</div>
        </div>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" className={tab === "queue" ? "on" : ""} onClick={() => setTab("queue")}>Waiting ({pending.length})</button>
          <button type="button" role="tab" className={tab === "done" ? "on" : ""} onClick={() => setTab("done")}>Approved & sent</button>
          <button type="button" role="tab" className={tab === "log" ? "on" : ""} onClick={() => setTab("log")}>Log</button>
        </div>
        <div className="scroll">
          {msg && <div className="banner" role="status">{msg}</div>}
          {e2e && <div className="banner">Example drafts (local screenshot mode).</div>}
          {!st && !msg && <div className="empty">Loading Wilson's drafts…</div>}

          {st && tab === "queue" && (
            <>
              {st.traction.suggest && st.traction.suggest.stage !== stage && (
                <div className="banner">{st.traction.suggest.why} <button type="button" className="btn ghost" onClick={async () => apply(await saveConfig({ stage: st.traction.suggest!.stage as OutreachState["config"]["stage"] }))}>Move to {st.traction.suggest.stage}</button></div>
              )}
              <section className="setup">
                <h2>What Wilson works on</h2>
                <div className="stagebar">
                  {STAGES.map((s) => <button type="button" key={s.id} className={stage === s.id ? "on" : ""} onClick={async () => { if (e2e) return; apply(await saveConfig({ stage: s.id })); }}>{s.label}</button>)}
                </div>
                <p className="hint">{STAGES.find((s) => s.id === stage)?.blurb}</p>
                <div className="row" style={{ marginTop: 8 }}>
                  <input className="field" inputMode="url" placeholder="Signup form link (Tally or Google Form)" value={form} onChange={(e) => setForm(e.target.value)} aria-label="Signup form link" />
                  <button type="button" className="btn ghost" disabled={busy} onClick={async () => { if (!e2e) apply(await saveConfig({ formUrl: form.trim() })); }}>Save</button>
                </div>
                <label className="toggle"><input type="checkbox" checked={!!st.config.paused} onChange={async (e) => { if (!e2e) apply(await saveConfig({ paused: e.target.checked })); }} /> Pause Wilson's runs</label>
                <div className="huntbar" style={{ margin: "10px 0 0" }}>
                  <div className="when">{st.schedule}</div>
                  <button type="button" className="btn hunt" disabled={busy || e2e} onClick={async () => { setBusy(true); setMsg("Wilson is researching and drafting… (about a minute)"); apply(await runNow()); setBusy(false); }}>{busy ? "Working…" : "Run now"}</button>
                </div>
              </section>
            </>
          )}

          {st && tab !== "log" && list.length === 0 && <div className="empty">{tab === "queue" ? "Nothing waiting. Wilson's next run will add up to 3 drafts." : "Nothing approved yet."}</div>}

          {st && tab !== "log" && list.map((it) => (
            <article className="card" key={it.id} data-testid="outreach-card">
              <span className={`pill ${it.status === "pending" ? "icy" : it.status === "replied" ? "violet" : ""}`}>{it.status === "pending" ? "waiting for you" : it.status}</span>
              <span className="pill">{KIND[it.kind] || it.kind}</span>
              {it.edited && <span className="pill">edited</span>}
              <h3>{it.status === "pending" && <span className="rank">{it.rank}</span>}{it.target ? `${it.target.name}${it.target.org && it.target.org !== it.target.name ? ` · ${it.target.org}` : ""}` : KIND[it.kind]}</h3>
              <p className="why">{it.why}</p>
              {it.target && (
                <>
                  <p className="meta">To: {it.target.email || (it.target.substack ? `@${it.target.substack} on Substack` : it.target.hn ? `${it.target.hn} on Hacker News (reply to their comment)` : "their application page")}{it.target.live === "bot-wall" ? " · page blocks robots, open it to check" : ""}</p>
                  <a className="src" href={it.target.url} target="_blank" rel="noopener">Source →</a>
                  {it.target.source && <p className="meta">Found via {it.target.source}</p>}
                </>
              )}
              {it.needsForm && !st.config.formUrl && <p className="meta">Add your signup form link above and Wilson will put it in.</p>}
              {editing?.id === it.id ? (
                <>
                  {it.channel === "email" && <input className="field" style={{ marginTop: 8 }} value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} aria-label="Subject" />}
                  <textarea className="field" style={{ marginTop: 8 }} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} aria-label="Draft text" />
                  <div className="actions" style={{ marginTop: 8 }}>
                    <button type="button" className="btn draft" disabled={busy} onClick={async () => { await act(it, "edit", { text: editing.text, subject: editing.subject }); setEditing(null); }}>Save edit</button>
                    <button type="button" className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </>
              ) : (
                <>
                  {it.subject && <p className="subject">Subject: {it.subject}</p>}
                  <div className="draft-box">{it.text}</div>
                </>
              )}
              {editing?.id !== it.id && it.status === "pending" && (
                <>
                  <div className="actions">
                    <button type="button" className="btn draft" disabled={busy} onClick={() => approve(it)}>Approve</button>
                    <button type="button" className="btn ghost" onClick={() => setEditing({ id: it.id, text: it.text, subject: it.subject || "" })}>Edit</button>
                    <button type="button" className="btn ghost" onClick={() => setDeclining(declining === it.id ? null : it.id)}>Decline</button>
                  </div>
                  <p className="hint">{sendLink(it).label}. You press send yourself.</p>
                  {declining === it.id && (
                    <div className="reasons">
                      {st.declineReasons.map((r) => <button type="button" key={r} className="btn ghost" onClick={() => { setDeclining(null); void act(it, "decline", { reason: r }); }}>{r}</button>)}
                      <button type="button" className="btn ghost" onClick={() => { setDeclining(null); void act(it, "decline"); }}>Just decline</button>
                    </div>
                  )}
                </>
              )}
              {it.status === "approved" && (
                <div className="actions">
                  <button type="button" className="btn draft" onClick={() => approve(it)}>Open again</button>
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => void act(it, "sent")}>I sent it</button>
                </div>
              )}
              {it.status === "sent" && (
                <div className="actions"><button type="button" className="btn ghost" disabled={busy} onClick={() => void act(it, "replied")}>They replied</button></div>
              )}
              {it.status === "declined" && it.declineReason && <p className="meta">Declined: {it.declineReason}. Wilson will skip similar ones.</p>}
            </article>
          ))}

          {st && tab === "log" && (
            <>
              <div className="counts">
                <span className="pill icy">{st.traction.pending} waiting</span>
                <span className="pill">{st.traction.approved} approved</span>
                <span className="pill">{st.traction.sent} sent</span>
                <span className="pill violet">{st.traction.replied} replied</span>
              </div>
              {st.log.length === 0 && <div className="empty">No runs yet.</div>}
              {st.log.map((r) => (
                <div className="run" key={r.id}>
                  <b>{when(r.at)}</b> · {r.trigger === "cron" ? "scheduled" : "you tapped Run"} · stage {r.stage} · {r.drafted} draft{r.drafted === 1 ? "" : "s"} · sent nothing
                  {r.note && <div>{r.note}</div>}
                  <ul>
                    {(r.drafts || []).map((d) => <li key={d}>{d}</li>)}
                    {r.researched.map((x, i) => <li key={"r" + i}>Looked for {x.kind} via {x.source || "search"}: checked {x.checked}{x.kept.length ? `, kept ${x.kept.length}` : ""}{x.note ? ` (${x.note})` : ""}</li>)}
                    {r.skipped.map((s) => <li key={s}>Skipped {s}</li>)}
                    {r.errors.map((e) => <li key={e} className="err">{e}</li>)}
                  </ul>
                </div>
              ))}
            </>
          )}
          <div className="footnote">Wilson never sends, posts, or submits anything. Approve opens a filled-in draft; you press send.</div>
        </div>
      </div>
    </div>
  );
}
