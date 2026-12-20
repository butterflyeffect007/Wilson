/**
 * Wilson's voice — ONE locked voice per session (Settings → "Wilson's voice"; default Edge Brian, Jenny's pick 2026-11-21).
 *
 *  - The locked voice speaks every piece of every reply. There is NO per-piece fallback to another voice:
 *    switching engines mid-reply is what made Wilson sound like several different people.
 *  - Every piece is spoken, in order. A piece that fails is retried on the SAME voice with a short backoff
 *    (the first piece is also "hedged": two identical requests, first one back wins). If it still can't be
 *    voiced, the rest of that reply stays text-only and a small "voice is down" note appears — no skipping
 *    ahead to later paragraphs.
 *  - Low lag: the first sentence is sent the moment it streams in; later pieces are prefetched in parallel
 *    while the current one plays. The ~92 MB on-device Kokoro model is never touched unless the locked voice
 *    is "On-device Puck".
 *
 * Voices (all male):
 *   edge-brian   Edge Brian (en-US-BrianMultilingualNeural) via the Wilson worker /tts/edge — free, no daily cap (default)
 *   edge-andrew  Edge Andrew (en-US-AndrewMultilingualNeural) via the same route — free, no daily cap. Also Brian's
 *                reliable backup: if Brian can't voice the FIRST piece of a reply, that whole reply is spoken by
 *                Andrew instead (decided before any audio plays, so a reply is still one voice start to finish).
 *   gemini       Gemini Fenrir via worker /tts/gemini-puck — free tier, daily limit
 *   aura-orion   Deepgram Aura-2 Orion via worker /tts — free tier, daily limit
 *   puck-device  On-device Kokoro (am_michael) — free/unlimited after a one-time ~92 MB download
 *
 * Playback: two primed HTMLAudioElements (A/B ping-pong, playsinline), unlocked by a silent clip inside the first tap.
 * Edge Andrew clips come from the worker as MP3 with a proper "Info" header plus an X-Audio-Duration header,
 * so iOS Safari gets the real length; the early-"ended" retry below is only a safety net now.
 * HTMLAudioElement is not muted by the iPhone ringer switch the way Web Audio is, and avoids
 * AudioContext "suspended"/"interrupted" states in home-screen PWAs. Web Audio is only used for
 * the orb's analyser on non-iOS browsers (audioBus.attachAudio bypasses it on iOS/Safari).
 */
import { attachAudio, detachAudio, getAudioContext, setSpeakingFlag, unlockAudioContext } from "./audioBus";
import { getToken } from "../accounts/store";
import { primeScreenAwake } from "./screenAwake";
import { ensurePuck, getPuckProgress, getPuckState, puckBlockedReason, puckCancel, puckSupported, puckSynth, subscribePuck, waitForPuck } from "./puckVoice";
import { createOrderedSpeaker, FatalVoiceError, firstSuccess, splitAtPauses, splitToLimit, takeChunks, withRetry } from "./voiceQueue";
import { unspokenTail } from "./continueReply";

/* ---- the locked voice (one per session; changed only from Settings) ---- */
export type VoiceId = "edge-brian" | "edge-andrew" | "gemini" | "aura-orion" | "puck-device";
export const VOICE_OPTIONS: { id: VoiceId; label: string; note: string }[] = [
  { id: "edge-brian", label: "Brian", note: "Relaxed, warm male voice · free, no daily limit (default)" },
  { id: "edge-andrew", label: "Andrew", note: "Soft, warm male voice · free, no daily limit (Brian's backup)" },
  { id: "gemini", label: "Fenrir", note: "Google Gemini male voice · free daily limit" },
  { id: "aura-orion", label: "Orion", note: "Deepgram male voice · free daily limit" },
  { id: "puck-device", label: "Puck (on this phone)", note: "Runs on your phone · one-time ~92 MB download, can be slow on older phones" },
];
const LOCK_KEY = "wilson-voice-lock";
const isVoiceId = (v: unknown): v is VoiceId => VOICE_OPTIONS.some((o) => o.id === v);
const DEFAULT_VOICE: VoiceId = "edge-brian";
/** One-time move of the old default (Andrew) to the new default (Brian). Runs once per device; picking
 *  Andrew again in Settings afterwards sticks. */
const DEFAULT_V2_KEY = "wilson-voice-default-v2";
let lockedVoice: VoiceId = (() => {
  try {
    let v = localStorage.getItem(LOCK_KEY);
    if (localStorage.getItem(DEFAULT_V2_KEY) !== "1") {
      if (v === "edge-andrew") { v = DEFAULT_VOICE; localStorage.setItem(LOCK_KEY, v); }
      localStorage.setItem(DEFAULT_V2_KEY, "1");
    }
    return isVoiceId(v) ? v : DEFAULT_VOICE;
  } catch { return DEFAULT_VOICE; }
})();
const lockListeners = new Set<(v: VoiceId) => void>();
/** If Brian couldn't start a reply, stay on Andrew for the rest of this session (until Settings change). */
let sessionVoice: VoiceId | null = null;
export function getLockedVoice(): VoiceId { return lockedVoice; }
export function voiceLabel(v: VoiceId = lockedVoice): string { return VOICE_OPTIONS.find((o) => o.id === v)?.label ?? v; }
export function subscribeLockedVoice(l: (v: VoiceId) => void) { lockListeners.add(l); return () => { lockListeners.delete(l); }; }
/**
 * Settings → pick Wilson's voice. Takes effect from the next reply (a reply already being spoken keeps its voice).
 * Call from a tap: picking on-device Puck starts its one-time download right away.
 */
export function setLockedVoice(v: VoiceId): void {
  if (!isVoiceId(v)) return;
  lockedVoice = v;
  sessionVoice = null;
  brianDownUntil = 0;
  try { localStorage.setItem(LOCK_KEY, v); } catch { /* private mode */ }
  dbg(`voice locked to ${voiceLabel(v)}`);
  if (status.state !== "idle") setStatus({ state: "ready", reason: undefined });
  if (v === "puck-device" && puckSupported()) ensurePuck(); // may flip the note to "preparing" (download progress)
  lockListeners.forEach((l) => l(v));
}
export function puckPickBlockedReason(): string { return puckSupported() ? "" : (puckBlockedReason() || "this device can't run the on-device voice"); }

