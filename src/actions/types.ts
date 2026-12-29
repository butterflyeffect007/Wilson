/**
 * One-tap action cards. Wilson proposes an action; the app shows a card; NOTHING runs until she taps.
 * Every field is plain text. Links are built from these fields by links.ts, never taken raw from the model
 * (the one exception is `link.url`, which must be http(s)).
 */
export type TravelMode = "drive" | "walk" | "transit";

export type CardAction =
  | { type: "directions"; to: string; mode?: TravelMode }
  | { type: "place"; query: string }
  | { type: "email"; to?: string; subject?: string; body?: string }
  | { type: "calendar"; title: string; start: string; end?: string; location?: string; notes?: string; alertMinutes?: number }
  | { type: "text"; to?: string; phone?: string; body?: string }
  | { type: "call"; to?: string; phone?: string }
  | { type: "shortcut"; name: string; input?: string }
  | { type: "search"; query: string }
  | { type: "link"; url: string; title?: string };

export type CardActionType = CardAction["type"];

export const CARD_ACTION_TYPES: CardActionType[] = ["directions", "place", "email", "calendar", "text", "call", "shortcut", "search", "link"];

/** At most this many cards under one reply. */
export const MAX_CARDS = 3;
