/**
 * Turn a validated CardAction into the links its buttons open. Every link is built here from plain fields,
 * so a reply can never smuggle in a javascript: or data: URL. No network, no side effects.
 */
import type { CardAction, TravelMode } from "./types.ts";

export type Platform = "ios" | "mac" | "android" | "other";

export function detectPlatform(ua = typeof navigator !== "undefined" ? navigator.userAgent : "", touch = typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0): Platform {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Macintosh/i.test(ua)) return touch > 1 ? "ios" : "mac"; // iPadOS reports as a Mac with touch
  if (/Android/i.test(ua)) return "android";
  return "other";
}

const enc = encodeURIComponent;
const apple = (p: Platform) => p === "ios" || p === "mac";

/** How the link should be opened: a new tab for web pages, in place for app schemes (mailto:, sms:, …). */
export type ButtonKind = "web" | "app" | "ics" | "copy";

export interface CardButton {
  label: string;
  kind: ButtonKind;
  href?: string;       // web / app
  copy?: string;       // copy
  primary?: boolean;
}

export interface CardView {
  title: string;       // e.g. "Directions"
  line: string;        // the main thing: destination, recipient, event…
  detail?: string;     // a short second line (message body, time…)
  buttons: CardButton[];
  note?: string;       // an honest limit for this device, if any
}

const DIRFLG: Record<TravelMode, string> = { drive: "d", walk: "w", transit: "r" };
const GMODE: Record<TravelMode, string> = { drive: "driving", walk: "walking", transit: "transit" };

export function appleMapsDirections(to: string, mode: TravelMode = "drive"): string {
  return `https://maps.apple.com/?daddr=${enc(to)}&dirflg=${DIRFLG[mode]}`;
}
export function googleMapsDirections(to: string, mode: TravelMode = "drive"): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${enc(to)}&travelmode=${GMODE[mode]}`;
}
export const appleMapsSearch = (q: string) => `https://maps.apple.com/?q=${enc(q)}`;
export const googleMapsSearch = (q: string) => `https://www.google.com/maps/search/?api=1&query=${enc(q)}`;

export function mailtoLink(to = "", subject = "", body = ""): string {
  const q = [subject && `subject=${enc(subject)}`, body && `body=${enc(body.replace(/\r?\n/g, "\r\n"))}`].filter(Boolean).join("&");
  return `mailto:${to.split(",").map(enc).join(",")}${q ? `?${q}` : ""}`;
}
export function gmailComposeLink(to = "", subject = "", body = ""): string {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(to)}&su=${enc(subject)}&body=${enc(body)}`;
}

/** iOS wants "sms:NUMBER&body=", Android and desktop want "sms:NUMBER?body=". */
export function smsLink(p: Platform, phone = "", body = ""): string {
  if (!body) return `sms:${phone}`;
  return `sms:${phone}${p === "ios" ? "&" : "?"}body=${enc(body)}`;
}
export const telLink = (phone: string) => `tel:${phone}`;

export function shortcutLink(name: string, input?: string): string {
  return `shortcuts://run-shortcut?name=${enc(name)}${input ? `&input=text&text=${enc(input)}` : ""}`;
}
export const googleSearch = (q: string) => `https://www.google.com/search?q=${enc(q)}`;
export const duckSearch = (q: string) => `https://duckduckgo.com/?q=${enc(q)}`;

/* ---------- calendar (.ics) ---------- */

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsLocal = (local: string) => local.replace(/[-:]/g, "").slice(0, 13) + "00"; // 2026-12-04T15:00 -> 20261204T150000
/** Fold long lines at 75 octets as RFC 5545 asks (approximate by characters; fine for our short fields). */
const fold = (line: string) => line.length <= 74 ? line : line.match(/.{1,73}/g)!.join("\r\n ");

function addMinutes(local: string, mins: number): string {
  const [d, t] = local.split("T"); const [y, mo, da] = d.split("-").map(Number); const [h, mi] = t.split(":").map(Number);
  const x = new Date(y, mo - 1, da, h, mi + mins);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
}

/** A one-event calendar file in floating local time (her phone's zone), with an alert. */
export function buildIcs(a: Extract<CardAction, { type: "calendar" }>, uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}@wilson`, stamp = new Date()): string {
  const end = a.end || addMinutes(a.start, 60);
  const z = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Wilson//Action Cards//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${z}`, `DTSTART:${icsLocal(a.start)}`, `DTEND:${icsLocal(end)}`,
    `SUMMARY:${icsText(a.title)}`,
    ...(a.location ? [`LOCATION:${icsText(a.location)}`] : []),
    ...(a.notes ? [`DESCRIPTION:${icsText(a.notes)}`] : []),
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(a.title)}`, `TRIGGER:-PT${a.alertMinutes ?? 15}M`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function googleCalendarLink(a: Extract<CardAction, { type: "calendar" }>): string {
  const end = a.end || addMinutes(a.start, 60);
  const q = [`action=TEMPLATE`, `text=${enc(a.title)}`, `dates=${icsLocal(a.start)}/${icsLocal(end)}`,
    a.location && `location=${enc(a.location)}`, a.notes && `details=${enc(a.notes)}`].filter(Boolean).join("&");
  return `https://calendar.google.com/calendar/render?${q}`;
}