/* ---- which voice is speaking (shown in Settings → Voice) ---- */
export type VoiceName = string;
export type VoicePlaying = { now: VoiceName; last: VoiceName; lastAt: number };
let playingVoice: VoicePlaying = (() => { try { const r = localStorage.getItem("wilson-voice-last"); if (r) return { now: "", ...JSON.parse(r) } as VoicePlaying; } catch { /* ignore */ } return { now: "", last: "", lastAt: 0 }; })();
const playingListeners = new Set<(v: VoicePlaying) => void>();
function setPlayingVoice(now: VoiceName) {
  if (now === playingVoice.now) return;
  playingVoice = now ? { now, last: now, lastAt: Date.now() } : { ...playingVoice, now: "" };
  if (now) try { localStorage.setItem("wilson-voice-last", JSON.stringify({ last: now, lastAt: playingVoice.lastAt })); } catch { /* ignore */ }
  playingListeners.forEach((l) => l(playingVoice));
}
export function getVoicePlaying() { return playingVoice; }
export function subscribeVoicePlaying(l: (v: VoicePlaying) => void) { playingListeners.add(l); return () => { playingListeners.delete(l); }; }

const SPEED = 1.1;
const PROXY = (((import.meta as any).env?.VITE_WILSON_PROXY_URL as string | undefined)?.trim() || "https://wilson-proxy.butterflyeffect007.workers.dev");
const SERVER_TTS_URL = PROXY + "/tts";
const GEMINI_TTS_URL = PROXY + "/tts/gemini-puck";
const EDGE_TTS_URL = PROXY + "/tts/edge";
/** Microsoft Edge neural voices (natural, no pitch changes). Brian is Jenny's pick; Andrew is the backup. */
const EDGE_VOICES = { "edge-brian": "en-US-BrianMultilingualNeural", "edge-andrew": "en-US-AndrewMultilingualNeural" } as const;
type EdgeVoiceId = keyof typeof EDGE_VOICES;
const isEdge = (v: VoiceId): v is EdgeVoiceId => v === "edge-brian" || v === "edge-andrew";
/** Legacy timestamp (no longer flips back mid-conversation; sessionVoice holds the backup). */
let brianDownUntil = 0;
const BRIAN_REST_MS = 10 * 60 * 1000;
const SILENT_MP3 = "data:audio/mpeg;base64,SUQzBAAAAAAAIlRTU0UAAAAOAAADTGF2ZjYxLjcuMTAzAAAAAAAAAAAAAAD/84TAAAAAAAAAAAAASW5mbwAAAA8AAAAFAAACoABtbW1tbW1tbW1tbW1tbW1tbW1tkpKSkpKSkpKSkpKSkpKSkpKSkpK2tra2tra2tra2tra2tra2tra2ttvb29vb29vb29vb29vb29vb29vb//////////////////////////8AAAAATGF2YzYxLjE5AAAAAAAAAAAAAAAAJARQAAAAAAAAAqC9P8vrAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/80TEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TEUwAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy7/80TEpgAAA0gAAAAAMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80TErAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80TErAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=";
let generation = 0;
let unlocked = false;
/** Two primed HTMLAudioElements (A/B ping-pong). Reusing one element without a proper reset is a
 *  well-known iOS Safari bug: later clips fire "ended" immediately or cut off mid-sentence. */
const EL_COUNT = 2;
const els: HTMLAudioElement[] = [];
const urlOf = new WeakMap<HTMLAudioElement, string>();
let playTurn = 0;
let finishCurrentClip: (() => void) | null = null;
/** iOS Safari pauses clips when the screen sleeps or the app is backgrounded. Kick the current clip to resume. */
let resumePlayback: (() => void) | null = null;
function watchForeground(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const kick = () => {
    if (typeof document !== "undefined" && document.hidden) return;
    void unlockAudioContext();
    resumePlayback?.();
  };
  document.addEventListener("visibilitychange", kick);
  window.addEventListener("pageshow", kick);
  window.addEventListener("focus", kick);
}
watchForeground();
/** In-flight voice requests of the current reply (aborted on stop so they don't hog connections). */
const inflightCtrls = new Set<AbortController>();

/* ---- tiny on-device debug log (shown in Settings → Voice test) ---- */
export type VoiceDebug = { lastEvent: string; lastError: string };
let debug: VoiceDebug = { lastEvent: "", lastError: "" };
const debugListeners = new Set<(d: VoiceDebug) => void>();
function dbg(ev: string, err?: unknown) {
  const t = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  debug = { lastEvent: `${t} ${ev}`, lastError: err !== undefined ? `${t} ${errText(err)}` : debug.lastError };
  if (err !== undefined) console.warn("[voice]", ev, err); else console.info("[voice]", ev);
  debugListeners.forEach((l) => l(debug));
}
function errText(e: unknown) { const x = e as { name?: string; message?: string }; return `${x?.name ?? "Error"}: ${x?.message ?? String(e)}`.slice(0, 160); }
export function getVoiceDebug() { return debug; }
export function subscribeVoiceDebug(l: (d: VoiceDebug) => void) { debugListeners.add(l); return () => { debugListeners.delete(l); }; }

