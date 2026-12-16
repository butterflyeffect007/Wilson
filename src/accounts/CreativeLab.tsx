import { useMemo, useState, type CSSProperties } from "react";
import "./creativeLab.css";
import WilsonOrb from "../components/WilsonOrb";
import { Eye, Layout, Monitor, Sparkles, RotateCcw, Activity, Code2, CheckCircle2 } from "lucide-react";

type LayoutMode = "classic" | "focus" | "wide";
type PreviewTab = "chat" | "settings";

const LAYOUTS: { id: LayoutMode; label: string; hint: string }[] = [
  { id: "classic", label: "Classic", hint: "Current centered conversation" },
  { id: "focus", label: "Focus", hint: "More room for the conversation" },
  { id: "wide", label: "Wide", hint: "Conversation with a side rail" },
];

/**
 * Architect-only visual workbench. This first milestone is intentionally isolated:
 * controls update a local preview only; no production styles, account data, or files are changed.
 */
export function CreativeLab() {
  const [layout, setLayout] = useState<LayoutMode>("classic");
  const [previewTab, setPreviewTab] = useState<PreviewTab>("chat");
  const [orbScale, setOrbScale] = useState(100);
  const [glass, setGlass] = useState(55);
  const [activity, setActivity] = useState<"idle" | "review">("idle");

  const previewStyle = useMemo(() => ({
    "--lab-orb-scale": String(orbScale / 100),
    "--lab-glass": String(glass / 100),
  } as CSSProperties), [orbScale, glass]);

  const reset = () => { setLayout("classic"); setPreviewTab("chat"); setOrbScale(100); setGlass(55); };

  return (
    <section aria-label="Creative Laboratory" style={{ display: "grid", gap: 14 }}>
      <div className="card" style={{ padding: 14 }}>
        <div className="row between" style={{ alignItems: "flex-start" }}>
          <div>
            <div className="row" style={{ gap: 7 }}><Sparkles size={16} className="grad" /><span style={{ fontSize: 11, letterSpacing: ".16em", fontWeight: 600 }}>THE CREATIVE LABORATORY</span></div>
            <div className="soft small" style={{ marginTop: 5 }}>A private visual workbench for Wilson.</div>
          </div>
          <span className="pill arch">PRIVATE DRAFT</span>
        </div>
        <div className="notice" style={{ marginTop: 12 }}>
          This preview is isolated from the live app. Adjustments stay in this workspace and are not published.
        </div>
      </div>

      <div className="sec">Workspace</div>
      <div className="card" style={{ padding: 12 }}>
        <div className="row between">
          <div className="row" style={{ gap: 7 }}><Eye size={15} /><b style={{ fontWeight: 500 }}>Live visual preview</b></div>
          <button type="button" className="link" onClick={reset}><RotateCcw size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> Reset</button>
        </div>
        <div className="tabs" role="tablist" aria-label="Preview screen" style={{ marginTop: 12 }}>
          <button type="button" role="tab" aria-selected={previewTab === "chat"} className={previewTab === "chat" ? "on" : ""} onClick={() => setPreviewTab("chat")}>Conversation</button>
          <button type="button" role="tab" aria-selected={previewTab === "settings"} className={previewTab === "settings" ? "on" : ""} onClick={() => setPreviewTab("settings")}>Settings</button>
        </div>

        <div className={`wilson-lab-preview layout-${layout}`} style={previewStyle}>
          <div className="lab-preview-head">
            <span className="lab-mark">W</span>
            <span className="lab-brand">WILSON</span>
            <span className="sp" />
            <span className="lab-head-icon">✦</span>
          </div>
          {previewTab === "chat" ? (
            <div className="lab-preview-chat">
              <div className="lab-orb-wrap"><WilsonOrb size="lg" vibe="neutral" speaking={false} interactive={false} /></div>
              <div className="lab-greeting">Hey. What are we creating?</div>
              <div className="lab-message">I’m here. We can explore an idea, solve something, or build it together.</div>
              <div className="lab-composer"><span>Message Wilson…</span><span className="lab-send">↑</span></div>
            </div>
          ) : (
            <div className="lab-preview-settings">
              <div className="lab-setting-title">Settings</div>
              {["Appearance", "Voice", "Memory", "Notifications"].map((item) => <div className="lab-setting-row" key={item}><span>{item}</span><span>›</span></div>)}
            </div>
          )}
          {layout === "wide" && <aside className="lab-preview-rail"><span>Recent</span><i /><i /><i /></aside>}
        </div>
        <div className="row between tiny soft" style={{ marginTop: 8 }}>
          <span><Monitor size={12} style={{ display: "inline", verticalAlign: "-2px" }} /> Draft canvas · {layout}</span>
          <span>Changes preview instantly</span>
        </div>
      </div>

      <div className="sec">Interface controls</div>
      <div className="card">
        <div className="small" style={{ fontWeight: 500, marginBottom: 8 }}>Layout</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 7 }}>
          {LAYOUTS.map((item) => <button key={item.id} type="button" className={`btn sm ${layout === item.id ? "" : "ghost"}`} style={{ minHeight: 38, width: "100%", padding: "0 5px", fontSize: 11 }} aria-pressed={layout === item.id} onClick={() => setLayout(item.id)}><Layout size={12} />{item.label}</button>)}
        </div>
        <div className="tiny soft" style={{ marginTop: 6 }}>{LAYOUTS.find((x) => x.id === layout)?.hint}</div>
        <label className="lbl" htmlFor="lab-orb-size">Orb scale · {orbScale}%</label>
        <input id="lab-orb-size" type="range" min="75" max="125" step="1" value={orbScale} onChange={(e) => setOrbScale(Number(e.target.value))} style={{ width: "100%", accentColor: "#A92FB8" }} />
        <label className="lbl" htmlFor="lab-glass">Glass opacity · {glass}%</label>
        <input id="lab-glass" type="range" min="35" max="80" step="1" value={glass} onChange={(e) => setGlass(Number(e.target.value))} style={{ width: "100%", accentColor: "#A92FB8" }} />
      </div>

      <div className="sec">Wilson at work</div>
      <div className="card">
        <div className="row between">
          <div className="row" style={{ gap: 7 }}><Activity size={15} /><b style={{ fontWeight: 500 }}>Activity stream</b></div>
          <span className="pill"><span className="dot gr" /> {activity === "idle" ? "Idle" : "Review mode"}</span>
        </div>
        {activity === "idle" ? (
          <div className="sheet" style={{ marginTop: 10 }}>
            <div className="row" style={{ gap: 8 }}><Code2 size={15} className="soft" /><span className="small">No code task is running.</span></div>
            <div className="tiny soft" style={{ marginTop: 5 }}>When code editing is connected, this panel will show real file reads, proposed diffs, checks, and approval events. It will not invent activity.</div>
          </div>
        ) : (
          <div className="sheet" style={{ marginTop: 10 }}>
            <div className="row" style={{ gap: 8 }}><CheckCircle2 size={15} /><span className="small">Workspace review checklist opened.</span></div>
            <div className="tiny soft" style={{ marginTop: 5 }}>Preview-only interaction · no repository files were changed.</div>
          </div>
        )}
        <button type="button" className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setActivity(activity === "idle" ? "review" : "idle")}>{activity === "idle" ? "View review checklist" : "Close checklist"}</button>
      </div>

      <div className="notice warn">
        <b>Next connection:</b> this foundation provides the visual workspace. The next milestone is wiring the preview to the real Wilson component tree and connecting the activity stream to verified code-editing events, with diffs and rollback. No deployment is triggered here.
      </div>
    </section>
  );
}