export function fmtWhen(local: string): string {
  const [d, t] = local.split("T"); const [y, mo, da] = d.split("-").map(Number); const [h, mi] = t.split(":").map(Number);
  const x = new Date(y, mo - 1, da, h, mi);
  return x.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const short = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

/** Everything a card shows and links to, for this device. */
export function cardView(a: CardAction, p: Platform): CardView {
  switch (a.type) {
    case "directions": {
      const ap: CardButton = { label: "Apple Maps", kind: "web", href: appleMapsDirections(a.to, a.mode) };
      const gm: CardButton = { label: "Google Maps", kind: "web", href: googleMapsDirections(a.to, a.mode) };
      return { title: a.mode === "walk" ? "Walking directions" : a.mode === "transit" ? "Transit directions" : "Directions", line: a.to,
        buttons: apple(p) ? [{ ...ap, primary: true }, gm] : [{ ...gm, primary: true }, ap] };
    }
    case "place": {
      const ap: CardButton = { label: "Apple Maps", kind: "web", href: appleMapsSearch(a.query) };
      const gm: CardButton = { label: "Google Maps", kind: "web", href: googleMapsSearch(a.query) };
      return { title: "Find on the map", line: a.query, buttons: apple(p) ? [{ ...ap, primary: true }, gm] : [{ ...gm, primary: true }, ap] };
    }
    case "email": {
      const to = a.to || "", subject = a.subject || "", body = a.body || "";
      return { title: "Email draft", line: subject || "(no subject)", detail: `${to ? `To ${to}` : "To: you pick in Mail"}${body ? ` · ${short(body.replace(/\s+/g, " "), 90)}` : ""}`,
        buttons: [
          { label: "Open in Mail", kind: "app", href: mailtoLink(to, subject, body), primary: true },
          { label: "Gmail", kind: "web", href: gmailComposeLink(to, subject, body) },
          ...(body ? [{ label: "Copy", kind: "copy" as const, copy: subject ? `Subject: ${subject}\n\n${body}` : body }] : []),
        ],
        note: "Opens a draft. You press Send." };
    }
    case "calendar": {
      return { title: "Add to calendar", line: a.title, detail: `${fmtWhen(a.start)}${a.location ? ` · ${a.location}` : ""}`,
        buttons: [
          { label: apple(p) ? "Add to Calendar" : "Calendar file (.ics)", kind: "ics", primary: true },
          { label: "Google Calendar", kind: "web", href: googleCalendarLink(a) },
        ] };
    }
    case "text": {
      const who = a.to || a.phone || "";
      const canSms = p !== "other";
      return { title: "Text message", line: who ? `To ${who}` : canSms ? "Pick who in Messages" : "Ready to paste", detail: a.body ? `“${short(a.body)}”` : undefined,
        buttons: [
          ...(canSms ? [{ label: "Open in Messages", kind: "app" as const, href: smsLink(p, a.phone, a.body), primary: true }] : []),
          ...(a.body ? [{ label: "Copy text", kind: "copy" as const, copy: a.body, primary: !canSms }] : []),
        ],
        note: !a.phone && who ? `Choose ${who} in Messages. You press Send.` : canSms ? "You press Send." : "Texting opens on a phone. Copy it here instead." };
    }
    case "call": {
      return { title: "Call", line: a.to || a.phone || "",
        detail: a.to && a.phone ? a.phone : undefined,
        buttons: a.phone ? [{ label: "Call", kind: "app", href: telLink(a.phone), primary: true }, { label: "Copy number", kind: "copy", copy: a.phone }] : [],
        note: a.phone ? (p === "other" ? "Calling needs a phone or a calling app on this computer." : "Your phone asks before it dials.") : `I don't have a number for ${a.to}. Tell me and I'll make the button.` };
    }
    case "shortcut": {
      return { title: "Run Shortcut", line: a.name, detail: a.input ? `Input: ${short(a.input, 90)}` : undefined,
        buttons: apple(p) ? [{ label: "Run Shortcut", kind: "app", href: shortcutLink(a.name, a.input), primary: true }] : (a.input ? [{ label: "Copy input", kind: "copy", copy: a.input }] : []),
        note: apple(p) ? "Opens the Shortcuts app. It runs only if a shortcut with this exact name exists." : "Shortcuts runs on iPhone, iPad and Mac only." };
    }
    case "search": {
      return { title: "Search the web", line: a.query,
        buttons: [{ label: "Google", kind: "web", href: googleSearch(a.query), primary: true }, { label: "DuckDuckGo", kind: "web", href: duckSearch(a.query) }] };
    }
    case "link": {
      return { title: "Open link", line: a.title || host(a.url), detail: a.title ? host(a.url) : undefined,
        buttons: [{ label: "Open", kind: "web", href: a.url, primary: true }, { label: "Copy link", kind: "copy", copy: a.url }] };
    }
  }
}
