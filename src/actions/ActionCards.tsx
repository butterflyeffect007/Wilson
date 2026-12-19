import { useMemo, useState } from "react";
import type { MouseEvent } from "react";
import { MapPin, Mail, CalendarPlus, MessageSquare, Phone, Zap, Search, Link2, Map as MapIcon } from "lucide-react";
import type { CardAction } from "./types";
import { cardView, detectPlatform, buildIcs, type CardButton } from "./links";
import { copyText } from "../lib/clipboard";
import "./ActionCards.css";

const ICON = {
  directions: MapPin, place: MapIcon, email: Mail, calendar: CalendarPlus, text: MessageSquare,
  call: Phone, shortcut: Zap, search: Search, link: Link2,
} as const;

function safeFileName(s: string) {
  return (s.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "event") + ".ics";
}

/** Hand the .ics to the system: iOS / macOS show "Add to Calendar", others download the file. */
function openIcs(a: Extract<CardAction, { type: "calendar" }>) {
  const ics = buildIcs(a);
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName(a.title);
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * One-tap action cards under a Wilson reply. Pure links: nothing runs until she taps a button,
 * and even then the target app (Mail, Messages, Phone, Maps, Shortcuts) still asks before it sends or dials.
 */
export default function ActionCards({ actions }: { actions: CardAction[] }) {
  const platform = useMemo(() => detectPlatform(), []);
  const [copied, setCopied] = useState<string | null>(null);
  if (!actions?.length) return null;

  const stop = (e: MouseEvent) => e.stopPropagation(); // tapping a card never selects the message bubble

  const onButton = async (e: MouseEvent, a: CardAction, b: CardButton, key: string) => {
    e.stopPropagation();
    if (b.kind === "ics" && a.type === "calendar") { e.preventDefault(); openIcs(a); return; }
    if (b.kind === "copy" && b.copy) {
      e.preventDefault();
      if (await copyText(b.copy)) { setCopied(key); setTimeout(() => setCopied((k) => (k === key ? null : k)), 1600); }
    }
  };

  return (
    <div className="wl-acards" onClick={stop} role="group" aria-label="One-tap actions">
      {actions.map((a, i) => {
        const v = cardView(a, platform);
        const Icon = ICON[a.type];
        return (
          <div key={`${a.type}-${i}`} className="wl-acard">
            <div className="wl-acard-head">
              <span className="wl-acard-icon" aria-hidden="true"><Icon className="w-4 h-4" /></span>
              <div className="wl-acard-text">
                <div className="wl-acard-kind">{v.title}</div>
                <div className="wl-acard-line">{v.line}</div>
                {v.detail && <div className="wl-acard-detail">{v.detail}</div>}
              </div>
            </div>
            {v.buttons.length > 0 && (
              <div className="wl-acard-btns">
                {v.buttons.map((b, j) => {
                  const key = `${i}-${j}`;
                  const cls = `wl-abtn${b.primary ? " wl-abtn-primary" : ""}`;
                  const label = b.kind === "copy" && copied === key ? "Copied" : b.label;
                  if (b.kind === "web" && b.href)
                    return <a key={j} className={cls} href={b.href} target="_blank" rel="noopener noreferrer" onClick={(e) => void onButton(e, a, b, key)}>{label}</a>;
                  if (b.kind === "app" && b.href)
                    return <a key={j} className={cls} href={b.href} onClick={(e) => void onButton(e, a, b, key)}>{label}</a>;
                  return <button key={j} type="button" className={cls} onClick={(e) => void onButton(e, a, b, key)}>{label}</button>;
                })}
              </div>
            )}
            {v.note && <p className="wl-acard-note">{v.note}</p>}
          </div>
        );
      })}
    </div>
  );
}