function makeAudioEl(): HTMLAudioElement {
  const a = new Audio();
  a.setAttribute("playsinline", ""); a.setAttribute("webkit-playsinline", "");
  (a as any).playsInline = true;
  a.preload = "auto";
  a.muted = false;
  return a;
}
function audioEls(): HTMLAudioElement[] {
  while (els.length < EL_COUNT) els.push(makeAudioEl());
  return els;
}
function resetEl(a: HTMLAudioElement): void {
  try { a.pause(); } catch { /* ignore */ }
  try { a.currentTime = 0; } catch { /* ignore */ }
  const old = urlOf.get(a);
  if (old) { try { URL.revokeObjectURL(old); } catch { /* ignore */ } urlOf.delete(a); }
  try { a.removeAttribute("src"); a.src = ""; a.load(); } catch { /* ignore */ }
}
function assignSrc(a: HTMLAudioElement, blob: Blob): string {
  const old = urlOf.get(a);
  if (old) { try { URL.revokeObjectURL(old); } catch { /* ignore */ } }
  const u = URL.createObjectURL(blob);
  urlOf.set(a, u);
  a.src = u;
  try { a.load(); } catch { /* ignore */ }
  return u;
}
/** Exact clip length reported by the voice server (X-Audio-Duration), when known. */
const knownDur = new WeakMap<Blob, number>();
/** Edge Andrew is 24 kHz 48 kbps MP3 (~6 KB/s). Gemini/Puck are 24 kHz 16-bit mono WAV (~48 KB/s).
 *  Prefer the server's exact duration; otherwise estimate from the file size. Used to refuse to move on
 *  until enough audio has actually played (safety net for iOS firing "ended" early). */
function estimateSecs(blob: Blob): number {
  const k = knownDur.get(blob);
  if (k && isFinite(k) && k > 0) return Math.max(0.25, k);
  const t = (blob.type || "").toLowerCase();
  if (t.includes("wav") || t.includes("pcm")) return Math.max(0.25, (blob.size - 44) / 48000);
  return Math.max(0.25, blob.size / 6000);
}
function encodeWav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels, sr = buf.sampleRate, len = buf.length;
  const channels = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  const pcm = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) s += channels[c][i];
    s = Math.max(-1, Math.min(1, s / Math.max(1, ch)));
    pcm[i] = s < 0 ? (s * 0x8000) : (s * 0x7fff);
  }
  const out = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(out);
  const w = (o: number, str: string) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); w(8, "WAVE");
  w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, pcm.length * 2, true);
  new Uint8Array(out, 44).set(new Uint8Array(pcm.buffer));
  return new Blob([out], { type: "audio/wav" });
}
async function decodeToWav(blob: Blob): Promise<Blob | null> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return null;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    return encodeWav(audio);
  } catch (e) {
    dbg("mp3→wav decode failed", e);
    return null;
  }
}

export type SpeakResult = "success" | "skipped" | "error";
/** "unavailable": the locked voice is down for this reply (text stays); "preparing": on-device Puck downloading. */
export type VoiceStatus = { state: "idle" | "ready" | "resting" | "preparing" | "unavailable"; progress: number; reason?: string };
let status: VoiceStatus = { state: "idle", progress: 0 };
const statusListeners = new Set<(s: VoiceStatus) => void>();
function setStatus(s: Partial<VoiceStatus>) { status = { ...status, ...s }; statusListeners.forEach((l) => l(status)); }
export function getVoiceStatus() { return status; }
export function subscribeVoiceStatus(l: (s: VoiceStatus) => void) { statusListeners.add(l); return () => { statusListeners.delete(l); }; }

/**
 * Call SYNCHRONOUSLY inside a user gesture (tap send / mic / orb / Play). Plays a silent clip on the shared
 * audio element so iOS lets that element play later (after async fetches) without another tap.
 */
export function primePlayback(): void {
  // Create/resume Web Audio synchronously during the tap, before async TTS fetches.
  // Otherwise Chrome/Samsung browsers can leave the later MediaElementSource silent.
  void unlockAudioContext();
  primeScreenAwake(); // same tap lets the iOS Home Screen keep-awake fallback start later
  if (unlocked) return;
  // Unlock BOTH elements inside this tap — iOS will not let a later, never-primed Audio play() after an async fetch.
  let ok = false;
  for (const a of audioEls()) {
    try {
      a.muted = false;
      a.src = SILENT_MP3;
      const p = a.play();
      ok = true;
      if (p && typeof p.then === "function") p.then(() => {}, (e) => { dbg("unlock failed", e); });
    } catch (e) { dbg("unlock threw", e); }
  }
  unlocked = ok;
  if (ok) dbg("audio unlocked");
}

/* "Wilson is in the middle of a spoken reply" (from the first request until the last sentence ends, gaps included). */
let active = false;
const activeListeners = new Set<(a: boolean) => void>();
function setActive(a: boolean) { if (a !== active) { active = a; activeListeners.forEach((l) => l(a)); } }
export function isVoiceActive() { return active; }
export function subscribeVoiceActive(l: (a: boolean) => void) { activeListeners.add(l); return () => { activeListeners.delete(l); }; }

export function stopSpeaking(): void {
  generation++;
  puckCancel(generation);
  inflightCtrls.forEach((c) => { try { c.abort(); } catch { /* ignore */ } }); inflightCtrls.clear();
  finishCurrentClip?.(); finishCurrentClip = null;
  for (const a of els) {
    resetEl(a);
    detachAudio(a);
  }
  setSpeakingFlag(false);
  setPending(false);
  setActive(false);
  if (playingVoice.now) setPlayingVoice("");
  const e = endCurrent; endCurrent = null; e?.();
}

