import { useState, useRef, useEffect, useCallback } from "react";
import { Markdown } from "./components/Markdown";
import ActionCards from "./actions/ActionCards";
import { collectActions, actionsOnlyReply } from "./actions/parse";
import { copyText } from "./lib/clipboard";
import { ErrorBoundary } from "./components/ErrorBoundary";
import InstallCard, { isInstalled } from "./components/InstallCard";
import { AdminPanel } from "./components/AdminPanel";
import { cachedIsAdmin, verifyAdmin, nightlyOptIn, setNightlyOptIn, syncLoops, fetchUnseenNote, markNoteSeen } from "./lib/admin";
import { emitRipple } from "./lib/listeningBus";
import { useDebouncedSave } from "./lib/useDebouncedSave";
import { wakeSupport, startWake, stopWake, pauseWake } from "./lib/wakeWord";
import { useWilsonAudio } from "./hooks/useWilsonAudio";
import { enablePush, disablePush, pushEnabled, pushSupported, isIOS, isStandalone, startReminderSync } from "./lib/push";
import { loadStateOfYou, recordUserTurn, recordVibe, buildStateOfYouContext, maybeRefreshStateOfYou, editStateSummary, clearStateOfYou, localSignals, type StateOfYou } from "./lib/stateOfYou";
import { subscribeSaving } from "./lib/saveBus";
import { downloadChatExport } from "./lib/chatExport";
import { loadQuietMemory, buildQuietMemoryContext, deleteQuietItem, clearQuietMemory, exportQuietMemory, pullArchitectMemory, type QuietMemory } from "./lib/quietMemory";
import { CONTEXT_WINDOW, buildThreadRecap, needsVoiceDiagnostics } from "./lib/threadRecap";
import { startMemoryPackSync, pullMemoryPack, pushMemoryPack } from "./accounts/memorySync";
import { motion, AnimatePresence } from "framer-motion";
import {
  Settings as SettingsIcon, Sun, Moon, ChevronDown, MoreHorizontal,
  Send, Sparkles, Loader2, Mic, Check, Menu, Plus, Trash2, X,
  Square, Copy, Play, RotateCcw, Volume2, VolumeX, Share2, Send as SendIcon, StickyNote, Bell,
  Search as SearchIcon, Gift, ChevronUp, MessageSquareWarning, Download, AudioLines, Pencil,
} from "lucide-react";
import WilsonOrb from "./components/WilsonOrb";
import TalkCall from "./components/TalkCall";
import type { CallSend } from "./hooks/useTalkCall";
import GematriaObservatory from "./components/GematriaObservatory";
import WilsonTerminal from "./terminal/WilsonTerminal";
import { canOpenTerminal, openTerminalHash, terminalHashOpen } from "./terminal/access";
import { isSelfFixIntent, isOpenTerminalOnly, stashSelfFixRequest, SELF_FIX_HANDOFF, TERMINAL_OPENED } from "./terminal/selfFixIntent";
import { isShellIntent, stashShellGoal, SHELL_HANDOFF } from "./terminal/shellIntent";
import Backdrop from "./components/Backdrop";
import { OpenRouterAdapter, OpenRouterError } from "./intelligence/OpenRouterAdapter";
import type { ModelRequest } from "./intelligence";
import { runToolLoop } from "./omni/oracle";
import { generateWithActiveBrain, loadedPack } from "./omni/engine";
import { linksIn } from "./intelligence/tools";
import { DEFAULT_WILSON_POLICY, getPreferredEngine } from "./core/wilson/WilsonPolicy";
import { composeRequest } from "./core/wilson/WilsonCore";
import { shouldContinue, trimContinuationOverlap, continueAddedNothing, MAX_CONTINUES, CONTINUE_HOLD_CHARS } from "./lib/continueReply";
import { isArchitectReservedName, resolveCompanionName } from "./core/wilson/WilsonIdentity";
import { loadLessons, addLesson, deleteLesson, detectLesson, extractFacts, shouldSuggest, type Lesson } from "./core/wilson/WilsonLearning";
import { shareChat } from "./lib/shareChat";
import { APP_VERSION } from "./lib/beta";
import { AccountsLayer, useAccountRoute, closeLayer } from "./accounts/AccountsLayer";
import { CASH_APP_URL } from "./accounts/ui";
import { api, type Flags, type Banner, type AcctUser } from "./accounts/api";
import { getToken, getUser, subscribeAccount, updateUser, clearSession } from "./accounts/store";
import { applyRemote, pullRemote, pushChanges, noteDeleted, acknowledgeRemoteMerge, discardPendingRemoteMerge } from "./accounts/sync";
import { shareApp, syncStars, starsSeen, markStarsSeen, creditReferral } from "./lib/ref";
import Organizer, { type OrgTab } from "./components/Organizer";
import { detectAction, runAction, checkDue, dueNow } from "./lib/organizer";
import FeedbackSheet, { type FeedbackTarget } from "./components/FeedbackSheet";
import { IntelligenceRouter } from "./intelligence/IntelligenceRouter";
import {
  loadThreads, saveThreads, loadActiveThreadId, saveActiveThreadId,
  loadProfile, saveProfile, loadSettings, saveSettings,
  buildMemoryContext, parseAndStripTags, stripTagsForDisplay, EMPTY_REPLY_FALLBACK, makeTitle, newId,
  type StoredThread, type StoredMessage, type WilsonVibe, type WilsonSettings,
} from "./memory/LocalMemory";
import { maybeApplyAutoTitle } from "./lib/autoTitle";
import PuckStatus from "./components/PuckStatus";
import VoicePicker from "./components/VoicePicker";
import { getPuckState, getPuckFail, getPuckStage, getPuckDevice } from "./lib/puckVoice";
import { startSpeechStream, speakMessage, voiceTest, subscribeVoiceDebug, getVoiceDebug, type VoiceDebug, warmVoice, stopSpeaking, primePlayback, subscribeVoiceStatus, getVoiceStatus, type VoiceStatus, isVoiceActive, subscribeVoiceActive, getLockedVoice, voiceLabel } from "./lib/kokoroTTS";
import { useSpeechToText } from "./hooks/useSpeechToText";
import { startScreenAwake } from "./lib/screenAwake";
import { startCapture, stopCapture, embedSpeaker } from "./lib/voiceCapture";
import { identify, loadProfiles, saveProfiles, renameProfile, mergeProfiles, splitLast, DEFAULT_THRESHOLD, type SpeakerProfile } from "./lib/speakerMatch";
import { searchMemories, upsertMemory, listMemories, clearMemories, deleteMemory, summarizeExchange, type MemoryItem } from "./lib/longMemory";
import { archiveConversationThreads, archiveConversationTombstones, archiveRemoteConversationChanges, loadConversationArchive } from "./lib/conversationArchive";
import { analyzeProsody, classify, EMOTION_CONFIDENCE_MIN, EMOTION_GUIDANCE, EMOTION_TTS_SPEED, type EmotionTag } from "./lib/emotion";

/** The URL query at page load, before ?open= / ?beta handlers strip it. */
const INITIAL_SEARCH = typeof location !== "undefined" ? location.search : "";
/* Remember for this tab, so a one-time reload (e.g. cross-origin isolation) after the query is stripped still skips the landing page. */
const SKIP_HOME = (() => { try { if (/[?&](beta|open)(=|&|$)/.test(INITIAL_SEARCH)) sessionStorage.setItem("wilson_skip_home", "1"); return !!sessionStorage.getItem("wilson_skip_home"); } catch { return false; } })();
export const WILSON_PROXY_URL: string =
  ((import.meta.env.VITE_WILSON_PROXY_URL as string | undefined)?.trim()) ||
  "https://wilson-proxy.butterflyeffect007.workers.dev";

/** Remove trailing Sources/Source lines and bare URLs so they are never spoken. */
function stripSourcesForSpeech(text: string): string {
  return text
    .replace(/\n+\s*(Sources?|Source)\s*:\s*[^\n]*/gi, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+$/g, "")
    .trim();
}

const MAX_RETRIES = 2;

/* ---------- greetings (logic from wilsonaibro Index.tsx @ 1816d92) ---------- */
function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
function getThreadGreeting(displayName: string, isReturning: boolean): string {
  const name = displayName ? ` ${displayName}` : "";
  if (!isReturning) return `Hey${name} — I'm **Wilson**. Ask me anything. ✨`;
  return pickRandom([
    `Hey${name}. What's on your mind?`,
    `Welcome back${name}. What are we tackling?`,
    `Good to see you${name}. Where do we start?`,
    `Hey${name} — back for more? Hit me.`,
    `Yo${name}. What do you need?`,
    `${name ? name.trim() + "!" : "Hey!"} What's up?`,
  ]);
}


function friendlyError(err: unknown): { text: string; retryable: boolean } {
  const status = err instanceof OpenRouterError ? err.status : 0;
  // Daily usage cap from the worker: say it plainly, and don't offer an instant retry that would just bounce.
  if (err instanceof OpenRouterError && err.code === "wilson_cap") return { text: `*${err.friendly || "We've talked a lot today, so I'm taking a short breather. Try me again in a little while."}*`, retryable: false };
  if (status === 413) return { text: `*${err instanceof OpenRouterError && err.friendly ? err.friendly : "That request is too large for Wilson's chat gateway. Shorten it and try again."}*`, retryable: false };
  if (status === 429) return { text: "*Whew, lots of people talking at once. Give me a second and ask again.*", retryable: true };
  return { text: "*My brain's a little busy right now. Try again in a moment.*", retryable: true };
}