/** Play one audio blob on a primed element; resolves true when it has actually finished, false if playback itself failed. */
function playBlob(blob: Blob, my: number, attempt = 0, startAt = 0): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (my !== generation) return resolve(true);
    const a = audioEls()[playTurn % EL_COUNT];
    playTurn++;
    let settled = false;
    let stall: ReturnType<typeof setTimeout> | null = null;
    let resumeAttempts = 0;
    let playAttempts = 0;
    let started = false;
    let ignorePause = true; // ignore pause events caused by our own reset / src swap
    let maxTime = 0;
    const est = estimateSecs(blob);
    const exact = knownDur.has(blob);

    const cleanup = () => {
      a.removeEventListener("ended", onEnded);
      a.removeEventListener("error", onErr);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("playing", onPlaying);
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("canplay", onCanPlay);
      a.removeEventListener("loadedmetadata", onMetaSeek);
      a.removeEventListener("loadedmetadata", armStall);
      if (stall) clearTimeout(stall);
    };
    const settle = (ok: boolean | "early", resumeFrom = 0) => {
      if (settled) return; settled = true;
      cleanup();
      if (finishCurrentClip === done) finishCurrentClip = null;
      if (ok === "early") {
        void (async () => {
          if (my !== generation) return resolve(true);
          // Headerless Edge MP3s often "end" after a fraction of a second on iOS. Decode to WAV
          // (correct duration). If she already heard a stretch, resume from there — never replay
          // the same words from the top (that's the "he's repeating himself" voice bug).
          let next = blob;
          let nextStart = resumeFrom;
          if (!(blob.type || "").toLowerCase().includes("wav")) {
            const wav = await decodeToWav(blob);
            if (wav) { dbg(`continuing as wav (${(wav.size / 1024).toFixed(0)} KB) at ${nextStart.toFixed(2)}s`); if (knownDur.has(blob)) knownDur.set(wav, knownDur.get(blob)!); next = wav; }
            else if (nextStart > 0.25 || attempt >= 1) {
              dbg("already heard this piece and could not remux; moving on instead of repeating");
              return resolve(true);
            }
          }
          resolve(await playBlob(next, my, attempt + 1, nextStart));
        })();
        return;
      }
      if (resumePlayback) resumePlayback = null;
      resolve(ok);
    };
    const done = () => settle(true);
    const fail = (why: string) => { dbg("audio playback failed", why); settle(false); };
    const onErr = () => fail(a.error ? `MediaError code ${a.error.code} ${a.error.message ?? ""}` : "unknown media error");
    const onTime = () => { if (isFinite(a.currentTime) && a.currentTime > maxTime) maxTime = a.currentTime; };
    const onPlaying = () => {
      started = true; ignorePause = false;
      // If we meant to resume mid-clip, never let the element start over from 0.
      if (startAt > 0.05) {
        try { if (!isFinite(a.currentTime) || a.currentTime + 0.2 < startAt) a.currentTime = startAt; } catch { /* seek is best-effort */ }
      }
    };
    const onCanPlay = () => {
      if (settled || my !== generation || started) return;
      if (startAt > 0.05 && !(isFinite(a.duration) && a.duration > startAt)) return;
      seekIfNeeded();
      const p = a.play();
      if (p && typeof p.then === "function") p.catch((e) => dbg("canplay play() rejected", e));
    };
    const screenHidden = () => typeof document !== "undefined" && document.hidden;
    const resumeAfterPause = () => {
      if (settled || my !== generation || a.ended || !a.paused || ignorePause) return;
      // Don't treat a screen-lock / background pause as a failed sentence.
      if (resumeAttempts >= 20 && !screenHidden()) { fail("kept getting interrupted (resume retries exhausted)"); return; }
      const delay = screenHidden() ? 800 : Math.min(2000, 250 * (2 ** Math.min(resumeAttempts, 5)));
      resumeAttempts++;
      setTimeout(() => {
        if (settled || my !== generation || a.ended || !a.paused || ignorePause) return;
        void unlockAudioContext();
        a.play().catch((e) => { dbg("resume play() rejected", e); resumeAfterPause(); });
      }, delay);
    };
    const onPause = () => { if (settled || my !== generation || a.ended || ignorePause || !started) return; resumeAfterPause(); };
    const onEnded = () => {
      if (settled || my !== generation) return;
      const playedFor = Math.max(a.currentTime || 0, maxTime);
      // iOS Safari + Edge MP3: "ended" often fires after only a fraction of the clip. Remux/resume
      // so the rest is spoken, but do not restart a clip she already heard.
      const thresh = exact ? 0.92 : 0.85;
      if (attempt < 2 && playedFor + 0.4 < est * thresh) {
        // Never restart a clip from the beginning once any real audio has played.
        // Repeating the start of a sentence is the glitch Jenny is hearing.
        const heardSomething = playedFor > 0.3 || startAt > 0.2;
        const resume = heardSomething ? Math.max(startAt, playedFor - 0.08) : startAt;
        dbg(`clip ended early (${playedFor.toFixed(2)}s of ~${est.toFixed(1)}s), ${heardSomething ? "resuming at " + resume.toFixed(2) + "s" : "retrying from start"}`);
        settle("early", resume);
        return;
      }
      done();
    };
    const armStall = () => {
      if (stall) clearTimeout(stall);
      const reported = isFinite(a.duration) && a.duration > 0.2 ? a.duration : 0;
      // Trust the browser duration only when it roughly agrees with the byte-size estimate.
      const secs = exact ? est : reported && Math.abs(reported - est) / est < 0.5 ? Math.max(reported, est) : Math.max(est, reported);
      stall = setTimeout(() => {
        const playedFor = Math.max(a.currentTime || 0, maxTime);
        if (settled || my !== generation) return;
        // iOS often pauses (screen lock, control center, call mode) without ending the clip.
        // Wait and resume instead of cutting the sentence short.
        if ((a.paused && !a.ended) || screenHidden()) {
          dbg("clip paused or screen asleep, waiting to resume");
          resumeAfterPause();
          armStall();
          return;
        }
        if (playedFor + 0.4 < Math.max(est, secs) * 0.85 && attempt < 2) {
          const heardSomething = playedFor > 0.3 || startAt > 0.2;
          const resume = heardSomething ? Math.max(startAt, playedFor - 0.08) : startAt;
          dbg(`clip stalled (${playedFor.toFixed(2)}s of ~${est.toFixed(1)}s), ${heardSomething ? "resuming at " + resume.toFixed(2) + "s" : "retrying from start"}`);
          settle("early", resume);
        } else {
          dbg("clip never fired 'ended', moving on");
          done();
        }
      }, Math.max(0.5, secs - startAt) * 1000 + (exact ? 4000 : 8000));
    };
    finishCurrentClip = done;
    resumePlayback = () => {
      if (settled || my !== generation || a.ended || ignorePause) return;
      if (a.paused) { void unlockAudioContext(); a.play().catch((e) => { dbg("foreground play() rejected", e); resumeAfterPause(); }); }
    };
    const seekIfNeeded = () => {
      if (startAt > 0.05 && isFinite(a.duration) && a.duration > startAt) {
        try { if (Math.abs((a.currentTime || 0) - startAt) > 0.05) a.currentTime = startAt; } catch { /* seek is best-effort */ }
      }
    };
    const onMetaSeek = () => { seekIfNeeded(); if (startAt > 0.05 && !started && !settled) tryPlay(); };
    ignorePause = true;
    resetEl(a);
    assignSrc(a, blob);
    a.addEventListener("ended", onEnded);
    a.addEventListener("error", onErr);
    a.addEventListener("pause", onPause);
    a.addEventListener("playing", onPlaying);
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("canplay", onCanPlay);
    a.addEventListener("loadedmetadata", onMetaSeek);
    a.addEventListener("loadedmetadata", armStall);
    attachAudio(a);
    armStall();
    const tryPlay = () => {
      if (settled || my !== generation) return;
      // Don't start from 0 when we meant to resume mid-clip — wait for duration, then seek.
      if (startAt > 0.05 && !(isFinite(a.duration) && a.duration > startAt)) return;
      playAttempts++;
      seekIfNeeded();
      const p = a.play();
      if (p && typeof p.then === "function") p.then(() => { started = true; ignorePause = false; dbg(`playing ${(blob.size / 1024).toFixed(0)} KB`); }, (e) => {
        dbg("play() rejected", e);
        if (playAttempts < 4 && !settled && my === generation) setTimeout(tryPlay, Math.min(1600, 300 * (2 ** (playAttempts - 1))));
        else if (!settled) fail(`browser rejected audio playback: ${errText(e)}`);
      });
    };
    tryPlay();
  });
}

/** Strip markdown, emoji, tags, and any leading style/tone announcements so only clean words are spoken. */
export function toSpeakable(text: string): string {
  let s = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[*_#>~|<>{}\[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // Drop leading stage directions the model sometimes emits despite the system prompt
  s = s.replace(/^(?:say\s+)?in\s+a\s+(?:warm|relaxed|friendly|calm|gentle|steady|soft|bright|excited|neutral)(?:\s*,?\s*(?:warm|relaxed|friendly|calm|gentle|steady|soft|bright|excited|neutral))*\s+(?:voice|tone|way)\s*[,.:;\-–—]*\s*/i, "");
  s = s.replace(/^(?:\*\s*)?(?:in\s+a\s+)?(?:warm|relaxed|friendly|calm|gentle)\s+(?:voice|tone)\s*\*?\s*[,.:;\-–—]*\s*/i, "");
  return s.trim();
}

let pending = false;
const pendingListeners = new Set<(p: boolean) => void>();
function setPending(p: boolean) { if (p !== pending) { pending = p; pendingListeners.forEach((l) => l(p)); } }
/** True while voice audio has been requested but nothing is playing yet ("getting ready to speak"). */
export function subscribeVoicePending(l: (p: boolean) => void) { pendingListeners.add(l); return () => { pendingListeners.delete(l); }; }

/** Typing / opening: only on-device Puck needs warming, and only when it's the locked voice. */
export function warmVoice(): void { if (lockedVoice === "puck-device" && getPuckState() === "off" && puckSupported()) ensurePuck(); }

// On-device Puck download progress → the small "getting Wilson's voice ready" note (only when Puck is the locked voice).
subscribePuck(() => {
  if (lockedVoice !== "puck-device") return;
  const p = getPuckState();
  if (p === "loading") setStatus({ state: "preparing", progress: getPuckProgress() });
  else if (p === "ready" && status.state === "preparing") setStatus({ state: "ready", reason: undefined, progress: 100 });
  else if (p === "failed" && status.state === "preparing") setStatus({ state: "unavailable", reason: `Puck couldn't start on this phone${puckBlockedReason() ? `: ${puckBlockedReason()}` : ""}. Pick another voice in Settings` });
});

/* ---- client-side clip cache (IndexedDB) so replays don't spend the daily voice allowance ---- */
const IDB_NAME = "wilson-voice", IDB_STORE = "clips";
let idbP: Promise<IDBDatabase | null> | null = null;
/** Resolve to `fallback` if `p` hasn't settled in `ms` (iOS can leave IndexedDB / Cache Storage calls pending forever). */
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((res) => { const t = setTimeout(() => res(fallback), ms); p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(fallback); }); });
}
const IDB_OPEN_MS = 1500, IDB_GET_MS = 350; // a cache lookup must never be the reason Wilson is slow to start
function idb(): Promise<IDBDatabase | null> {
  if (!idbP) idbP = within(new Promise<IDBDatabase | null>((res) => {
    try {
      const r = indexedDB.open(IDB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(IDB_STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch { res(null); }
  }), IDB_OPEN_MS, null).then((db) => { if (!db) dbg("voice clip cache unavailable (skipped)"); return db; });
  return idbP;
}
// Open the cache early (cheap) so the first lookup doesn't pay the open cost.
try { if (typeof indexedDB !== "undefined") setTimeout(() => void idb(), 0); } catch { /* ignore */ }
async function clipKey(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("apollo|" + text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function cacheGet(key: string, type: string): Promise<Blob | null> {
  const db = await within(idb(), IDB_GET_MS, null); if (!db) return null;
  return within(new Promise<Blob | null>((res) => {
    try {
      const q = db.transaction(IDB_STORE).objectStore(IDB_STORE).get(key);
      q.onsuccess = () => res(q.result ? new Blob([q.result as ArrayBuffer], { type }) : null);
      q.onerror = () => res(null);
    } catch { res(null); }
  }), IDB_GET_MS, null);
}
async function cachePut(key: string, blob: Blob) {
  const db = await idb(); if (!db) return;
  try { const buf = await blob.arrayBuffer(); db.transaction(IDB_STORE, "readwrite").objectStore(IDB_STORE).put(buf, key); } catch { /* quota */ }
}

/* ---- daily-limit bookkeeping for the capped voices ---- */
const REST_KEY = "wilson-aura-resting-until";
let restingUntil = (() => { try { return Number(localStorage.getItem(REST_KEY)) || 0; } catch { return 0; } })();
function nextResetUtcMidnight() { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); }
function markResting() { restingUntil = nextResetUtcMidnight(); try { localStorage.setItem(REST_KEY, String(restingUntil)); } catch { /* ignore */ } }
export function isVoiceResting() { return Date.now() < restingUntil; }
const G_REST_KEY = "wilson-gpuck-resting-until";
let gRestUntil = (() => { try { return Number(localStorage.getItem(G_REST_KEY)) || 0; } catch { return 0; } })();
let gToday = 0;
export function geminiRestingUntil() { return gRestUntil > Date.now() ? gRestUntil : 0; }
export function geminiUsedToday() { return gToday; }

/* ---- one request to the locked voice (no fallbacks; retries live in synthPiece) ---- */
type Engine = { id: VoiceId; type: string; timeoutMs: number; timeoutFor?: (text: string) => number; once: (text: string, signal: AbortSignal) => Promise<Blob> };
async function post(url: string, body: unknown, signal: AbortSignal) {
  // The Worker only permits server voice for non-Architect accounts when the Architect enables it.
  // Send the signed-in session so Jenny can still use her Architect voice when that public flag is off.
  const token = getToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal });
}
/** Microsoft's free endpoint currently synthesizes at roughly real time per stream (the worker splits and
 *  parallelizes), so a long piece needs a length-scaled timeout instead of a flat 14 s that killed it. */
function edgeEngine(id: EdgeVoiceId, name: string): Engine {
  return {
    id, type: "audio/mpeg", timeoutMs: 25000, timeoutFor: (t) => Math.min(120000, 25000 + t.length * 120),
    async once(text, signal) {
      const res = await post(EDGE_TTS_URL, { text, voice: EDGE_VOICES[id] }, signal);
      if (res.status === 404) throw new FatalVoiceError(`${name} isn't on the voice server (404)`, "missing");
      if (res.status === 429) {
        // The worker's per-visitor voice cap: rest quietly (text keeps flowing) instead of hammering retries.
        let j: { code?: string; error?: string } = {}; try { j = await res.json(); } catch { /* ignore */ }
        if (j.code === "wilson_cap") throw new FatalVoiceError(j.error || "Wilson's voice is resting for a bit", "limit");
        throw new Error("edge tts busy (429)");
      }
      if (!res.ok) throw new Error("edge tts http " + res.status);
      // The server falls back to its default voice for names it doesn't know: never accept a different voice.
      const got = res.headers.get("X-Voice");
      if (got && got !== EDGE_VOICES[id]) throw new FatalVoiceError(`the voice server answered with ${got}, not ${name}`, "missing");
      const blob = await res.blob();
      if (blob.size < 500) throw new Error("edge tts empty audio");
      const out = new Blob([blob], { type: "audio/mpeg" });
      const d = Number(res.headers.get("X-Audio-Duration"));
      if (d > 0 && isFinite(d)) knownDur.set(out, d);
      return out;
    },
  };
}
const ENGINES: Record<Exclude<VoiceId, "puck-device">, Engine> = {
  "edge-brian": edgeEngine("edge-brian", "Brian"),
  "edge-andrew": edgeEngine("edge-andrew", "Andrew"),
  gemini: {
    id: "gemini", type: "audio/wav", timeoutMs: 15000,
    async once(text, signal) {
      if (geminiRestingUntil()) throw new FatalVoiceError(`Fenrir is resting until ${new Date(gRestUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} (daily free limit)`, "limit");
      const res = await post(GEMINI_TTS_URL, { text, voice: "Fenrir", voiceGender: "male" }, signal);
      if (res.status === 429) {
        let j: { daily?: boolean; until?: number } = {}; try { j = await res.json(); } catch { /* ignore */ }
        if (j.daily && j.until) { gRestUntil = j.until; try { localStorage.setItem(G_REST_KEY, String(j.until)); } catch { /* ignore */ } throw new FatalVoiceError("Fenrir's daily free limit is used up", "limit"); }
        throw new Error("Fenrir busy (429)"); // short rate limit: retry the same voice after a backoff
      }
      if (!res.ok) throw new Error("gemini tts http " + res.status);
      const blob = await res.blob();
      if (blob.size < 1000) throw new Error("gemini tts empty audio");
      const n = Number(res.headers.get("X-Voice-Today")); if (n) gToday = n;
      return blob.type ? blob : new Blob([blob], { type: "audio/wav" });
    },
  },
  "aura-orion": {
    id: "aura-orion", type: "audio/mpeg", timeoutMs: 15000,
    async once(text, signal) {
      if (isVoiceResting()) throw new FatalVoiceError("Orion's daily free limit is used up", "limit");
      const res = await post(SERVER_TTS_URL, { text, speed: SPEED, voice: "aura-2-orion-en", voiceGender: "male" }, signal);
      if (res.status === 503) throw new FatalVoiceError("Orion isn't configured on the voice server (503)", "missing");
      if (res.status === 429) { markResting(); throw new FatalVoiceError("Orion's daily free limit is used up", "limit"); }
      if (!res.ok) throw new Error("tts http " + res.status);
      const blob = await res.blob();
      if (blob.size < 100) throw new Error("tts empty audio");
      return blob.type ? blob : new Blob([blob], { type: "audio/mpeg" });
    },
  },
};

/** One request with its own timeout; aborted if the reply is stopped. */
async function requestOnce(e: Engine, text: string, my: number): Promise<Blob> {
  if (my !== generation) throw new Error("stopped");
  const ctrl = new AbortController(); inflightCtrls.add(ctrl);
  const ms = e.timeoutFor ? e.timeoutFor(text) : e.timeoutMs;
  const to = setTimeout(() => ctrl.abort(), ms);
  const t0 = Date.now();
  try {
    const b = await e.once(text, ctrl.signal);
    dbg(`${voiceLabel(e.id)} ${(b.size / 1024).toFixed(0)} KB in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return b;
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw new Error(my !== generation ? "stopped" : `${voiceLabel(e.id)} timed out after ${Math.round(ms / 1000)}s`);
    throw err;
  } finally { clearTimeout(to); inflightCtrls.delete(ctrl); }
}

/** Retry policy: same voice, short backoff, bounded overall so a dead voice is reported instead of hanging. */
const RETRY = { attempts: 6, backoffMs: [400, 1000, 2000, 3500, 5000], deadlineMs: 120000 };
/** Brian's first piece gets a shorter budget so a Brian outage hands the reply to Andrew quickly. */
const BRIAN_FIRST_TRY = { attempts: 2, backoffMs: [500], deadlineMs: 25000 };

/** Voice one piece with the locked voice. Throws only after the same voice failed every retry. */
async function synthPiece(voice: VoiceId, text: string, index: number, my: number, speed: number, gaveUp: () => boolean, retry: typeof RETRY = RETRY): Promise<Blob> {
  const stopped = () => my !== generation || gaveUp();
  if (voice === "puck-device") {
    return withRetry(async () => {
      if (getPuckState() === "off") ensurePuck();
      const ok = getPuckState() === "ready" || await waitForPuck(index === 0 ? 120000 : 60000);
      if (stopped()) throw new Error("stopped");
      if (!ok) throw new FatalVoiceError(`Puck couldn't start on this phone${puckBlockedReason() ? `: ${puckBlockedReason()}` : ""}`, "missing");
      const b = await puckSynth(text, speed, my, "am_michael");
      if (!b) throw new Error("Puck couldn't voice this piece");
      return b;
    }, { attempts: 3, backoffMs: [300, 1000], stopped, onRetry: (a, e) => dbg(`Puck retry ${a}`, e) });
  }
  const e = ENGINES[voice];
  const keyP = clipKey(`${voice}|${isEdge(voice) ? EDGE_VOICES[voice] : ""}|${text}`).catch(() => "");
  const request = (attempt: number) => {
    // Edge is uncapped: hedge the first piece and every retry with two identical requests (first back wins),
    // which cuts both the long first-byte waits and the intermittent "closed without audio" failures.
    if (isEdge(voice) && (index === 0 || attempt > 0)) return firstSuccess([requestOnce(e, text, my), requestOnce(e, text, my)]);
    return requestOnce(e, text, my);
  };
  const net = () => withRetry(request, { ...retry, stopped, onRetry: (a, err) => dbg(`${voiceLabel(voice)} retry ${a} for piece ${index + 1}`, err) });

  // First piece: start the TTS request immediately. A cache lookup must never delay the first words
  // (IndexedDB can take up to 350 ms on a miss). A cache hit can still win if it comes back first.
  if (index === 0) {
    const netP = net();
    const key = await keyP;
    const hitP = key ? cacheGet(key, e.type) : Promise.resolve(null);
    const winner = await new Promise<{ hit?: Blob; net?: Blob }>((resolve, reject) => {
      let cacheDone = !key;
      let netErr: unknown;
      hitP.then((h) => {
        if (h) resolve({ hit: h });
        else { cacheDone = true; if (netErr !== undefined) reject(netErr); }
      }, () => { cacheDone = true; if (netErr !== undefined) reject(netErr); });
      netP.then((b) => resolve({ net: b }), (err) => { netErr = err; if (cacheDone) reject(err); });
    });
    if (winner.hit) { dbg(`${voiceLabel(voice)} clip from device cache`); return winner.hit; }
    const b = winner.net ?? await netP;
    if (key) void cachePut(key, b);
    return b;
  }

  const key = await keyP;
  if (key) { const hit = await cacheGet(key, e.type); if (hit) { dbg(`${voiceLabel(voice)} clip from device cache`); return hit; } }
  const b = await net();
  if (key) void cachePut(key, b);
  return b;
}

/* ---------------- streaming voice ---------------- */
/** Pieces grow as the reply goes on (fewer requests): first = one sentence, 2nd ~140 chars, then ~260. */
const pieceTarget = (idx: number) => (idx === 0 ? 1 : idx === 1 ? 140 : 260);
const PIECE_MAX = 300;
const CONCURRENCY = 3; // pieces being voiced at once while one plays

export type SpeechStream = { push: (textSoFar: string) => void; finish: (finalText: string) => void };
export type StreamHooks = { onStart?: () => void; onEnd?: () => void; beforeStart?: () => Promise<void> | void };
let endCurrent: (() => void) | null = null;

/**
 * Start speaking a reply while it is still streaming. Call push() with the full displayed text so far,
 * then finish() with the final text. Every piece uses the voice locked when the reply started.
 */
export function startSpeechStream(speed: number = SPEED, hooks: StreamHooks = {}): SpeechStream {
  stopSpeaking();
  const my = generation;
  const picked = lockedVoice;
  // One voice for this whole reply, and for the rest of the conversation if we had to use Andrew.
  // If Brian can't voice the first piece, Andrew speaks the WHOLE reply (decided before any audio
  // plays) and stays locked for later replies until she changes Settings.
  let voice: VoiceId = sessionVoice ?? (picked === "edge-brian" && Date.now() < brianDownUntil ? "edge-andrew" : picked);
  let label = voiceLabel(voice);
  let decide: (v: VoiceId) => void = () => {};
  const decided: Promise<VoiceId> = voice === "edge-brian" ? new Promise((r) => { decide = r; }) : Promise.resolve(voice);
  const synthFor = async (t: string, i: number): Promise<Blob> => {
    if (voice !== "edge-brian") return synthPiece(voice, t, i, my, speed, () => gaveUp);
    if (i > 0) { const v = await decided; return synthPiece(v, t, i, my, speed, () => gaveUp); }
    try {
      const b = await synthPiece("edge-brian", t, 0, my, speed, () => gaveUp, BRIAN_FIRST_TRY);
      decide("edge-brian");
      return b;
    } catch (err) {
      if (my !== generation || String((err as Error)?.message) === "stopped") { decide("edge-brian"); throw err; }
      sessionVoice = "edge-andrew";
      brianDownUntil = Date.now() + BRIAN_REST_MS;
      dbg("Brian couldn't start this reply; Andrew speaks this reply and the rest of the conversation", err);
      voice = "edge-andrew"; label = voiceLabel(voice);
      decide("edge-andrew");
      return synthPiece("edge-andrew", t, 0, my, speed, () => gaveUp);
    }
  };
  let ended = false;
  const end = () => { if (!ended) { ended = true; if (endCurrent === end) { endCurrent = null; setActive(false); } setPending(false); if (playingVoice.now) setPlayingVoice(""); hooks.onEnd?.(); } };
  endCurrent = end;
  let offset = 0, buffer = "", sentFirst = false, done = false, fullText = "";
  let dispatched = 0, gaveUp = false;
  dbg(`voice locked for this reply: ${label}`);

  const speaker = createOrderedSpeaker<Blob>({
    concurrency: CONCURRENCY,
    lookahead: 5,
    stopped: () => my !== generation,
    synth: synthFor,
    play: (b) => playBlob(b, my),
    beforeFirstPlay: hooks.beforeStart,
    onFirstPlay: () => {
      setPending(false);
      hooks.onStart?.();
      if (status.state !== "preparing" || voice !== "puck-device") setStatus({ state: "ready", reason: undefined });
    },
    onPlay: () => { setPlayingVoice(label); maybeFlush(); },
    onSkip: (i, err) => {
      dbg(`${label} skipped piece ${i + 1} of ${speaker.queued} and will keep going`, err);
    },
    onDown: (i, err) => {
      gaveUp = true; // daily limit / missing endpoint: stop the rest of this reply
      const msg = String((err as Error)?.message || err);
      const resting = err instanceof FatalVoiceError && err.kind === "limit";
      dbg(`${label} is down at piece ${i + 1} of ${speaker.queued}; rest of this reply stays text`, err);
      setStatus({ state: resting ? "resting" : "unavailable", reason: `${label}: ${msg}${i > 0 ? ". He stopped partway; the rest is in the text" : ""}` });
    },
    onEnd: () => end(),
  });

  let spoken = "";
  const dispatch = (text: string) => {
    const t = toSpeakable(text);
    if (!t) return;
    // On-device Puck is faster on short pieces; cloud voices get whole sentences (fewer requests, natural prosody)
    // but are capped (~480 chars) so one slow request can't hold up the rest of the reply.
    const pieces = voice === "puck-device" ? splitAtPauses(t, dispatched === 0) : splitToLimit(t);
    for (const p of pieces) {
      speaker.push(p);
      dispatched++;
      spoken = spoken ? spoken + " " + p : p;
    }
  };
  /* Gather sentences into bigger pieces, but never let the speaker run dry: when nothing is queued behind
     the piece now playing, send what we have (at least ~40 chars). */
  const starving = () => speaker.played > 0 && speaker.backlog() <= 1;
  const flush = (force: boolean) => {
    if (buffer && (force || buffer.length >= pieceTarget(dispatched) || (starving() && buffer.length >= 40))) { dispatch(buffer); buffer = ""; }
  };
  function maybeFlush() { if (!done && buffer) flush(false); }

  const feed = (text: string, final: boolean) => {
    if (my !== generation) return;
    const { parts, next } = takeChunks(text, offset, final, !sentFirst);
    offset = next;
    for (const p of parts) {
      if (!sentFirst) { sentFirst = true; dispatch(p); continue; } // first sentence → speak immediately
      if (buffer && buffer.length + 1 + p.length > Math.min(PIECE_MAX, Math.max(pieceTarget(dispatched), 140))) { dispatch(buffer); buffer = p; }
      else buffer = buffer ? buffer + " " + p : p;
    }
    flush(final);
  };

  setPending(true);
  setActive(true);
  if (voice === "puck-device" && getPuckState() !== "ready") setStatus({ state: "preparing", progress: getPuckProgress() });
  return {
    push: (t) => { fullText = t; feed(t, false); },
    finish: (t) => {
      if (my !== generation || done) return;
      done = true;
      // Final text may differ from streamed text (tags stripped). Compare against
      // words already queued, not the leftover buffer (the buffer has not been
      // spoken yet). Queue only the unspoken tail — never the opening again.
      // If we cannot sync, fall back to the leftover buffer so the ending is
      // not dropped; still never restart from the top.
      const speakableFinal = toSpeakable(t);
      const leftover = buffer;
      buffer = "";
      const rest = unspokenTail(spoken, speakableFinal);
      if (rest) dispatch(rest);
      else if (leftover) dispatch(leftover);
      else if (speakableFinal && !spoken) dispatch(speakableFinal);
      fullText = t;
      speaker.finish();
    },
  };
}

/** Settings → "Voice test": call from a tap. */
export function voiceTest(): void {
  dbg(`voice test tapped (${voiceLabel()})`);
  speakMessage("Hi Jenny, it's Wilson. If you can hear me, my voice is working!");
}

/** Speak one finished message with Wilson's voice (sentence-chunked). Works regardless of the auto-voice setting. */
export function speakMessage(text: string, speed: number = SPEED, hooks: StreamHooks = {}): void {
  primePlayback();
  startSpeechStream(speed, hooks).finish(text);
}

/** Speak a full text with Wilson's voice. Resolves when playback ends (or the voice failed: silent). */
export function speak(text: string, speed: number = SPEED): Promise<SpeakResult> {
  return new Promise((resolve) => {
    let started = false;
    startSpeechStream(speed, { onStart: () => { started = true; }, onEnd: () => resolve(started ? "success" : "skipped") }).finish(text);
  });
}