const TACHO_VISION = "the tacho climbs past 9,000 RPMs as the browser version stabilizes into unshakeable, native-grade code at the waterfront";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function App() {
  const [acctUser, setAcctUser] = useState<AcctUser | null>(() => getUser());
  const [accountAuthReady, setAccountAuthReady] = useState(() => !getToken());
  const [archiveOwnerReady, setArchiveOwnerReady] = useState<string | null>(() => getUser()?.id ? null : "device");
  const [showGematria, setShowGematria] = useState(false);
  const [showTerminal, setShowTerminal] = useState(() => terminalHashOpen());
  useEffect(() => {
    const sync = () => { setShowTerminal(terminalHashOpen()); }
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const [threads, setThreads] = useState<StoredThread[]>(() => loadThreads(acctUser?.id ?? undefined));
  const [activeId, setActiveId] = useState<string | null>(() => {
    const saved = loadActiveThreadId(acctUser?.id ?? undefined);
    return saved && loadThreads(acctUser?.id ?? undefined).some((t) => t.id === saved) ? saved : null;
  });
  const [input, setInput] = useState(() => { try { return localStorage.getItem("wilson_draft") || ""; } catch { return ""; } });
  useDebouncedSave(input, (v) => { try { if (v) localStorage.setItem("wilson_draft", v); else localStorage.removeItem("wilson_draft"); } catch { /* full */ } });
  const [saving, setSaving] = useState(false);
  useEffect(() => subscribeSaving(setSaving), []);
  const [globalWarn, setGlobalWarn] = useState<string | null>(null);
  useEffect(() => {
    const onRej = (e: PromiseRejectionEvent) => {
      if ((e.reason as { name?: string })?.name === "AbortError") return;
      console.warn("[unhandled]", e.reason);
      setGlobalWarn("Something didn't go through — Wilson's still here. Try that again.");
      setTimeout(() => setGlobalWarn(null), 6000);
    };
    const onErr = (e: ErrorEvent) => { if (!e.message || /ResizeObserver/.test(e.message)) return; console.warn("[error]", e.message); };
    const onOff = () => setGlobalWarn("You're offline — your chat and draft are saved on this device.");
    const onOn = () => setGlobalWarn(null);
    window.addEventListener("unhandledrejection", onRej);
    window.addEventListener("error", onErr);
    window.addEventListener("offline", onOff);
    window.addEventListener("online", onOn);
    return () => { window.removeEventListener("unhandledrejection", onRej); window.removeEventListener("error", onErr); window.removeEventListener("offline", onOff); window.removeEventListener("online", onOn); };
  }, []);
  const [isAdmin, setIsAdmin] = useState<boolean>(() => cachedIsAdmin());
  const [showAdmin, setShowAdmin] = useState(false);
  useEffect(() => { if (cachedIsAdmin()) void verifyAdmin().then((ok) => { if (ok !== null) setIsAdmin(ok); }); }, []);
  const anchorTurnRef = useRef(0);
  const wakeSpeakRef = useRef(false);
  /* "Talk with Wilson" call mode (separate from the dictation mic) */
  const [callOpen, setCallOpen] = useState(false);
  const callMicRef = useRef<Promise<boolean> | null>(null);
  const callModeRef = useRef(false);
  const callHooksRef = useRef<{ onStart: () => void; beforeStart?: () => Promise<void> | void } | null>(null);
  const callReplyRef = useRef("");
  const [soy, setSoy] = useState<StateOfYou>(() => loadStateOfYou());
  const [soyOpen, setSoyOpen] = useState(false);
  const [nightly, setNightly] = useState(() => nightlyOptIn());
  const [awayNote, setAwayNote] = useState<{ text: string; ts: string } | null>(null);
  const [pushOn, setPushOn] = useState(() => { try { return pushEnabled(); } catch { return false; } });
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  useEffect(() => startReminderSync(), []);
  useEffect(() => { if (!navigator.onLine) setGlobalWarn("You're offline — your chats and notes are right here. Wilson will answer once you're back online."); }, []);
  /* Notification taps: ?open=note | ?open=reminders (cold start) or a message from the service worker (warm). */
  useEffect(() => {
    const handle = (href: string) => {
      const open = new URL(href, location.href).searchParams.get("open");
      if (open === "reminders") { setOrgTab("reminders"); setDueBanner([]); }
      if (open === "admin" && cachedIsAdmin()) setShowAdmin(true);
      if (open === "note") void fetchUnseenNote().then((n) => n && setAwayNote(n));
    };
    if (/[?&]open=/.test(location.search)) { handle(location.href); const u = new URL(location.href); u.searchParams.delete("open"); history.replaceState(null, "", u.pathname + u.search + u.hash); }
    const onMsg = (e: MessageEvent) => { if (e.data?.type === "wilson-open") handle(e.data.url); };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, []);
  useEffect(() => {
    const f = (e: Event) => void syncLoops((e as CustomEvent<string>).detail);
    window.addEventListener("wilson-state-refreshed", f);
    return () => window.removeEventListener("wilson-state-refreshed", f);
  }, []);
  useEffect(() => {
    if (!isAdmin || !nightly) return;
    let active = true;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void fetchUnseenNote().then((note) => { if (active && note) setAwayNote(note); });
    };
    const initial = window.setTimeout(refresh, 1200);
    const interval = window.setInterval(refresh, 5 * 60 * 1000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isAdmin, nightly]);
  const [soyDraft, setSoyDraft] = useState<string | null>(null);
  const [qmem, setQmem] = useState<QuietMemory>(() => loadQuietMemory());
  const [qmemOpen, setQmemOpen] = useState(false);
  useEffect(() => { const f = () => setQmem(loadQuietMemory()); window.addEventListener("wilson-quiet-memory", f); return () => window.removeEventListener("wilson-quiet-memory", f); }, []);
  useEffect(() => { startMemoryPackSync(); }, []);
  useEffect(() => { if (isAdmin) void pullArchitectMemory(); }, [isAdmin]);
  useEffect(() => { const f = () => setSoy(loadStateOfYou()); window.addEventListener("wilson-state-of-you", f); return () => window.removeEventListener("wilson-state-of-you", f); }, []);
  const [playMsg, setPlayMsg] = useState<{ id: string; phase: "loading" | "playing" } | null>(null);
  const toggleMessageVoice = (msg: StoredMessage) => {
    if (playMsg?.id === msg.id) { stopSpeaking(); setPlayMsg(null); return; }
    setPlayMsg({ id: msg.id, phase: "loading" });
    speakMessage(stripSourcesForSpeech(msg.content), EMOTION_TTS_SPEED[voiceCtxRef.current.emotion ?? "neutral"], {
      onStart: () => setPlayMsg((p) => (p?.id === msg.id ? { id: msg.id, phase: "playing" } : p)),
      onEnd: () => setPlayMsg((p) => (p?.id === msg.id ? null : p)),
    });
  };
  const [thinking, setThinking] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [vibe, setVibe] = useState<WilsonVibe>(() => loadProfile().vibe);
  useEffect(() => {
    const V: Record<WilsonVibe, [number, string, string]> = {
      neutral: [1, "9s", "6.5s"], excited: [1.22, "6s", "4.8s"], calm: [0.9, "12s", "8s"], tired: [0.78, "13s", "9s"], dreaming: [1.1, "10.5s", "7.5s"],
    };
    const [sat, breathe, float] = V[vibe] ?? V.neutral;
    const r = document.documentElement.style;
    r.setProperty("--vibe-sat", String(sat)); r.setProperty("--vibe-breathe", breathe); r.setProperty("--vibe-float", float);
  }, [vibe]);
  const [settings, setSettings] = useState<WilsonSettings>(() => loadSettings());
  const [voiceProfiles, setVoiceProfiles] = useState<SpeakerProfile[]>(() => loadProfiles());
  const [speaker, setSpeaker] = useState<{ id: string; lowConfidence: boolean; isNew: boolean } | null>(null);
  const [heard, setHeard] = useState<{ tag: EmotionTag; confidence: number } | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const voiceCtxRef = useRef<{ name: string; emotion: EmotionTag | null; id: string }>({ name: "", emotion: null, id: "default" });
  const [memories, setMemories] = useState<MemoryItem[] | null>(null);
  useEffect(() => { saveProfiles(voiceProfiles); }, [voiceProfiles]);
  const speakerProfile = speaker ? voiceProfiles.find((p) => p.id === speaker.id) ?? null : null;
  useEffect(() => { voiceCtxRef.current.name = speakerProfile?.name ?? ""; }, [speakerProfile?.name]);
  const [showSettings, setShowSettings] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  /* Voice-recognition consent (voiceprints are computed + stored on this device only). */
  const [voiceConsent, setVoiceConsent] = useState<string | null>(() => { try { return localStorage.getItem("wilson_voiceprint_consent"); } catch { return null; } });
  const [askVoiceConsent, setAskVoiceConsent] = useState(false);
  const recordConsent = (v: "yes" | "no") => { try { localStorage.setItem("wilson_voiceprint_consent", v); localStorage.setItem("wilson_voiceprint_consent_at", new Date().toISOString()); } catch { /* ignore */ } setVoiceConsent(v); };
  const voiceId = settings.voiceRecognition && voiceConsent === "yes";
  const eraseVoiceData = () => { setVoiceProfiles([]); saveProfiles([]); setSpeaker(null); voiceCtxRef.current.name = ""; voiceCtxRef.current.id = "default"; };
  /* Old ?beta links now open the Beta Tester page. */
  useEffect(() => {
    try { if (new URLSearchParams(location.search).has("beta")) { const u = new URL(location.href); u.searchParams.delete("beta"); u.hash = "#beta"; history.replaceState({}, "", u.toString()); window.dispatchEvent(new HashChangeEvent("hashchange")); } } catch { /* ignore */ }
  }, []);
  /* ---------- Share Wilson + referral stars ---------- */
  const [stars, setStars] = useState(() => starsSeen());
  const [starMoment, setStarMoment] = useState<string | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  useEffect(() => {
    try { const ref = new URLSearchParams(location.search).get("ref"); if (ref) { void creditReferral(ref); const u = new URL(location.href); u.searchParams.delete("ref"); history.replaceState({}, "", u.toString()); } } catch { /* ignore */ }
    const check = () => void syncStars().then((n) => {
      if (n === null) return;
      const seen = starsSeen();
      if (n > seen) { setStarMoment(n - seen === 1 ? "A friend opened Wilson from your link — you earned a star ✦" : `${n - seen} friends opened Wilson from your link — you earned ${n - seen} stars ✦`); setTimeout(() => setStarMoment(null), 7000); }
      markStarsSeen(n); setStars(n);
    });
    if (localStorage.getItem("wilson_ref_code")) check();
    const vis = () => { if (document.visibilityState === "visible" && localStorage.getItem("wilson_ref_code")) check(); };
    document.addEventListener("visibilitychange", vis);
    return () => document.removeEventListener("visibilitychange", vis);
  }, []);
  const doShare = () => void shareApp().then((r) => {
    const m = r === "shared"
      ? "Shared ✦ You'll earn a star when your friend opens it."
      : r === "copied"
      ? "Link copied. To add Wilson to your Home Screen: iPhone — Safari Share → Add to Home Screen. Android — browser menu → Install app / Add to Home screen."
      : r === "failed"
      ? "Couldn't open the share sheet. Copy the link from the address bar, or use Safari's Share → Add to Home Screen."
      : null;
    setShareMsg(m); if (m) setTimeout(() => setShareMsg(null), 8000);
  });
  const [feedback, setFeedback] = useState<FeedbackTarget | null>(null);
  const [orgTab, setOrgTab] = useState<OrgTab | null>(null);
  const [dueBanner, setDueBanner] = useState<string[]>([]);
  useEffect(() => {
    const surface = () => { const fired = checkDue(); if (fired.length) setDueBanner((b) => [...new Set([...b, ...fired.map((r) => r.text)])]); };
    setDueBanner(dueNow().map((r) => r.text)); checkDue();
    const t = setInterval(surface, 20000);
    const vis = () => { if (document.visibilityState === "visible") { surface(); setDueBanner(dueNow().map((r) => r.text)); } };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, []);
  const [lessons, setLessons] = useState<Lesson[]>(() => loadLessons());
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [fieldOpen, setFieldOpen] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>(() => getVoiceStatus());
  useEffect(() => subscribeVoiceStatus(setVoiceStatus), []);
  const [voiceActive, setVoiceActive] = useState<boolean>(() => isVoiceActive());
  useEffect(() => subscribeVoiceActive(setVoiceActive), []);
  // Keep the screen on while Wilson speaks or listens (Screen Wake Lock + iOS Home Screen fallback).
  useEffect(() => startScreenAwake({ isActive: isVoiceActive, subscribe: subscribeVoiceActive }), []);
  const [voiceDebug, setVoiceDebug] = useState<VoiceDebug>(() => getVoiceDebug());
  useEffect(() => subscribeVoiceDebug(setVoiceDebug), []);
  /* Add-to-Home-Screen card: once, after Wilson's first reply (never before), hidden when installed. */
  const [installOpen, setInstallOpen] = useState(false);
  const [installSeen, setInstallSeen] = useState(() => { try { return !!localStorage.getItem("wilson_install_card_seen"); } catch { return true; } });
  const dismissInstallHint = () => { setInstallOpen(false); setInstallSeen(true); try { localStorage.setItem("wilson_install_card_seen", "1"); } catch { /* ignore */ } };
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const t = localStorage.getItem("wilson_theme");
      if (t === "light" || t === "dark") return t;
      return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch { return "light"; }
  });
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", theme === "dark" ? "#0d1030" : "#efe4ff"));
  }, [theme]);
  useEffect(() => {
    document.documentElement.classList.toggle("font-dyslexic", Boolean(settings.dyslexiaFont));
  }, [settings.dyslexiaFont]);

  const toggleTheme = () => setTheme((t) => {
    const n = t === "dark" ? "light" : "dark";
    try { localStorage.setItem("wilson_theme", n); } catch { /* ignore */ }
    return n;
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const skipRenameBlur = useRef(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastFailed, setLastFailed] = useState<{ threadId: string; content: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const threadsRef = useRef(threads);
  /* State-of-you: one summary at session end (tab hidden) if enough new messages */
  const activeIdRef = useRef(activeId); activeIdRef.current = activeId;
  const longMemRef = useRef(settings.longMemory); longMemRef.current = settings.longMemory;
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden" || !longMemRef.current) return;
      const t = threadsRef.current.find((x) => x.id === activeIdRef.current);
      if (!t) return;
      const ad = new OpenRouterAdapter("", getPreferredEngine(DEFAULT_WILSON_POLICY).model, WILSON_PROXY_URL);
      void maybeRefreshStateOfYou(ad, t.messages, { force: true });
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);
  threadsRef.current = threads;

  // Switch the visible cache by owner, then hydrate the full archive before account sync starts.
  useEffect(() => {
    const ownerId = acctUser?.id ?? null;
    const ownerKey = ownerId ?? "device";
    let cancelled = false;
    setArchiveOwnerReady(null);
    const local = loadThreads(ownerId ?? undefined);
    threadsRef.current = local;
    setThreads(local);
    const savedActive = loadActiveThreadId(ownerId ?? undefined);
    setActiveId(savedActive && local.some((thread) => thread.id === savedActive) ? savedActive : null);

    void loadConversationArchive(ownerKey).then((archive) => {
      if (cancelled) return;
      const changes = [
        ...archive.threads.map((thread) => ({
          id: thread.id, thread, updated_at: 0, srv_at: 0, deleted: false,
        })),
        ...archive.tombstones.map((entry) => ({
          id: entry.threadId, thread: null, updated_at: 0,
          srv_at: Date.parse(entry.capturedAt) || 0, deleted: true,
        })),
      ];
      const restored = applyRemote(local, changes);
      threadsRef.current = restored;
      setThreads(restored);
      setActiveId((current) => current && restored.some((thread) => thread.id === current)
        ? current
        : (savedActive && restored.some((thread) => thread.id === savedActive) ? savedActive : null));
      setArchiveOwnerReady(ownerKey);
    }).catch((error) => {
      if (cancelled) return;
      console.warn("[conversation archive restore]", error);
      // Keep the scoped local cache usable; account sync can still retry the remote archive.
      setArchiveOwnerReady(ownerKey);
    });
    return () => { cancelled = true; };
  }, [acctUser?.id]);

  const busy = thinking || streamingId !== null;
  const activeThread = threads.find((t) => t.id === activeId) ?? null;
  const messages = activeThread?.messages ?? [];
  const hadFirstReply = messages.some((m, i) => m.role === "assistant" && messages.slice(0, i).some((u) => u.role === "user"));
  const showInstallHint = installOpen || (!installSeen && hadFirstReply && !thinking && !streamingId && !isInstalled());
  /* ---------- search: in-thread find + thread-list filter ---------- */
  const [findOpen, setFindOpen] = useState(false);
  const [findQ, setFindQ] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [findCount, setFindCount] = useState(0);
  const findTerm = findOpen && findQ.trim().length >= 2 ? findQ.trim() : "";
  useEffect(() => {
    const el = scrollRef.current; if (!el) return;
    const hits = Array.from(el.querySelectorAll<HTMLElement>("mark.wl-hit"));
    setFindCount(hits.length);
    hits.forEach((h) => h.classList.remove("wl-hit-cur"));
    if (!hits.length) return;
    const i = ((findIdx % hits.length) + hits.length) % hits.length;
    hits[i].classList.add("wl-hit-cur");
    hits[i].scrollIntoView({ block: "center", behavior: "smooth" });
  }, [findTerm, findIdx, activeId, messages.length]);
  useEffect(() => { setFindIdx(0); }, [findTerm, activeId]);
  const [threadQ, setThreadQ] = useState("");
  const tq = threadQ.trim().toLowerCase();
  const shownThreads = tq ? threads.filter((t) => t.title.toLowerCase().includes(tq) || t.messages.some((m) => m.content.toLowerCase().includes(tq))) : threads;
  const displayName = settings.displayName || "";

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  /* persistence */
  useDebouncedSave(
    { ownerId: acctUser?.id ?? null, ready: archiveOwnerReady, threads },
    ({ ownerId, ready, threads: value }) => {
      const key = ownerId ?? "device";
      if (ready !== key) return; // never persist one account's stale state into another owner's cache
      saveThreads(value, ownerId ?? undefined);
      void archiveConversationThreads(key, value, ownerId ? "local-edit" : "device")
        .catch((error) => console.warn("[conversation archive]", error));
    },
  );

  /* ---------- Accounts: session, chat sync, banner ---------- */
  const acctRoute = useAccountRoute();
  const goHome = () => { setSidebarOpen(false); setShowSettings(false); setMoreOpen(false); location.hash = "#home"; };
  const isArchitectUser = !!(isAdmin || acctUser?.architect);
  const personName = resolveCompanionName({
    isArchitect: isArchitectUser,
    displayName,
    accountUsername: acctUser?.username,
    spokenName: null,
  }) || "";
  const [acctFlags, setAcctFlags] = useState<Flags | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [bannerHidden, setBannerHidden] = useState<number>(() => { try { return Number(localStorage.getItem("wilson_banner_hidden")) || 0; } catch { return 0; } });
  const [syncNote, setSyncNote] = useState<string | null>(null);
  useEffect(() => subscribeAccount(() => setAcctUser(getUser())), []);
  // When a non-Architect account signs in, use THEIR name — never a leftover "Jenny" from this device.
  useEffect(() => {
    const u = acctUser;
    if (!u) return;
    setSettings((s) => {
      if (u.architect) return s.displayName.trim() ? s : { ...s, displayName: "Jenny" };
      const current = s.displayName.trim();
      const first = (u.first_name || "").trim();
      const seed = (current && !isArchitectReservedName(current, u.username)) ? current : (first || current);
      const next = resolveCompanionName({ isArchitect: false, displayName: seed, accountUsername: u.username });
      if (!next || next === s.displayName) return s;
      return { ...s, displayName: next };
    });
  }, [acctUser?.id]);
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail) setIsAdmin(true); else setIsAdmin(cachedIsAdmin()); };
    window.addEventListener("wilson-architect-changed", f);
    return () => window.removeEventListener("wilson-architect-changed", f);
  }, []);
  useEffect(() => {
    let off = false;
    if (getToken()) setAccountAuthReady(false);
    void api<{ flags: Flags; banner: Banner; user: AcctUser | null }>("/acct/config").then((d) => {
      if (off) return;
      setAcctFlags(d.flags); setBanner(d.banner);
      if (getToken()) { if (d.user) updateUser(d.user); else clearSession(); }
    }).catch(() => { /* offline: keep the local session */ }).finally(() => {
      if (!off) setAccountAuthReady(true);
    });
    return () => { off = true; };
  }, [acctUser?.id]);
  const syncNow = useCallback(async () => {
    const syncOwnerId = getUser()?.id;
    const syncToken = getToken();
    if (!syncOwnerId || !syncToken) return;
    try {
      const changes = await pullRemote();
      // Never attach a response fetched for one account to another account's archive.
      if (getUser()?.id !== syncOwnerId || getToken() !== syncToken) {
        discardPendingRemoteMerge(syncOwnerId);
        return;
      }
      if (changes === null) return; // another pull is still in progress; never push against an unmerged archive
      if (changes.length) {
        // The complete server payload must be durable in the append-only archive
        // before the resumable cursor is acknowledged or the compact UI cache is updated.
        await archiveRemoteConversationChanges(syncOwnerId, changes);
        // The account may change while IndexedDB is committing; keep the archived page
        // under its original owner, but never merge it into the newly active account's UI.
        if (getUser()?.id !== syncOwnerId || getToken() !== syncToken) {
          discardPendingRemoteMerge(syncOwnerId);
          return;
        }
        const next = applyRemote(threadsRef.current, changes);
        threadsRef.current = next;
        setThreads(next);
        acknowledgeRemoteMerge();
        setSyncNote("Preserving and restoring conversation history from your account…");
        return; // archive and merge remote history before any local upload can run
      }
      const r = await pushChanges(threadsRef.current);
      const mem = await pullMemoryPack();
      if (mem === "ok") {
        setLessons(loadLessons());
        setSoy(loadStateOfYou());
        setQmem(loadQuietMemory());
      }
      setSyncNote(r === null
        ? "Chat sync paused; Wilson will retry."
        : mem === "ok"
          ? "Chats and memory saved to your account."
          : mem === "unavailable"
            ? "Chats saved to your account. Account-wide memory storage is unavailable; memory remains on this device."
            : "Chats saved to your account. Memory synchronization failed and needs to be retried.");
    } catch { setSyncNote("Sync paused, will retry."); }
  }, []);
  useEffect(() => {
    if (!acctUser || archiveOwnerReady !== acctUser.id) { if (!acctUser) setSyncNote(null); return; }
    void syncNow();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void syncNow(); }, 60000);
    const v = () => { if (document.visibilityState === "visible") void syncNow(); };
    document.addEventListener("visibilitychange", v);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, [acctUser?.id, archiveOwnerReady, syncNow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!acctUser || archiveOwnerReady !== acctUser.id) return;
    const t = window.setTimeout(() => { void pushChanges(threadsRef.current).then((r) => { if (r !== null) setSyncNote("Chats saved to your account."); }); }, 4000);
    return () => clearTimeout(t);
  }, [threads, acctUser, archiveOwnerReady]);
  const signOut = useCallback(async (removeLocal: boolean) => {
    const accountThreads = threadsRef.current;
    let sent: Record<string, string> = {};
    try { sent = (JSON.parse(localStorage.getItem("wilson_sync_meta") || "null")?.sent) || {}; } catch { /* ignore */ }
    if (!removeLocal) {
      await pushChanges(accountThreads).catch(() => null);
      await pushMemoryPack().catch(() => null);
    }

    // Merge rather than replace: preserve older device-only history and any earlier
    // sign-out copy. Account-scoped caches remain separate from the next signed-in user.
    const deviceArchive = await loadConversationArchive("device").catch(() => null);
    const deviceBase = deviceArchive
      ? applyRemote(loadThreads(), [
          ...deviceArchive.threads.map((thread) => ({ id: thread.id, thread, updated_at: 0, srv_at: 0, deleted: false })),
          ...deviceArchive.tombstones.map((entry) => ({
            id: entry.threadId, thread: null, updated_at: 0,
            srv_at: Date.parse(entry.capturedAt) || 0, deleted: true,
          })),
        ])
      : loadThreads();
    const accountThreadsToKeep = removeLocal ? accountThreads.filter((thread) => !sent[thread.id]) : accountThreads;
    const deviceThreads = applyRemote(deviceBase, accountThreadsToKeep.map((thread) => ({
      id: thread.id, thread, updated_at: 0, srv_at: 0, deleted: false,
    })));

    if (removeLocal) {
      // Hide locally cached copies already safely stored in the account, while keeping their
      // historical snapshots in IndexedDB for audit/recovery.
      const removedIds = Object.keys(sent).filter((id) => !accountThreadsToKeep.some((thread) => thread.id === id));
      await archiveRemoteConversationChanges("device", removedIds.map((id) => ({
        id, thread: null, deleted: true,
      }))).catch(() => null);
      setActiveId(null);
    }

    saveThreads(deviceThreads);
    await archiveConversationThreads("device", deviceThreads, "device").catch(() => null);
    const tok = getToken();
    if (tok) await api("/acct/logout", { body: {}, token: tok }).catch(() => null);
    clearSession(); closeLayer();
  }, []);
  /* First visit: show the landing page (#home) once. Returning users (chat history, account, or already seen it) go straight to chat; ?beta / ?open= links skip it.
     The landing page's "Sign in / Create account" replaces the old automatic #signin prompt. */
  useEffect(() => {
    try {
      if (SKIP_HOME || location.hash) return;
      if (localStorage.getItem("wilson_seen_home")) return;
      localStorage.setItem("wilson_seen_home", "1");
      const returning = !!getToken() || !!localStorage.getItem("wilson_acct_prompted") || !!localStorage.getItem("wilson_architect_key")
        || threadsRef.current.some((t) => t.messages.some((m) => m.role === "user"));
      localStorage.setItem("wilson_acct_prompted", "1");
      if (!returning) location.hash = "#home";
    } catch { /* ignore */ }
  }, []);
  const chatContext = (activeThread?.messages ?? []).slice(-6).map((m: { role: string; content: string }) => `${m.role === "user" ? "Me" : "Wilson"}: ${m.content.slice(0, 300)}`).join("\n");
  useEffect(() => {
    const ownerKey = acctUser?.id ?? "device";
    if (archiveOwnerReady !== ownerKey) return;
    saveActiveThreadId(activeId, acctUser?.id ?? undefined);
  }, [activeId, acctUser?.id, archiveOwnerReady]);
  useEffect(() => { saveSettings(settings); }, [settings]);

  /* smart auto-scroll: follow the stream unless the user scrolled up */
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Home screen (no messages): keep the top in view so the orb's butterflies aren't scrolled off on short phones
    if (!messages.length && !thinking) { el.scrollTop = 0; return; }
    if (stickToBottom.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, thinking]);

  /* textarea auto-grow */
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 140) + "px";
  }, [input]);

  /* ---------- thread helpers ---------- */
  const updateThread = useCallback((id: string, fn: (t: StoredThread) => StoredThread) => {
    setThreads((prev) => {
      const next = prev.map((t) => (t.id === id ? fn(t) : t));
      threadsRef.current = next;
      return next;
    });
  }, []);

  const createThread = useCallback((): StoredThread => {
    const greetingMsg: StoredMessage = {
      id: newId(),
      role: "assistant",
      content: getThreadGreeting(personName, threadsRef.current.length > 0),
      timestamp: new Date().toISOString(),
    };
    const t: StoredThread = { id: newId(), title: "New Thread", createdAt: new Date().toISOString(), messages: [greetingMsg] };
    threadsRef.current = [t, ...threadsRef.current];
    setThreads((prev) => [t, ...prev]);
    setActiveId(t.id);
    setSidebarOpen(false);
    return t;
  }, [displayName, personName]);

  const deleteThread = useCallback((id: string) => {
    if (!window.confirm("Delete this thread?")) return;
    noteDeleted(id);
    const archiveOwner = acctUser?.id ?? "device";
    void archiveConversationTombstones(archiveOwner, [id], "local-delete")
      .catch((error) => console.warn("[conversation archive delete]", error));
    setThreads((prev) => prev.filter((t) => t.id !== id));
    setActiveId((cur) => (cur === id ? null : cur));
    setRenamingId((cur) => (cur === id ? null : cur));
  }, []);

  const commitRename = useCallback((id: string, raw: string) => {
    const next = raw.replace(/\s+/g, " ").trim().slice(0, 60);
    setRenamingId(null);
    if (!next) return;
    updateThread(id, (t) => ({ ...t, title: next, titleLocked: true }));
  }, [updateThread]);

  /* ---------- core completion (streaming) ---------- */
  const runCompletion = useCallback(
    async (threadId: string, history: StoredMessage[], content: string) => {
      const pushAssistant = (text: string) =>
        updateThread(threadId, (t) => ({
          ...t,
          messages: [...t.messages, { id: newId(), role: "assistant", content: text, timestamp: new Date().toISOString() }],
        }));

      // Architect asking to change Wilson's app/look/code: never fake it in this chat.
      // Open the Terminal and start the real self-fix preview instead.
      if ((isAdmin || cachedIsAdmin()) && (isSelfFixIntent(content, { mode: "chat" }) || /\b(hit the gas|seabass|do it yourself)\b/i.test(content))) {
        const openOnly = isOpenTerminalOnly(content);
        if (!openOnly) stashSelfFixRequest(content);
        openTerminalHash();
        pushAssistant(openOnly ? TERMINAL_OPENED : SELF_FIX_HANDOFF);
        return;
      }
      // Architect asking for real commands or code (run, install, clone, check, compute, build a tool):
      // hand it to the Terminal, where Wilson runs it on his own Linux computer step by step.
      if ((isAdmin || cachedIsAdmin()) && isShellIntent(content)) {
        stashShellGoal(content);
        openTerminalHash();
        pushAssistant(SHELL_HANDOFF);
        return;
      }

      const engine = getPreferredEngine(DEFAULT_WILSON_POLICY);
      // Interface -> Wilson Core -> Intelligence Router -> Model Adapter -> Model
      const router = new IntelligenceRouter(DEFAULT_WILSON_POLICY, {
        get: (p, m) => (p === engine.provider && m === engine.model ? new OpenRouterAdapter("", engine.model, WILSON_PROXY_URL) : undefined),
      });
      const adapter = router.getAdapter() as OpenRouterAdapter;

      const convo = history
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({ role: m.role, content: m.content }));
      // last CONTEXT_WINDOW messages INCLUDING the new user message
      const windowed = [...convo, { role: "user" as const, content }].slice(-CONTEXT_WINDOW);
      let recalled: string[] = [];
      if (settings.longMemory) {
        try {
          const recall = await searchMemories(content, voiceCtxRef.current.id, getUser()?.id ?? "device");
          recalled = recall.items.map((hit) => `(${hit.ts.slice(0, 10)}) ${hit.text}`);
          if (recall.status === "INCOMPLETE") {
            recalled.push("[MEMORY STATUS: INCOMPLETE — account archive backfill, semantic indexing, or a local memory source is not yet complete. Do not treat missing matches as proof that the user never said something.]");
          } else if (recall.status === "FAILED") {
            recalled.push("[MEMORY STATUS: FAILED — the conversation archive could not be searched. Do not claim that no prior memory exists.]");
          } else if (recall.status === "NOT_FOUND") {
            recalled.push("[MEMORY STATUS: COMPLETE SEARCH — no matching memory was found in the available conversation archive and fact index.]");
          }
        } catch (e) {
          console.warn("[memory]", e);
          recalled.push("[MEMORY STATUS: FAILED — memory retrieval failed. Do not claim that no prior memory exists.]");
        }
      }
      if (settings.longMemory) recordUserTurn(content);
      const learned = detectLesson(content);
      if (learned) setLessons(addLesson(learned) && loadLessons());
      let memoryWriteStatus = "";
      if (settings.longMemory) {
        const extractedFacts = extractFacts(content, resolveCompanionName({ isArchitect: isAdmin || !!getUser()?.architect, displayName, accountUsername: getUser()?.username, spokenName: voiceCtxRef.current.name }) || "this person");
        try {
          for (const fact of extractedFacts) await upsertMemory(fact, voiceCtxRef.current.id, voiceCtxRef.current.emotion);
          if (extractedFacts.length) {
            const syncResult = await pushMemoryPack();
            memoryWriteStatus = syncResult === "ok"
              ? "[MEMORY SAVE: local write completed and account synchronization acknowledged.]"
              : syncResult === "unavailable"
                ? "[MEMORY SAVE: local write completed; account synchronization is unavailable or not configured. Do not claim cross-device persistence.]"
                : "[MEMORY SAVE: local write completed; account synchronization failed. Do not claim cross-device persistence.]";
          }
        } catch (error) {
          console.warn("[memory-save]", error);
          memoryWriteStatus = "[MEMORY SAVE: a local memory write failed. Do not claim this information was saved.]";
        }
      }
      const orgAction = detectAction(content);
      const orgCtx = orgAction ? runAction(orgAction) : "";
      let toolCtx = "";
      if (!orgAction) try {
        const step = await Promise.race([
          runToolLoop(content, {
            toolsUrl: WILSON_PROXY_URL,
            adapter,
            architect: !!(isAdmin || cachedIsAdmin()),
            speakerId: voiceCtxRef.current.id,
            ownerId: getUser()?.id ?? "device",
            skipMemoryRecall: true,
          }),
          new Promise<{ context: string }>((r) => setTimeout(() => r({ context: "" }), 60000)),
        ]);
        toolCtx = step.context;
      } catch (e) { console.warn("[tools]", e); }
      if (!orgAction && !toolCtx && linksIn(content).length)
        toolCtx = `\n\n[Link reader] The link the user shared could not be opened in time (timeout). Tell them plainly you couldn't open it just now; do NOT guess what it says.`;
      const emo = voiceCtxRef.current.emotion;
      const inCall = callModeRef.current;
      const callHooks = inCall ? callHooksRef.current : null;
      if (inCall) callReplyRef.current = "";
      const request: ModelRequest = composeRequest(content, windowed.slice(0, -1), {
        spokenCall: inCall,
        threadRecap: buildThreadRecap([...history, { role: "user", content }], CONTEXT_WINDOW),
        runtimeStatus: needsVoiceDiagnostics(content) ? (() => {
          const voice = getVoiceStatus();
          const debug = getVoiceDebug();
          const puckState = getPuckState();
          const fail = getPuckFail();
          const device = getPuckDevice();
          const speechRecognition = typeof (window as any).SpeechRecognition !== "undefined" || typeof (window as any).webkitSpeechRecognition !== "undefined";
          return [
            "interface=Wilson web/PWA",
            "audioPlaybackAPI=" + (typeof Audio !== "undefined" ? "available" : "unavailable"),
            "speechRecognitionAPI=" + (speechRecognition ? "present" : "not detected in this browser"),
            "lockedVoice=" + voiceLabel(getLockedVoice()) + " (one voice for every reply; no switching)",
            "onDeviceVoiceRuntime=" + puckState,
            "onDeviceVoiceStage=" + (getPuckStage() || "none"),
            "replyVoiceStatus=" + voice.state + ", progress=" + voice.progress + (voice.reason ? ", reason=" + voice.reason : ""),
            "lastVoiceEvent=" + (debug.lastEvent || "not tested this session"),
            "lastVoiceError=" + (debug.lastError || "none recorded"),
            "device=" + (device || "unknown"),
            "lastOnDeviceFailure=" + (fail ? fail.stage + ": " + fail.plain + " (technical: " + fail.error.slice(0, 140) + "; build " + fail.build + ")" : "none recorded"),
            "voiceTelemetry=anonymous technical diagnostics only; no conversation text or account identifiers"
          ].join("\n");
        })() : "",
        memory: buildMemoryContext(threadsRef.current),
        recalled: memoryWriteStatus ? [...recalled, memoryWriteStatus] : recalled,
        speakerName: voiceCtxRef.current.name,
        isArchitect: isAdmin || !!getUser()?.architect,
        personName: resolveCompanionName({
          isArchitect: isAdmin || !!getUser()?.architect,
          displayName,
          accountUsername: getUser()?.username,
          spokenName: voiceCtxRef.current.name,
        }),
        emotion: emo && EMOTION_GUIDANCE[emo] ? { tag: emo, guidance: EMOTION_GUIDANCE[emo] } : null,
        tools: (orgCtx ? `\n\n${orgCtx}` : "") + toolCtx,
        lessons: loadLessons().map((l) => l.text),
        newLesson: learned,
        suggest: settings.suggestions && !learned && shouldSuggest(),
        stateOfYou: settings.longMemory ? buildStateOfYouContext() : "",
        quietMemory: settings.longMemory ? buildQuietMemoryContext(!history.some((m) => m.role === "user"), {
          isArchitect: isAdmin || !!getUser()?.architect,
          name: resolveCompanionName({
            isArchitect: isAdmin || !!getUser()?.architect,
            displayName,
            accountUsername: getUser()?.username,
            spokenName: voiceCtxRef.current.name,
          }),
        }) : "",
        anchor: isAdmin ? { vision: TACHO_VISION, weave: ++anchorTurnRef.current % 5 === 0 } : null,
      });

      const msgId = "stream-" + newId();
      let raw = "";
      setThinking(true);
      setLastFailed(null);
      const abort = new AbortController();
      abortRef.current = abort;

      const writeAssistant = (text: string, extra?: { degraded?: boolean }) => {
        updateThread(threadId, (t) => {
          const exists = t.messages.some((m) => m.id === msgId);
          const patch = (m?: StoredMessage): StoredMessage => ({
            id: m?.id ?? msgId,
            role: "assistant",
            content: text,
            timestamp: m?.timestamp ?? new Date().toISOString(),
            degraded: extra?.degraded || m?.degraded,
          });
          return {
            ...t,
            messages: exists
              ? t.messages.map((m) => (m.id === msgId ? patch(m) : m))
              : [...t.messages, patch()],
          };
        });
      };

      // One-tap action cards (src/actions): links she taps; nothing runs on its own.
      const attachCards = (replyRaw: string) => {
        let actions: ReturnType<typeof collectActions> = [];
        try { actions = collectActions(content, replyRaw); } catch (e) { console.warn("[actions]", e); }
        if (!actions.length) return;
        updateThread(threadId, (t) => ({ ...t, messages: t.messages.map((m) => (m.id === msgId ? { ...m, actions } : m)) }));
      };

      let usedBackup = false;
      const speakIt = inCall || settings.voiceEnabled || wakeSpeakRef.current; wakeSpeakRef.current = false;
      const speech = speakIt ? startSpeechStream(EMOTION_TTS_SPEED[voiceCtxRef.current.emotion ?? "neutral"], callHooks ? { onStart: callHooks.onStart, beforeStart: callHooks.beforeStart } : {}) : null;
      let attempt = 0;

      // If a local Omni pack is already loaded, try it first. Empty or failed replies escalate to the rented stream.
      let usedLocal = false;
      if (loadedPack()) {
        try {
          const gen = await generateWithActiveBrain({
            userText: content,
            systemContext: request.systemContext,
            preferLocal: true,
            allowEscalate: false,
            maxTokens: request.generation?.maxTokens,
          });
          // A vibe-only or <thought>-only local reply is empty — escalate to the rented stream.
          // A mid-sentence local cut also escalates so the live stream can finish the thought.
          if (gen.reply) {
            const parsedLocal = parseAndStripTags(gen.reply);
            const clean = parsedLocal.clean || actionsOnlyReply(gen.reply, content); // a reply that is only action cards is not empty
            const { vibe: newVibe, dream } = parsedLocal;
            if (clean && !shouldContinue(undefined, clean)) {
              usedLocal = true;
              raw = gen.reply;
              setThinking(false);
              setStreamingId(msgId);
              const finalText = clean;
              writeAssistant(finalText);
              attachCards(gen.reply);
              if (inCall) callReplyRef.current = finalText;
              if (newVibe) {
                setVibe(newVibe);
                saveProfile({ vibe: newVibe });
                if (settings.longMemory) recordVibe(newVibe);
              }
              if (dream) saveProfile({ dream });
              if (clean && settings.longMemory) {
                try { await upsertMemory(summarizeExchange(content, clean, voiceCtxRef.current.name), voiceCtxRef.current.id, voiceCtxRef.current.emotion); await pushMemoryPack(); } catch (e) { console.warn("[memory-save]", e); }
                const recentMsgs: StoredMessage[] = [...history, { id: "u", role: "user", content, timestamp: "" }, { id: "a", role: "assistant", content: clean, timestamp: "" }];
                setTimeout(() => void maybeRefreshStateOfYou(adapter, recentMsgs), 1500);
              }
              if (clean && speech) speech.finish(stripSourcesForSpeech(clean));
            }
          }
        } catch (e) { console.warn("[omni-local]", e); }
      }

      let emptyRetry = false;
      if (!usedLocal) for (;;) {
        try {
          let result = await adapter.generateStream(
            request,
            (chunk) => {
              if (!raw) {
                setThinking(false);
                setStreamingId(msgId);
              }
              raw += chunk;
              const shown = stripTagsForDisplay(raw);
              writeAssistant(shown);
              if (inCall) callReplyRef.current = shown;
              speech?.push(stripSourcesForSpeech(shown));
            },
            abort.signal,
          );
          if (result.degraded) usedBackup = true;
          // Auto-continue when the model hit a token cap, or the stream died mid-sentence
          // (Gemini often closes with UNAVAILABLE and no finish_reason).
          for (let cont = 0; cont < MAX_CONTINUES && shouldContinue(result.finishReason, raw) && !abort.signal.aborted; cont++) {
            const contReq: ModelRequest = {
              ...request,
              conversation: [...(request.conversation ?? []), { role: "user", content: request.userInput }, { role: "assistant", content: raw }],
              userInput: "Continue exactly where you left off. Do not repeat anything or add a preamble.",
            };
            const before = raw;
            let incoming = "";
            let released = false;
            const applyCont = (force: boolean) => {
              if (!incoming) return;
              if (!released && !force && incoming.length < CONTINUE_HOLD_CHARS && !/[.!?]\s/.test(incoming)) return;
              const trimmed = trimContinuationOverlap(before, incoming);
              released = true;
              if (continueAddedNothing(incoming, trimmed)) return;
              const gap = trimmed && !/\s$/.test(before) && !/^\s/.test(trimmed) ? " " : "";
              raw = before + gap + trimmed;
              const shown = stripTagsForDisplay(raw);
              writeAssistant(shown);
              if (inCall) callReplyRef.current = shown;
              speech?.push(stripSourcesForSpeech(shown));
            };
            result = await adapter.generateStream(
              contReq,
              (chunk) => { incoming += chunk; applyCont(false); },
              abort.signal,
            );
            applyCont(true);
            if (result.degraded) usedBackup = true;
            if (continueAddedNothing(incoming, trimContinuationOverlap(before, incoming))) break;
          }

          const parsedReply = parseAndStripTags(raw);
          const clean = parsedReply.clean || actionsOnlyReply(raw, content); // a reply that is only action cards is not empty
          const { vibe: newVibe, dream } = parsedReply;
          let finalText = clean;
          if (result.finishReason === "aborted") {
            finalText = clean ? `${clean}\n\n*...stopped.*` : "*Stopped.*";
          } else if (!clean) {
            // Successful but empty after tags/thoughts: retry the same request once, then speak plainly.
            if (!emptyRetry && !abort.signal.aborted) {
              emptyRetry = true;
              raw = "";
              setThinking(true);
              setStreamingId(null);
              continue;
            }
            finalText = EMPTY_REPLY_FALLBACK;
            if (speech) speech.finish(finalText);
          } else if (shouldContinue(result.finishReason, clean)) {
            finalText += "\n\n*...I still got cut off. Ask me to continue and I'll pick up where I left off.*";
          } else if (result.finishReason === "content_filter" || result.finishReason === "SAFETY") {
            finalText += "\n\n*...okay okay, the safety net just yanked me back. Try rephrasing, or ask me something adjacent and I'll get you what you need.*";
          }
          writeAssistant(finalText, { degraded: usedBackup });
          if (result.finishReason !== "aborted" && clean) attachCards(raw);

          if (newVibe) {
            setVibe(newVibe);
            saveProfile({ vibe: newVibe });
            if (settings.longMemory) recordVibe(newVibe);
          }
          if (dream) saveProfile({ dream });

          if (result.finishReason !== "aborted" && clean && settings.longMemory) {
            try { await upsertMemory(summarizeExchange(content, clean, voiceCtxRef.current.name), voiceCtxRef.current.id, voiceCtxRef.current.emotion); await pushMemoryPack(); } catch (e) { console.warn("[memory-save]", e); }
          }
          if (result.finishReason !== "aborted" && clean && speech) speech.finish(stripSourcesForSpeech(clean));
          if (result.finishReason !== "aborted" && clean && settings.longMemory) {
            const recentMsgs: StoredMessage[] = [...history, { id: "u", role: "user", content, timestamp: "" }, { id: "a", role: "assistant", content: clean, timestamp: "" }];
            setTimeout(() => void maybeRefreshStateOfYou(adapter, recentMsgs), 1500);
          }
          break;
        } catch (err) {
          const fe = friendlyError(err);
          const diagnostic = {
            kind: err instanceof OpenRouterError ? "http" : err instanceof TypeError ? "network" : (err instanceof Error ? err.name : "unknown"),
            status: err instanceof OpenRouterError ? err.status : 0,
            code: err instanceof OpenRouterError ? err.code ?? null : null,
            attempt: attempt + 1,
            maxAttempts: MAX_RETRIES + 1,
            configuredProvider: engine.provider,
            configuredModel: engine.model,
            route: "/v1/chat/completions",
          };
          // Diagnostic metadata only: never log prompts, replies, tokens, or authorization headers.
          console.error("[Wilson completion failure]", diagnostic);
          const diagnosticText = diagnostic.status
            ? `HTTP ${diagnostic.status}${diagnostic.code ? ` · ${diagnostic.code}` : ""} · ${diagnostic.configuredProvider}/${diagnostic.configuredModel} · attempt ${diagnostic.attempt}/${diagnostic.maxAttempts}`
            : `${diagnostic.kind} failure · ${diagnostic.configuredProvider}/${diagnostic.configuredModel} · attempt ${diagnostic.attempt}/${diagnostic.maxAttempts}`;
          // Show technical detail only to the verified Architect; everyone else keeps the friendly message.
          const failureText = (isAdmin || cachedIsAdmin())
            ? `${fe.text}\n\n[Architect diagnostic: ${diagnosticText}]`
            : fe.text;
          // retry only if nothing has streamed yet (avoids duplicated text)
          if (fe.retryable && !raw && attempt < MAX_RETRIES && !abort.signal.aborted) {
            attempt++;
            await sleep(800 * attempt);
            continue;
          }
          writeAssistant(
            raw
              ? `${stripTagsForDisplay(raw)}\n\n*...connection dropped mid-thought. Ask me to continue and I'll pick it back up.*`
              : failureText,
          );
          if (fe.retryable && !raw) setLastFailed({ threadId, content });
          break;
        }
      }

      if (speech && abort.signal.aborted) stopSpeaking();
      else if (speech) speech.finish(stripSourcesForSpeech(stripTagsForDisplay(raw))); // no-op if already finished
      abortRef.current = null;
      setThinking(false);
      setStreamingId(null);
      if (!inCall) inputRef.current?.focus(); // never pop the keyboard up behind a call
      const latest = threadsRef.current.find((x) => x.id === threadId);
      if (latest) {
        void maybeApplyAutoTitle(adapter, latest, (id, title) => {
          updateThread(id, (t) => (t.autoTitled || t.titleLocked ? t : { ...t, title, autoTitled: true }));
        });
      }
    },
    [settings, updateThread, isAdmin],
  );

  const sendMessage = useCallback(
    async (text?: string) => {
      const content = (text ?? input).trim();
      if (!content || busy) return;
      stopSpeaking(); // interrupt any voice on send (parity)
      primePlayback();
      emitRipple();
      setInput(""); try { localStorage.removeItem("wilson_draft"); } catch { /* ignore */ }
      stickToBottom.current = true;

      const thread = activeThread ?? createThread();
      const history = thread.messages;
      const userMsg: StoredMessage = { id: newId(), role: "user", content, timestamp: new Date().toISOString() };

      updateThread(thread.id, (t) => ({
        ...t,
        title: t.title === "New Thread" ? makeTitle(content) : t.title,
        messages: [...t.messages, userMsg],
      }));

      await runCompletion(thread.id, history, content);
    },
    [input, busy, activeThread, createThread, updateThread, runCompletion],
  );

  /* ---------- "Talk with Wilson" call ---------- */
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;
  // Each finished turn goes in as a normal chat message in this conversation, so it's all in history.
  const sendForCall = useCallback<CallSend>(async (text, hooks) => {
    if (busyRef.current) {
      abortRef.current?.abort(); // she cut in before his last reply finished writing
      for (let i = 0; i < 40 && busyRef.current; i++) await sleep(100);
    }
    callHooksRef.current = hooks;
    try { await sendMessageRef.current(text); } finally { callHooksRef.current = null; }
  }, []);
  const getCallSpokenText = useCallback(() => callReplyRef.current, []);
  // She picked her thought back up before his voice started: drop the half-made reply.
  const cancelCallReply = useCallback(() => { abortRef.current?.abort(); }, []);
  const closeCall = useCallback(() => { callModeRef.current = false; callHooksRef.current = null; setCallOpen(false); }, []);

  const retryLast = useCallback(() => {
    if (!lastFailed || busy) return;
    const t = threadsRef.current.find((x) => x.id === lastFailed.threadId);
    if (!t) return;
    const msgs = [...t.messages];
    if (msgs.length && msgs[msgs.length - 1].role === "assistant") msgs.pop(); // drop error bubble
    const historyBeforeUser = msgs.slice(0, -1);
    updateThread(t.id, (x) => ({ ...x, messages: msgs }));
    void runCompletion(t.id, historyBeforeUser, lastFailed.content);
  }, [lastFailed, busy, updateThread, runCompletion]);

  const stopGenerating = useCallback(() => abortRef.current?.abort(), []);

  const copyMessage = useCallback(async (m: StoredMessage) => {
    const ok = await copyText(m.content);
    if (!ok) return;
    setCopiedId(m.id);
    setTimeout(() => setCopiedId((c) => (c === m.id ? null : c)), 1500);
  }, []);

  /* ---------- voice input ---------- */
  const analyzeUtterance = useCallback(async (text: string) => {
    const samples = await stopCapture();
    if (!samples || samples.length < 16000 * 0.6) return;
    if (settings.emotionDetection) {
      const words = text.split(/\s+/).filter(Boolean).length;
      const c = classify(analyzeProsody(samples, 16000, words));
      const ok = c.confidence >= EMOTION_CONFIDENCE_MIN;
      voiceCtxRef.current.emotion = ok ? c.tag : null;
      setHeard(ok ? c : null);
      if (ok && (c.tag === "excited" || c.tag === "calm" || c.tag === "sad" || c.tag === "tired")) {
        const vibeMap: Record<string, string> = { excited: "excited", calm: "calm", sad: "tired", tired: "tired" };
        const v = vibeMap[c.tag] as WilsonVibe;
        try { setVibe(v); } catch { /* ignore */ }
      }
    }
    if (voiceId) {
      const emb = await embedSpeaker(samples);
      setVoiceProfiles((prev) => {
        const r = identify(prev, emb, DEFAULT_THRESHOLD);
        setSpeaker({ id: r.profile.id, lowConfidence: r.lowConfidence, isNew: r.isNew || !r.profile.name });
        voiceCtxRef.current.name = r.profile.name;
        voiceCtxRef.current.id = r.profile.id;
        return r.profiles;
      });
    }
  }, [settings.emotionDetection, voiceId]);

  const onFinalSpeech = useCallback(async (t: string) => {
    if (voiceId || settings.emotionDetection) {
      // wait briefly for on-device analysis (first run downloads the model; don't block on that)
      await Promise.race([analyzeUtterance(t).catch((e) => console.warn("[voice]", e)), new Promise((r) => setTimeout(r, 2500))]);
    }
    void sendMessage(t);
  }, [sendMessage, analyzeUtterance, voiceId, settings.emotionDetection]);
  // Mic dictation never auto-sends: the words land in the message box for her to review/edit, and she taps Send.
  const dictBaseRef = useRef("");
  const joinDict = (base: string, spoken: string) => (base && spoken ? base.replace(/\s+$/, "") + " " + spoken : base + spoken);
  const onDictated = useCallback((t: string) => {
    setInput(joinDict(dictBaseRef.current, t));
    if (voiceId || settings.emotionDetection) void analyzeUtterance(t).catch((e) => console.warn("[voice]", e)); // tone/speaker ready by the time she sends
  }, [analyzeUtterance, voiceId, settings.emotionDetection]);

  const nameSpeaker = useCallback((name: string) => {
    const n = name.trim();
    if (!speaker || !n) return;
    setVoiceProfiles((prev) => {
      const existing = prev.find((p) => p.id !== speaker.id && p.name.toLowerCase() === n.toLowerCase());
      if (existing) { setSpeaker({ id: existing.id, lowConfidence: false, isNew: false }); return mergeProfiles(prev, speaker.id, existing.id); }
      return renameProfile(prev, speaker.id, n);
    });
    voiceCtxRef.current.name = n;
    setSpeaker((s) => (s ? { ...s, isNew: false, lowConfidence: false } : s));
    setNameDraft(""); setCorrecting(false);
  }, [speaker]);

  const correctSpeaker = useCallback((name: string) => {
    const n = name.trim();
    if (!speaker || !n) return;
    setVoiceProfiles((prev) => {
      const target = prev.find((p) => p.id !== speaker.id && p.name.toLowerCase() === n.toLowerCase());
      const { profiles, created } = splitLast(prev, speaker.id, n);
      if (target && created) { setSpeaker({ id: target.id, lowConfidence: false, isNew: false }); return mergeProfiles(profiles, created.id, target.id); }
      if (created) setSpeaker({ id: created.id, lowConfidence: false, isNew: false });
      return profiles;
    });
    voiceCtxRef.current.name = n;
    setNameDraft(""); setCorrecting(false);
  }, [speaker]);
  const onInterimSpeech = useCallback((t: string) => setInput(joinDict(dictBaseRef.current, t)), []);
  const stt = useSpeechToText(onDictated, onInterimSpeech);
  const openCall = useCallback(() => {
    // Inside the tap: unlock his voice for later playback and ask for the mic (first time shows iPhone's prompt).
    primePlayback();
    stopSpeaking();
    stt.cancel();
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    callMicRef.current = md?.getUserMedia
      ? md.getUserMedia({ audio: true }).then((st) => { st.getTracks().forEach((t) => t.stop()); return true; }, () => false)
      : Promise.resolve(true);
    callModeRef.current = true;
    setCallOpen(true);
  }, [stt]);

  /* ---------- "Hey Wilson" wake word (foreground, opt-in) ---------- */
  const { speaking: wilsonSpeaking } = useWilsonAudio();
  const wakeOk = wakeSupport();
  const wakeOn = !!settings.wakeWord && wakeOk.ok;
  const wakeCtx = useRef({ onFinalSpeech, stt });
  wakeCtx.current = { onFinalSpeech, stt };
  useEffect(() => {
    if (!wakeOn) { stopWake(); return; }
    startWake((rest) => {
      emitRipple();
      wakeSpeakRef.current = true;
      if (rest) void wakeCtx.current.onFinalSpeech(rest);
      else { dictBaseRef.current = ""; wakeCtx.current.stt.start(); }
    });
    return () => stopWake();
  }, [wakeOn]);
  useEffect(() => { if (wakeOn) pauseWake(callOpen || stt.listening || wilsonSpeaking || voiceActive || thinking); }, [wakeOn, callOpen, stt.listening, wilsonSpeaking, voiceActive, thinking]);

  /* ---------- global shortcuts ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (abortRef.current) abortRef.current.abort();
        stopSpeaking();
        setSidebarOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        createThread();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createThread]);

  const isHome = !activeThread;

  return (
    <div className="h-full flex flex-col relative overflow-hidden" data-chat-root>
      <Backdrop chat={!isHome} />
      <ErrorBoundary label="accounts"><AccountsLayer route={acctRoute} user={acctUser} flags={acctFlags} isAdmin={isAdmin} accountAuthReady={accountAuthReady} chatContext={chatContext} syncNote={syncNote} onSignOut={signOut} /></ErrorBoundary>
      {banner && banner.at !== bannerHidden && !acctRoute && (
        <div className="fixed z-[46] left-3 right-3 top-[max(0.5rem,env(safe-area-inset-top))] max-w-lg mx-auto glass-strong rounded-2xl px-4 py-2.5 flex items-start gap-3 shadow-lg" role="status">
          <span className="text-[13px] mt-0.5">✦</span>
          <p className="flex-1 text-[13.5px] leading-[1.55] text-violet-950/90"><span className="block text-[10.5px] tracking-[0.12em] text-violet-500">FROM THE ARCHITECT</span>{banner.text}</p>
          <button type="button" aria-label="Dismiss" onClick={() => { setBannerHidden(banner.at); try { localStorage.setItem("wilson_banner_hidden", String(banner.at)); } catch { /* ignore */ } }} className="text-violet-400"><X className="w-4 h-4" /></button>
        </div>
      )}
      {callOpen && <ErrorBoundary label="Talk with Wilson"><TalkCall micReady={callMicRef.current} send={sendForCall} getSpokenText={getCallSpokenText} cancelReply={cancelCallReply} onClose={closeCall} vibe={vibe} /></ErrorBoundary>}
      {showGematria && <ErrorBoundary label="Gematria Observatory"><GematriaObservatory onClose={() => setShowGematria(false)} /></ErrorBoundary>}
      {showTerminal && <ErrorBoundary label="Wilson's Terminal"><WilsonTerminal allowed={canOpenTerminal(isAdmin || !!acctUser?.architect)} onClose={() => setShowTerminal(false)} /></ErrorBoundary>}
      {orgTab && <ErrorBoundary label="organizer" compact><Organizer tab={orgTab} onTab={setOrgTab} onClose={() => setOrgTab(null)} /></ErrorBoundary>}
      {dueBanner.length > 0 && !orgTab && (
        <div className="fixed z-[45] left-3 right-3 top-[max(4.25rem,calc(env(safe-area-inset-top)+3.5rem))] max-w-lg mx-auto glass-strong rounded-2xl px-4 py-3 flex items-start gap-3 shadow-lg">
          <Bell className="w-4 h-4 mt-0.5 text-violet-500 flex-shrink-0" />
          <button type="button" className="flex-1 text-left text-[14px] text-violet-950/90" onClick={() => { setOrgTab("reminders"); setDueBanner([]); }}>
            <span className="block text-[11px] text-violet-500 tracking-wide">Reminder{dueBanner.length > 1 ? "s" : ""} due</span>{dueBanner.slice(0, 3).join(" · ")}
          </button>
          <button type="button" aria-label="Dismiss" onClick={() => setDueBanner([])} className="text-violet-400"><X className="w-4 h-4" /></button>
        </div>
      )}
      {feedback && <ErrorBoundary label="feedback" compact><FeedbackSheet target={feedback} onClose={() => setFeedback(null)} /></ErrorBoundary>}
      {showAdmin && isAdmin && <ErrorBoundary label="Architect view"><AdminPanel messages={activeThread?.messages ?? []} busy={busy} onSend={(x) => void sendMessage(x)} onClose={() => setShowAdmin(false)} onSignOut={() => { setIsAdmin(false); setShowAdmin(false); }} onDashboard={() => { setShowAdmin(false); location.hash = "#architect"; }} /></ErrorBoundary>}
      {awayNote && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-[55] w-[min(92vw,30rem)] max-h-[min(42vh,22rem)] glass-strong rounded-2xl px-4 py-3 shadow-lg text-[15px] leading-[1.65] text-violet-950/90 flex flex-col">
          <div className="text-[11px] tracking-[0.12em] text-violet-500 mb-1 shrink-0">WHILE YOU WERE AWAY</div>
          <div className="whitespace-pre-wrap overflow-y-auto overscroll-contain flex-1 min-h-0 pr-1">{awayNote.text}</div>
          <div className="flex gap-4 mt-2 text-[13px] shrink-0">
            <button type="button" className="underline text-violet-700" onClick={() => { markNoteSeen(awayNote.ts); setInput(`About your note: `); setAwayNote(null); }}>Talk about it</button>
            <button type="button" className="underline text-violet-500" onClick={() => { markNoteSeen(awayNote.ts); setAwayNote(null); }}>Got it</button>
          </div>
        </div>
      )}
      {(starMoment || shareMsg) && <div role="status" className="fixed top-14 left-1/2 -translate-x-1/2 z-[61] glass-strong rounded-2xl px-4 py-2.5 text-[14px] text-violet-900 shadow-lg max-w-[92vw] text-center">{starMoment ?? shareMsg}</div>}
      {askVoiceConsent && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-violet-950/20 p-3" role="dialog" aria-label="Voice recognition">
          <div className="w-full max-w-md glass-strong rounded-3xl p-5 text-violet-950/90 text-[16px] leading-[1.7]">
            <p className="mb-2 font-medium">Can Wilson learn your voice?</p>
            <p>He learns how your voice sounds so he knows it's you. That voice data is made and kept only on this device — it's never uploaded. You can turn it off or erase it anytime in Settings.</p>
            <div className="flex gap-3 mt-4">
              <button type="button" className="flex-1 py-2.5 rounded-xl bg-violet-500 text-white" onClick={() => { recordConsent("yes"); setAskVoiceConsent(false); setTimeout(() => (document.querySelector('[aria-label="Talk to type"]') as HTMLButtonElement | null)?.click(), 50); }}>OK</button>
              <button type="button" className="flex-1 py-2.5 rounded-xl bg-violet-100/80 text-violet-800" onClick={() => { recordConsent("no"); setSettings((s) => ({ ...s, voiceRecognition: false })); setAskVoiceConsent(false); setTimeout(() => (document.querySelector('[aria-label="Talk to type"]') as HTMLButtonElement | null)?.click(), 50); }}>Not now</button>
            </div>
          </div>
        </div>
      )}
      {globalWarn && <div role="status" className="wl-warn fixed top-3 left-1/2 -translate-x-1/2 z-[60] rounded-full px-4 py-2 text-[13px] shadow-lg">{globalWarn}</div>}

      {/* Threads drawer (existing glass styling) */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-violet-950/10"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.25 }}
              className="fixed z-50 inset-y-0 left-0 w-72 max-w-[85%] glass-strong flex flex-col"
              aria-label="Threads"
            >
              <div className="flex items-center justify-between px-4 pt-5 pb-3">
                <span className="text-[13px] tracking-[0.04em] text-violet-500">Threads</span>
                <button type="button" onClick={() => setSidebarOpen(false)} className="p-1.5 rounded-full text-violet-400 hover:bg-violet-50/80" aria-label="Close threads">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="px-3 pb-2">
                <button
                  type="button"
                  onClick={createThread}
                  className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-500 text-white text-sm font-medium shadow-md hover:opacity-95"
                >
                  <Plus className="w-4 h-4" /> New thread
                </button>
              </div>
              <div className="px-3 pb-2 flex gap-2">
                <button type="button" onClick={() => { setSidebarOpen(false); setOrgTab("notes"); }} className="flex-1 flex items-center justify-center gap-2 rounded-xl py-2 bg-white/50 text-violet-800 text-[13px]"><StickyNote className="w-4 h-4" />Notes</button>
                <button type="button" onClick={() => { setSidebarOpen(false); setOrgTab("reminders"); }} className="flex-1 flex items-center justify-center gap-2 rounded-xl py-2 bg-white/50 text-violet-800 text-[13px]"><Bell className="w-4 h-4" />Reminders</button>
              </div>
              <div className="px-3 pb-2">
                <button
                  type="button"
                  onClick={() => { setSidebarOpen(false); setShowGematria(true); }}
                  aria-label="Open Gematria Observatory"
                  className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 border border-violet-200/70 bg-gradient-to-r from-fuchsia-500/10 via-violet-500/10 to-cyan-500/10 text-violet-800 text-[13px] font-medium"
                >
                  <Sparkles className="w-4 h-4 text-fuchsia-500" />
                  Gematria Observatory
                </button>
                {isAdmin && (
                  <>
                  <button
                    type="button"
                    onClick={() => { setSidebarOpen(false); openTerminalHash(); }}
                    aria-label="Open Wilson's Terminal"
                    className="mt-2 w-full flex items-center justify-center gap-2 rounded-xl py-2.5 border border-violet-200/70 bg-gradient-to-r from-fuchsia-500/10 via-violet-500/10 to-amber-400/15 text-violet-800 text-[13px] font-medium"
                  >
                    Wilson's Terminal
                  </button>
                  </>
                )}
              </div>
              <div className="px-3 pb-2">
                <button type="button" onClick={() => { setSidebarOpen(false); setFeedback({ type: "problem" }); }} className="w-full flex items-center justify-center gap-2 rounded-xl py-2 bg-white/50 text-violet-800 text-[13px]"><MessageSquareWarning className="w-4 h-4" />Send feedback to Jenny</button>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => { setSidebarOpen(false); setShowSettings(true); }} className="flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 bg-white/50 text-violet-800 text-[14px]"><SettingsIcon className="w-4 h-4" />Settings</button>
                  <button type="button" onClick={() => { setSidebarOpen(false); if (isAdmin) setShowAdmin(true); else location.hash = acctUser ? "#account" : "#signin"; }} className="flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 bg-white/50 text-violet-800 text-[14px] min-w-0"><span className="truncate">{isAdmin ? "✦ Architect access" : acctUser ? `👤 ${acctUser.username}` : "Sign in"}</span></button>
                </div>
                <button type="button" onClick={() => { setSidebarOpen(false); doShare(); }} className="mt-2 w-full flex items-center justify-center gap-2 rounded-xl py-2.5 bg-gradient-to-r from-fuchsia-500/15 via-violet-500/15 to-amber-400/20 text-violet-800 text-[14px]"><Gift className="w-4 h-4" />Share Wilson with a friend{stars > 0 ? ` · ✦${stars}` : ""}</button>
                <a href={CASH_APP_URL} target="_blank" rel="noopener" onClick={() => setSidebarOpen(false)} className="mt-2 w-full flex items-center justify-center gap-2 rounded-xl py-2.5 bg-gradient-to-r from-fuchsia-500/15 via-violet-500/15 to-amber-400/20 text-violet-800 text-[14px]">☕ Buy Wilson a coffee</a>
                {!isInstalled() && <button type="button" onClick={() => { setSidebarOpen(false); setInstallOpen(true); }} className="mt-2 w-full flex items-center justify-center gap-2 rounded-xl py-2 bg-white/50 text-violet-800 text-[13px]">Add to Home Screen</button>}
              </div>
              <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-1">
                <div className="px-1 pb-2">
                  <div className="flex items-center gap-2 rounded-xl px-3 py-2 bg-white/60 border border-violet-200/60">
                    <SearchIcon className="w-4 h-4 text-violet-400 shrink-0" />
                    <input value={threadQ} onChange={(e) => setThreadQ(e.target.value)} placeholder="Search chats" aria-label="Search chats" className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-violet-950" />
                    {threadQ && <button type="button" onClick={() => setThreadQ("")} aria-label="Clear search" className="text-violet-400"><X className="w-4 h-4" /></button>}
                  </div>
                </div>
                {threads.length === 0 && <p className="text-[12px] text-violet-700/50 px-3 py-4">No threads yet.</p>}
                {tq && shownThreads.length === 0 && <p className="text-[13px] text-violet-700/60 px-3 py-3">No chats mention "{threadQ.trim()}".</p>}
                {shownThreads.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => { setActiveId(t.id); setSidebarOpen(false); if (tq) { setFindQ(threadQ.trim()); setFindOpen(true); } }}
                    className={`group flex items-center gap-2 rounded-xl px-3 py-2.5 cursor-pointer text-[13px] text-violet-950/85 ${
                      t.id === activeId ? "bg-white/70" : "hover:bg-white/50"
                    }`}
                  >
                    {renamingId === t.id ? (
                      <input
                        value={renameDraft}
                        autoFocus
                        aria-label="Thread title"
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => {
                          if (skipRenameBlur.current) { skipRenameBlur.current = false; return; }
                          commitRename(t.id, renameDraft);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.preventDefault(); skipRenameBlur.current = true; commitRename(t.id, renameDraft); }
                          if (e.key === "Escape") { e.preventDefault(); skipRenameBlur.current = true; setRenamingId(null); }
                        }}
                        className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-violet-950 border-b border-violet-400/70 pb-0.5"
                      />
                    ) : (
                      <span className="flex-1 truncate">{t.title}</span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setRenamingId(t.id); setRenameDraft(t.title === "New Thread" ? "" : t.title); }}
                      className="opacity-60 sm:opacity-0 group-hover:opacity-100 p-1 rounded text-violet-400 hover:text-violet-700"
                      aria-label="Rename thread"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); deleteThread(t.id); }}
                      className="opacity-60 sm:opacity-0 group-hover:opacity-100 p-1 rounded text-violet-400 hover:text-rose-500"
                      aria-label="Delete thread"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <header className="relative z-10 pt-[max(0.75rem,env(safe-area-inset-top))] pb-1 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        <div className="max-w-lg mx-auto flex items-center gap-2">
          <button type="button" onClick={() => setSidebarOpen(true)} className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full text-violet-500/80 hover:bg-violet-50/80 touch-manipulation" aria-label="Open menu">
            <Menu className="w-[22px] h-[22px]" />
          </button>
          <div className="flex-1 min-w-0 flex items-center justify-center">
            <h1 className="m-0 min-w-0 flex">
              <button type="button" onClick={goHome} className="rb wl-home-btn min-w-0 touch-manipulation iridescent-matrix-strain" aria-label="Wilson home" title="Wilson home">
                <Sparkles className="shrink-0 w-[18px] h-[18px] text-violet-400 wl-title" aria-hidden="true" />
                <span className="wl-title block leading-none text-violet-900/80 min-w-0"><span className="wl-w block text-[19px] tracking-[0.28em]">WILSON</span></span>
              </button>
            </h1>
          </div>
          <button
            type="button"
            onClick={() => { setMoreOpen((v) => !v); setShowSettings(false); }}
            className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full text-violet-500/80 hover:bg-violet-50/80 touch-manipulation"
            aria-label="More"
            aria-expanded={moreOpen}
            title="More"
          >
            <MoreHorizontal className="w-[22px] h-[22px]" />
          </button>
        </div>
      </header>
      <AnimatePresence>
        {moreOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="relative z-20 px-4 pb-2"
          >
            <div className="max-w-lg mx-auto rounded-2xl glass-strong p-2 shadow-lg wl-more-menu">
              <button type="button" onClick={() => { setMoreOpen(false); setShowSettings(true); }} className="wl-more-item">
                <SettingsIcon className="w-4 h-4" /> Settings
              </button>
              {activeThread && activeThread.messages.length > 1 && (
                <button type="button" onClick={() => { setMoreOpen(false); setFindOpen((o) => !o); }} className="wl-more-item">
                  <SearchIcon className="w-4 h-4" /> Search this chat
                </button>
              )}
              {activeThread && activeThread.messages.some((m) => m.role === "user") && (
                <button
                  type="button"
                  onClick={() => { setMoreOpen(false); void shareChat(activeThread.title, activeThread.messages, displayName, document.documentElement.classList.contains("dark")).then((r) => { if (r === "downloaded") { setShareNote("Saved as a web page"); setTimeout(() => setShareNote(null), 2500); } }); }}
                  className="wl-more-item"
                >
                  <Share2 className="w-4 h-4" /> Share this conversation
                </button>
              )}
              <button type="button" onClick={() => { setMoreOpen(false); doShare(); }} className="wl-more-item">
                <Gift className="w-4 h-4" /> Share Wilson with a friend{stars > 0 ? ` · ✦${stars}` : ""}
              </button>
              <button
                type="button"
                onClick={() => { primePlayback(); if (settings.voiceEnabled) stopSpeaking(); setSettings((s) => ({ ...s, voiceEnabled: !s.voiceEnabled })); }}
                className="wl-more-item"
              >
                {settings.voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                {settings.voiceEnabled ? "Voice on" : "Voice off"}
              </button>
              <button type="button" onClick={toggleTheme} className="wl-more-item">
                {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {theme === "dark" ? "Light theme" : "Dark theme"}
              </button>
              {isAdmin && (
                <button type="button" onClick={() => { setMoreOpen(false); setShowAdmin(true); }} className="wl-more-item">
                  <Sparkles className="w-4 h-4" /> Architect
                </button>
              )}
              <button type="button" onClick={() => setFieldOpen((v) => !v)} className="wl-more-item" aria-expanded={fieldOpen}>
                <Sparkles className="w-4 h-4" /> Wilson Field
                <ChevronDown className={`w-4 h-4 ml-auto transition-transform ${fieldOpen ? "rotate-180" : ""}`} />
              </button>
              {fieldOpen && (
                <div className="px-3 pb-2 pt-0 text-[12px] text-violet-800/80 wl-thin space-y-0.5">
                  <div>Mood: {vibe}{heard ? ` · I heard you sounding ${heard.tag}` : ""}</div>
                  <div>Dream: {loadProfile().dream || "Still dreaming…"}</div>
                  <div>Talking with: {speakerProfile?.name || personName || displayName || "a new person"}</div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="relative z-20 px-4 pb-3"
          >
            <div className="max-w-lg mx-auto rounded-2xl glass-strong p-4 space-y-3 shadow-lg max-h-[70dvh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-violet-950/90">Settings</h3>
                <button type="button" onClick={() => setShowSettings(false)} className="text-violet-400 hover:text-violet-600" aria-label="Close settings"><X className="w-4 h-4" /></button>
              </div>
              <div className="rounded-xl border border-violet-200/60 p-3">
                {acctUser ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] text-violet-900/90 min-w-0 truncate">Signed in as <b className="font-medium">{acctUser.username}</b>{acctUser.architect ? " · 🛡 Architect" : acctUser.beta ? " · ✦ beta" : ""}</p>
                      <button type="button" onClick={() => { setShowSettings(false); location.hash = "#account"; }} className="shrink-0 text-[13px] px-3 py-1.5 rounded-xl bg-violet-100/80 text-violet-800">Account</button>
                    </div>
                    <p className="text-[11px] text-violet-700/70 mt-1">{syncNote ?? "Your chats are saved to your account."}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[13px] text-violet-900/90">Sign in to keep your chats safe and pick them up on any device.</p>
                    <div className="flex gap-2 mt-2">
                      <button type="button" onClick={() => { setShowSettings(false); location.hash = "#signin"; }} className="flex-1 text-[13px] px-3 py-2 rounded-xl bg-violet-500 text-white">Sign in</button>
                      <button type="button" onClick={() => { setShowSettings(false); location.hash = "#signup"; }} className="flex-1 text-[13px] px-3 py-2 rounded-xl bg-violet-100/80 text-violet-800">Create account</button>
                    </div>
                    <p className="text-[11px] text-violet-700/70 mt-1">Without an account, chats stay only on this device.</p>
                  </>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[13px]">
                  <button type="button" className="text-violet-700 hover:underline" onClick={() => { setShowSettings(false); location.hash = "#room"; }}>💬 Community room</button>
                  <button type="button" className="text-violet-700 hover:underline" onClick={() => { setShowSettings(false); location.hash = "#message"; }}>✉️ Message the Architect</button>
                  {!acctUser?.architect && <button type="button" className="text-violet-700 hover:underline" onClick={() => { setShowSettings(false); location.hash = "#beta"; }}>✨ Beta testing</button>}
                  <a href={CASH_APP_URL} target="_blank" rel="noopener" className="text-violet-700 hover:underline" onClick={() => setShowSettings(false)}>☕ Buy Wilson a coffee</a>
                </div>
              </div>
              {isAdmin && (
                <div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => { setShowSettings(false); setShowAdmin(true); }} className="flex-1 text-left text-[13px] px-3 py-2 rounded-xl bg-violet-100/60 hover:bg-violet-100 text-violet-800">Open Architect view</button>
                    <button type="button" onClick={() => { setShowSettings(false); location.hash = "#architect"; }} className="flex-1 text-left text-[13px] px-3 py-2 rounded-xl bg-violet-100/60 hover:bg-violet-100 text-violet-800">🛡 Dashboard</button>
                    <button type="button" onClick={() => { setShowSettings(false); openTerminalHash(); }} className="flex-1 text-left text-[13px] px-3 py-2 rounded-xl bg-violet-100/60 hover:bg-violet-100 text-violet-800">Wilson's Terminal</button>
                  </div>
                  <label className="flex items-start gap-2 text-[12px] text-violet-800/80 mt-2">
                    <input type="checkbox" className="mt-0.5" checked={nightly} onChange={(e) => { const on = e.target.checked; setNightly(on); setNightlyOptIn(on); if (on) void syncLoops(loadStateOfYou().summary); }} />
                    <span>Nightly notes — Wilson thinks about your open loops overnight and leaves you a short note. (Shares only your open loops with Wilson's server.)</span>
                  </label>
                </div>
              )}


              <div className="space-y-1.5">
                <button type="button" onClick={() => { setExportNote("Preparing…"); void downloadChatExport(threadsRef.current).then((n) => setExportNote(n ? `Saved ${n} chat${n === 1 ? "" : "s"} from this device.` : "No chats on this device yet.")).catch(() => setExportNote("Couldn't export — try again.")); }} className="w-full flex items-center justify-center gap-2 text-[14px] px-3 py-2.5 rounded-xl bg-violet-100/80 text-violet-800"><Download className="w-4 h-4" />Export my chats</button>
                <p className="text-[11px] text-violet-700/70">{exportNote ?? "Downloads every chat on this device as one file. Nothing is uploaded."}</p>
              </div>

              <div className="space-y-1.5">
                <p className="text-[12px] text-violet-700/70">Tell Jenny what's working and what isn't — she reads every one.</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setShowSettings(false); setFeedback({ type: "problem" }); }} className="flex-1 text-[14px] px-3 py-2.5 rounded-xl bg-violet-500 text-white">Report a problem</button>
                  <button type="button" onClick={() => { setShowSettings(false); setFeedback({ type: "suggestion" }); }} className="flex-1 text-[14px] px-3 py-2.5 rounded-xl bg-violet-100/80 text-violet-800">Suggest an idea</button>
                </div>
                <button type="button" onClick={doShare} className="w-full flex items-center justify-center gap-2 text-[14px] px-3 py-2.5 rounded-xl bg-gradient-to-r from-fuchsia-500/15 via-violet-500/15 to-amber-400/20 text-violet-800"><Gift className="w-4 h-4" />Share Wilson with a friend{stars > 0 ? ` · ✦${stars}` : ""}</button>
                {!isInstalled() && <button type="button" onClick={() => { setShowSettings(false); setInstallOpen(true); }} className="w-full text-[14px] px-3 py-2.5 rounded-xl bg-violet-100/80 text-violet-800">Add Wilson to your Home Screen</button>}
                <p className="text-[12px] text-violet-700/80"><button type="button" onClick={goHome} aria-label="Wilson home" className="underline-offset-2 hover:underline">Wilson + The Only One</button> · <span className="italic">Imagination becomes intelligence™</span></p>
                <p className="text-[11px] text-violet-500/70">Version {APP_VERSION} · build {__BUILD_ID__} · {new Date(__BUILD_AT__).toLocaleDateString([], { month: "short", day: "numeric" })} {new Date(__BUILD_AT__).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
              </div>
              <div className="pt-2 border-t border-violet-200/40 text-[13px] text-violet-800/90">
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={pushOn} onChange={(e) => {
                    const on = e.target.checked; setPushMsg(on ? "Turning on…" : null);
                    if (on) void enablePush().then((err) => { setPushOn(!err); setPushMsg(err); });
                    else void disablePush().then(() => setPushOn(false));
                  }} />
                  <span>Notifications from Wilson — reminders{isAdmin ? " and nightly notes" : ""}, even when the app is closed.</span>
                </label>
                {isIOS() && !isStandalone() && <p className="text-[12px] text-violet-700/70 mt-1 leading-[1.6]">On iPhone (iOS 16.4 or newer): tap Share → Add to Home Screen, open Wilson from the Home Screen, then turn this on.</p>}
                {!pushSupported() && !isIOS() && <p className="text-[12px] text-violet-700/70 mt-1">This browser can't show notifications.</p>}
                {pushMsg && <p className="text-[12px] text-violet-700/80 mt-1 leading-[1.6]">{pushMsg}</p>}
              </div>



              {/* Voice + name settings (persisted locally) */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={toggleTheme} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full glass text-[12px] text-violet-800/80">
                    {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}{theme === "dark" ? "Light" : "Dark"}
                  </button>
                  <button type="button" onClick={() => setSettings((s) => ({ ...s, voiceEnabled: !s.voiceEnabled }))} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full glass text-[12px] text-violet-800/80">
                    {settings.voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}{settings.voiceEnabled ? "Voice on" : "Voice off"}
                  </button>
                </div>
                <label className="block">
                  <span className="text-[11px] text-violet-700/60">Your name</span>
                  <input
                    value={settings.displayName}
                    onChange={(e) => setSettings((s) => ({ ...s, displayName: e.target.value }))}
                    placeholder={acctUser && !acctUser.architect ? "Your name" : "Jenny"}
                    className="mt-1 w-full rounded-xl px-3 py-2 text-[14px] bg-white/70 border border-violet-200/60 outline-none focus:ring-2 focus:ring-violet-300/50 text-violet-950"
                  />
                </label>
                <label className="flex items-center gap-2 text-[12px] text-violet-800/80">
                  <input type="checkbox" checked={voiceId} onChange={(e) => { const on = e.target.checked; if (on) recordConsent("yes"); setSettings((s) => ({ ...s, voiceRecognition: on })); }} />
                  Know who's talking
                </label>
                {(voiceProfiles.length > 0 || voiceConsent) && (
                  <button type="button" className="text-[12px] underline text-rose-500 text-left" onClick={() => { if (confirm("Erase the voice data Wilson saved on this device?")) eraseVoiceData(); }}>Erase my voice data</button>
                )}
                <label className={`flex items-start gap-2 text-[12px] ${wakeOk.ok ? "text-violet-800/80" : "text-violet-800/40"}`}>
                  <input type="checkbox" className="mt-0.5" disabled={!wakeOk.ok} checked={wakeOn} onChange={(e) => { const on = e.target.checked; if (on && voiceConsent === null) setAskVoiceConsent(true); setSettings((s) => ({ ...s, wakeWord: on })); }} />
                  <span>Listen for “Hey Wilson” (while Wilson is open on screen){wakeOk.ok ? " — uses your browser's speech recognition; in Chrome, Google processes the audio." : ""}</span>
                </label>
                {!wakeOk.ok && <p className="text-[12px] text-violet-700/70 leading-[1.6]">{wakeOk.reason}</p>}
                <details className="text-[12px] text-violet-800/80 leading-[1.7]">
                  <summary className="cursor-pointer select-none">Use Siri to open Wilson (iPhone)</summary>
                  <ol className="list-decimal pl-5 mt-1 space-y-0.5">
                    <li>Open the <b>Shortcuts</b> app.</li>
                    <li>Tap <b>+</b> to make a new shortcut.</li>
                    <li>Tap <b>Add Action</b>, search <b>Open URLs</b>, and add it.</li>
                    <li>Set the URL to <b>https://butterflyeffect007.github.io/Wilson/</b></li>
                    <li>Name the shortcut <b>Wilson</b> and tap Done.</li>
                    <li>Now say <b>“Hey Siri, Wilson”</b> to open him.</li>
                  </ol>
                </details>
                <label className="flex items-center gap-2 text-[12px] text-violet-800/80">
                  <input type="checkbox" checked={settings.emotionDetection} onChange={(e) => setSettings((s) => ({ ...s, emotionDetection: e.target.checked }))} />
                  Notice my mood
                </label>
                <label className="flex items-center gap-2 text-[12px] text-violet-800/80">
                  <input type="checkbox" checked={settings.longMemory} onChange={(e) => setSettings((s) => ({ ...s, longMemory: e.target.checked }))} />
                  Remember things
                </label>
                <div className="pt-2">
                  <button type="button" className="underline text-[12px] text-violet-700/80" onClick={() => setSoyOpen((o) => !o)}>{soyOpen ? "Hide" : "What Wilson knows about how you're doing"}</button>
                  {soyOpen && (
                    <div className="mt-2 rounded-xl bg-violet-100/50 p-3 text-[14px] leading-[1.7] text-violet-950/90 space-y-2">
                      <p className="text-[12px] text-violet-700/70">Kept on this device, and saved to your account when you are signed in so it can follow you to another phone. Wilson uses it to match your energy, not to repeat it back. Updates about every 12 messages and when you leave.</p>
                      {soyDraft === null ? (
                        <div className="whitespace-pre-wrap">{soy.summary || "Nothing yet — it fills in as you talk."}</div>
                      ) : (
                        <textarea value={soyDraft} onChange={(e) => setSoyDraft(e.target.value)} rows={9} className="w-full rounded-lg p-2 text-[14px] leading-[1.7] bg-white/80 border border-violet-200/60 text-violet-950" />
                      )}
                      {localSignals(soy).length > 0 && <div className="text-[12px] text-violet-700/70">Right now: {localSignals(soy).join(" ")}</div>}
                      {soy.updatedAt && <div className="text-[11px] text-violet-500/70">Updated {new Date(soy.updatedAt).toLocaleString()}{soy.editedByUser ? " · edited by you" : ""}</div>}
                      <div className="flex gap-3 text-[13px]">
                        {soyDraft === null
                          ? <button type="button" className="underline" onClick={() => setSoyDraft(soy.summary)}>Edit</button>
                          : <><button type="button" className="underline" onClick={() => { editStateSummary(soyDraft); setSoyDraft(null); }}>Save</button><button type="button" className="underline" onClick={() => setSoyDraft(null)}>Cancel</button></>}
                        <button type="button" className="underline text-rose-500" onClick={() => { if (confirm("Clear everything Wilson knows about how you're doing?")) { clearStateOfYou(); setSoyDraft(null); } }}>Clear</button>
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <button type="button" className="underline text-[12px] text-violet-700/80" onClick={() => setQmemOpen((o) => !o)}>{qmemOpen ? "Hide" : "What Wilson remembers about you"}</button>
                  {qmemOpen && (() => {
                    const rows: { k: string; kind: "intent" | "pacing" | "thread" | "recap"; key: string; text: string }[] = [
                      ...(qmem.intent ? [{ k: "i", kind: "intent" as const, key: "", text: `What you're aiming for: ${qmem.intent}` }] : []),
                      ...qmem.pacing.map((p, i) => ({ k: `p${i}`, kind: "pacing" as const, key: p, text: `How you like it: ${p}` })),
                      ...qmem.threads.map((t) => ({ k: t.id, kind: "thread" as const, key: t.id, text: `${t.title} (${t.status}, ${t.date})${t.decision ? ` · decided: ${t.decision}` : ""}${t.next ? ` · next: ${t.next}` : ""}` })),
                      ...qmem.recaps.map((r) => ({ k: r.id, kind: "recap" as const, key: r.id, text: `${r.date} · ${r.text}` })),
                    ];
                    return (
                      <div className="mt-1 rounded-xl bg-violet-100/50 p-3 text-[12px] text-violet-900/90 space-y-1.5">
                        <p className="text-[11px] text-violet-700/70">Kept on this device, and saved to your account when you are signed in so it can follow you to another phone. Wilson uses it to pick up where you left off; he won't read it back to you.</p>
                        {rows.length === 0 && <div className="text-violet-500/70">Nothing yet. It fills in quietly as you talk.</div>}
                        <div className="max-h-40 overflow-y-auto space-y-1">
                          {rows.map((r) => (
                            <div key={r.k} className="flex gap-2 justify-between">
                              <span className="text-[11px]">{r.text}</span>
                              <button type="button" className="text-rose-500" aria-label="Forget this" onClick={() => deleteQuietItem(r.kind, r.key)}>✕</button>
                            </div>
                          ))}
                        </div>
                        <div className="flex gap-3 text-[12px]">
                          <button type="button" className="underline" onClick={exportQuietMemory}>Export</button>
                          <button type="button" className="underline text-rose-500" onClick={() => { if (confirm("Clear what Wilson remembers about you?")) clearQuietMemory(); }}>Clear</button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <label className="flex items-center gap-2 text-[12px] text-violet-800/80">
                  <input type="checkbox" checked={settings.suggestions} onChange={(e) => setSettings((s) => ({ ...s, suggestions: e.target.checked }))} />
                  Gentle suggestions (now and then)
                </label>
                <div className="text-[12px] text-violet-800/80">
                  <span className="text-[11px] text-violet-700/60">What Wilson's learned</span>
                  <div className="mt-1 max-h-32 overflow-y-auto space-y-1">
                    {lessons.length === 0 && <div className="text-[11px] text-violet-500/60">Nothing yet. Correct him anytime ("call me Jenny", "be shorter about…").</div>}
                    {lessons.map((l) => (
                      <div key={l.id} className="flex gap-2 justify-between">
                        <span className="text-[11px]">{l.text}</span>
                        <button type="button" className="text-rose-500" aria-label="Delete lesson" onClick={() => setLessons(deleteLesson(l.id))}>✕</button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="text-[12px] text-violet-800/80">
                  <button type="button" className="underline" onClick={() => void listMemories().then(setMemories).catch(() => setMemories([]))}>{memories ? "Refresh memories" : "View memories"}</button>
                  {" · "}
                  <button type="button" className="underline text-rose-500" onClick={() => { if (confirm("Clear all of Wilson's long-term memories?")) void clearMemories().then(() => setMemories([])); }}>Clear all</button>
                  {memories && (
                    <div className="mt-1 max-h-40 overflow-y-auto space-y-1">
                      {memories.length === 0 && <div className="text-violet-500/60">No memories yet.</div>}
                      {[...memories].sort((a, b) => b.ts.localeCompare(a.ts)).map((m) => (
                        <div key={m.id} className="flex gap-2 justify-between">
                          <span className="text-[11px]">{m.ts.slice(0, 10)} · {m.text}</span>
                          <button type="button" className="text-rose-500" onClick={() => void deleteMemory(m.id).then(() => setMemories((v) => v?.filter((x) => x.id !== m.id) ?? null))}>✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <label className="flex items-center gap-2 text-[12px] text-violet-800/80">
                  <input type="checkbox" checked={settings.showHeard} onChange={(e) => setSettings((s) => ({ ...s, showHeard: e.target.checked }))} />
                  Show mood label
                </label>
                <label className="flex items-center gap-2 text-[12px] text-violet-800/80">
                  <input type="checkbox" checked={Boolean(settings.dyslexiaFont)} onChange={(e) => setSettings((s) => ({ ...s, dyslexiaFont: e.target.checked }))} />
                  Dyslexia font
                </label>
                {voiceProfiles.length > 0 && (
                  <div className="text-[12px] text-violet-800/80">
                    <span className="text-[11px] text-violet-700/60">Voices</span>
                    {voiceProfiles.map((p) => (
                      <div key={p.id} className="flex items-center justify-between">
                        <span>{p.name || "Unnamed"}</span>
                        <button type="button" className="text-rose-500 underline" onClick={() => { setVoiceProfiles((v) => v.filter((x) => x.id !== p.id)); if (speaker?.id === p.id) setSpeaker(null); }}>Delete</button>
                      </div>
                    ))}
                  </div>
                )}
                <label className="flex items-center gap-2 text-[12px] text-violet-800/80">
                  <input
                    type="checkbox"
                    checked={settings.voiceEnabled}
                    onChange={(e) => setSettings((s) => ({ ...s, voiceEnabled: e.target.checked }))}
                  />
                  Auto-speak replies (otherwise tap Play on a reply; saves the daily voice allowance)
                </label>
                <VoicePicker />
                <details className="text-[12px] text-violet-800/80">
                  <summary className="cursor-pointer select-none">Voice test</summary>
                  <div className="flex items-center gap-2 mt-1">
                    <button type="button" onClick={() => voiceTest()} className="rounded-full px-3 py-1 text-[12px] text-violet-100 bg-violet-700/70 touch-manipulation">Try voice</button>
                    <span className="text-[10px] text-violet-500/80 break-all">{voiceDebug.lastEvent || "not tested yet"}</span>
                  </div>
                  {voiceDebug.lastError && <p className="text-[10px] text-rose-500/80 break-all">Last voice error: {voiceDebug.lastError}</p>}
                  <PuckStatus />
                </details>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 overflow-hidden flex flex-col relative z-10">
        {findOpen && activeThread && (
          <div className="relative z-20 px-4 pb-2">
            <div className="max-w-2xl mx-auto flex items-center gap-2 rounded-2xl glass-strong px-3 py-2">
              <SearchIcon className="w-4 h-4 text-violet-400 shrink-0" />
              <input autoFocus value={findQ} onChange={(e) => setFindQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setFindIdx((i) => i + (e.shiftKey ? -1 : 1)); } if (e.key === "Escape") setFindOpen(false); }} placeholder="Find in this chat" aria-label="Find in this chat" className="flex-1 min-w-0 bg-transparent outline-none text-[16px] text-violet-950" />
              <span className="text-[13px] text-violet-700/70 tabular-nums whitespace-nowrap" aria-live="polite">{findTerm ? (findCount ? `${(((findIdx % findCount) + findCount) % findCount) + 1} of ${findCount}` : "No matches") : ""}</span>
              <button type="button" disabled={!findCount} onClick={() => setFindIdx((i) => i - 1)} aria-label="Previous match" className="p-1.5 rounded-full text-violet-500 disabled:opacity-30"><ChevronUp className="w-5 h-5" /></button>
              <button type="button" disabled={!findCount} onClick={() => setFindIdx((i) => i + 1)} aria-label="Next match" className="p-1.5 rounded-full text-violet-500 disabled:opacity-30"><ChevronDown className="w-5 h-5" /></button>
              <button type="button" onClick={() => { setFindOpen(false); setFindQ(""); }} aria-label="Close search" className="p-1.5 rounded-full text-violet-400"><X className="w-4 h-4" /></button>
            </div>
          </div>
        )}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          data-chat-scroller
          className="flex-1 overflow-y-auto px-4"
        >
          {isHome ? (
            <div className="min-h-full flex flex-col items-center justify-center pt-[clamp(1.25rem,5dvh,3.5rem)] pb-6 max-w-md mx-auto">
              <motion.div
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 120, damping: 18 }}
                className="relative mb-[clamp(1.25rem,4dvh,2.75rem)]"
              >
                <div className="relative">
                  <ErrorBoundary label="the orb" compact><WilsonOrb size="lg" vibe={vibe} isThinking={thinking} interactive onTap={() => { if (wilsonSpeaking || voiceActive) { stopSpeaking(); setPlayMsg(null); } primePlayback(); }} onLongPress={() => { if (!stt.listening && stt.supported && settings.voiceRecognition && voiceConsent === null) { setAskVoiceConsent(true); return; } if (!stt.listening && stt.supported) { primePlayback(); stopSpeaking(); if (voiceId || settings.emotionDetection) void startCapture().catch(() => {}); stt.toggle(); } }} /></ErrorBoundary>
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 }}
                className="text-center space-y-2 mb-8"
              >
                <h2 className="wl-thin text-[27px] text-violet-950/85 tracking-tight">
                  {personName ? `${greeting}, ${personName}` : greeting}
                  <span className="ml-1.5 text-pink-400">♡</span>
                </h2>
                <p className="text-[13px] text-violet-700/55 wl-thin tracking-wide">
                  Imagination becomes intelligence™
                </p>
              </motion.div>
            </div>
          ) : (
            <div className="max-w-lg mx-auto w-full py-4 space-y-4">
              <div className="flex justify-center pt-1 pb-2"><WilsonOrb size="mdx" vibe={vibe} isThinking={thinking} interactive /></div>
              {messages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`group flex gap-3 items-start ${msg.role === "user" ? "justify-end" : ""}`}
                >
                  {msg.role === "assistant" && <WilsonOrb size="sm" vibe={vibe} isThinking={streamingId === msg.id} />}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedMsgId((id) => id === msg.id ? null : msg.id)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedMsgId((id) => id === msg.id ? null : msg.id); } }}
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-[17px] leading-[1.6] transition-opacity duration-300 ${
                      msg.role === "assistant" ? "msg-wilson" : "msg-user"
                    }`}
                  >
                    <div className={`${msg.role === "assistant" ? "wl-assistant-copy" : "text-violet-950/90"} whitespace-pre-wrap break-words`}>
                      <ErrorBoundary label="this message" compact><Markdown text={msg.content} highlight={findTerm} /></ErrorBoundary>
                      {streamingId === msg.id && (
                        <span className="inline-block w-1.5 h-4 align-middle bg-violet-400/70 animate-pulse ml-0.5" />
                      )}
                    </div>
                    {msg.role === "assistant" && !!msg.actions?.length && streamingId !== msg.id && (
                      <ErrorBoundary label="action cards" compact><ActionCards actions={msg.actions} /></ErrorBoundary>
                    )}
                    {msg.role === "assistant" && msg.degraded && streamingId !== msg.id && (
                      <p className="msg-degraded">Backup brain for this reply — I may be a little less sharp than usual.</p>
                    )}
                    {/* Always visible: iPhones have no hover, and a hidden row still caught taps (PR #47 hid it). */}
                    <div className="flex items-center gap-3 mt-1.5 text-[10px] text-violet-400/60">
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      {streamingId !== msg.id && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); copyMessage(msg); }}
                          className="flex items-center justify-center p-1 hover:text-violet-600"
                          aria-label="Copy message"
                        >
                          {copiedId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        </button>
                      )}
                      {streamingId !== msg.id && msg.role === "assistant" && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); toggleMessageVoice(msg); }}
                          className="flex items-center justify-center p-1 hover:text-violet-600 touch-manipulation"
                          aria-label={playMsg?.id === msg.id ? "Stop Wilson speaking" : "Play this message"}
                        >
                          {playMsg?.id === msg.id
                            ? playMsg.phase === "loading"
                              ? <Loader2 className="w-3 h-3 animate-spin" />
                              : <Square className="w-3 h-3" />
                            : <Play className="w-3 h-3" />}
                        </button>
                      )}
                      {streamingId !== msg.id && msg.role === "assistant" && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); const i = messages.findIndex((m) => m.id === msg.id); const prev = [...messages.slice(0, i)].reverse().find((m) => m.role === "user"); setFeedback({ type: "problem", reply: msg.content, context: prev?.content }); }}
                          className="flex items-center justify-center p-1 hover:text-violet-600 touch-manipulation"
                          aria-label="Send this reply to Jenny"
                          title="Send to Jenny"
                        >
                          <SendIcon className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  {msg.role === "user" && (
                    <div className="user-avatar w-9 h-9 flex-shrink-0 rounded-full flex items-center justify-center text-[14px] font-light select-none" aria-hidden="true">
                      {(personName || displayName || "?").trim().charAt(0).toUpperCase()}
                    </div>
                  )}
                </motion.div>
              ))}

              {thinking && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex justify-start pl-1"
                  aria-live="polite"
                  aria-label="Wilson is thinking"
                >
                  <span className="wl-think-dots" aria-hidden="true"><i /><i /><i /></span>
                </motion.div>
              )}

              {lastFailed && !busy && lastFailed.threadId === activeId && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={retryLast}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full glass text-[12px] text-violet-700/80 hover:bg-white/70"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Retry
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="relative z-30 px-4 pt-2 pb-[max(0.5rem,calc(max(1.25rem,env(safe-area-inset-bottom))-var(--kb-inset,0px)))]">
          <div className="max-w-lg mx-auto">
            {voiceId && speaker && (speaker.isNew || correcting) && (
              <form onSubmit={(e) => { e.preventDefault(); correcting ? correctSpeaker(nameDraft) : nameSpeaker(nameDraft); }} className="flex items-center gap-2 mb-1.5 px-2 text-[12px] text-violet-700/80">
                <span>{correcting ? "Who is this, then?" : "Who am I talking to?"}</span>
                <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder="Name" className="flex-1 min-w-0 rounded-full px-2 py-0.5 bg-white/70 border border-violet-200/60 outline-none" />
                <button type="submit" className="text-violet-600 underline">Save</button>
                <button type="button" onClick={() => { setSpeaker(null); setCorrecting(false); }} className="text-violet-400">✕</button>
              </form>
            )}
            {voiceId && speaker && speakerProfile?.name && speaker.lowConfidence && !speaker.isNew && !correcting && (
              <p className="mb-1.5 px-2 text-[12px] text-violet-600/70">
                I think this is {speakerProfile.name}?{" "}
                <button type="button" className="underline" onClick={() => setSpeaker({ ...speaker, lowConfidence: false })}>Yes</button>{" · "}
                <button type="button" className="underline" onClick={() => setCorrecting(true)}>No</button>
              </p>
            )}
            {settings.showHeard && settings.emotionDetection && heard && (
              <p className="mb-1 px-2 text-[11px] text-violet-500/60">Heard: {heard.tag} ({Math.round(heard.confidence * 100)}%)</p>
            )}
            {showInstallHint && <InstallCard onClose={dismissInstallHint} />}
            {voiceStatus.state === "resting" && (
              <p className="mb-1.5 px-2 text-[12px] text-violet-600/70">Wilson's voice is resting (daily free limit){voiceStatus.reason ? `: ${voiceStatus.reason}` : ""}. Pick Brian or Andrew in Settings for a voice with no daily limit.</p>
            )}
            {voiceStatus.state === "preparing" && (
              <p className="mb-1.5 px-2 text-[12px] text-violet-600/70">Getting Wilson's voice ready…{voiceStatus.progress > 0 && voiceStatus.progress < 100 ? ` ${voiceStatus.progress}%` : ""} (one-time download, Wi-Fi is best)</p>
            )}
            {voiceStatus.state === "unavailable" && (
              <p className="mb-1.5 px-2 text-[12px] text-violet-600/70">Wilson's voice is down right now{voiceStatus.reason ? ` (${voiceStatus.reason})` : ""}. The full reply is in the text; tap Play on it to try again.</p>
            )}
            {voiceActive && (
              <div className="flex justify-center mb-1.5">
                <button type="button" onClick={() => { stopSpeaking(); setPlayMsg(null); }} className="flex items-center gap-1.5 px-3 py-1 rounded-full glass text-[12px] text-violet-700/80 touch-manipulation" aria-label="Stop Wilson's voice">
                  <Square className="w-3 h-3 fill-current" /> Stop voice
                </button>
              </div>
            )}
            {stt.error && <p className="text-[12px] text-rose-600 mb-1.5 px-2">{stt.error}</p>}
            <div className={`relative flex items-end gap-1.5 rounded-[1.6rem] glass-strong px-2 py-1.5 ${saving || stt.listening ? "wl-telemetry" : ""}`} title={stt.listening ? "Listening…" : saving ? "Saving…" : undefined}>
              {(saving || stt.listening) && <span className="sr-only" role="status">{stt.listening ? "Processing voice" : "Saving"}</span>}
              <button type="button" onClick={openCall} className="wl-talk-icon shrink-0 touch-manipulation" aria-label="Talk with Wilson: start a hands-free voice call" title="Talk with Wilson">
                <AudioLines className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => { setInput(e.target.value); if (settings.voiceEnabled) warmVoice(); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    stt.cancel();
                    void sendMessage();
                  }
                }}
                placeholder={stt.listening ? "Listening…" : "Type a message..."}
                enterKeyHint="send"
                className="flex-1 resize-none bg-transparent px-3 py-2.5 text-[16px] leading-6 text-violet-950 placeholder-violet-400/50 outline-none touch-manipulation"
              />
              <button
                type="button"
                onClick={() => {
                  if (!stt.listening && settings.voiceRecognition && voiceConsent === null) { setAskVoiceConsent(true); return; }
                  primePlayback(); stopSpeaking();
                  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
                  // iOS can't share the mic between getUserMedia and speech recognition reliably: skip voice ID capture there
                  if (!iOS && !stt.listening && (voiceId || settings.emotionDetection)) void startCapture().catch((e) => console.warn("[capture]", e));
                  if (!iOS && stt.listening) setTimeout(() => void stopCapture(), 3000);
                  if (!stt.listening) dictBaseRef.current = input; // keep anything already typed; dictation adds to it
                  stt.toggle();
                }}
                disabled={!stt.supported}
                className={`relative p-2 rounded-full transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center touch-manipulation disabled:opacity-40 ${
                  stt.listening ? "text-white bg-rose-500 wl-mic-live" : "glass text-violet-500/80"
                }`}
                aria-label={stt.listening ? "Stop listening" : "Talk to type"}
                aria-pressed={stt.listening}
                title={stt.supported ? (stt.listening ? "Listening… tap to stop" : "Tap to talk") : "Voice input isn't supported in this browser"}
              >
                <Mic className="w-[18px] h-[18px]" />
              </button>
              {busy ? (
                <button
                  type="button"
                  onClick={stopGenerating}
                  className="rounded-full min-w-[44px] min-h-[44px] flex items-center justify-center p-2.5 bg-gradient-to-br from-violet-400 via-fuchsia-400 to-cyan-400 text-white shadow-md touch-manipulation"
                  aria-label="Stop generating"
                  title="Stop (Esc)"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => { stt.cancel(); void sendMessage(); }}
                  disabled={!input.trim()}
                  className="rounded-full min-w-[44px] min-h-[44px] flex items-center justify-center p-2.5 bg-gradient-to-br from-fuchsia-400 via-violet-500 to-sky-400 text-white shadow-[0_0_16px_rgba(168,85,247,.55)] disabled:opacity-60 disabled:cursor-not-allowed touch-manipulation"
                  aria-label="Send"
                >
                  <Send className="w-4 h-4" />
                </motion.button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

