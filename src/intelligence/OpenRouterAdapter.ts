/**
 * OpenRouterAdapter — ModelAdapter for OpenRouter (OpenAI-compatible).
 * Supports one-shot generate() and streaming generateStream() with abort.
 */
import type { ModelAdapter, ModelCapabilities, ModelStatus } from "./ModelAdapter";
import type { ModelRequest } from "./ModelRequest";
import type { ModelResponse } from "./ModelResponse";
import { getToken } from "../accounts/store";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const STREAM_IDLE_TIMEOUT_MS = 45_000;

type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

export class OpenRouterError extends Error {
  readonly status: number;
  /** Set by the Wilson worker, e.g. "wilson_cap" when this visitor hit the daily usage cap. */
  readonly code?: string;
  /** The worker's own friendly sentence, when it sent one. */
  readonly friendly?: string;
  constructor(message: string, status: number, code?: string, friendly?: string) {
    super(message);
    this.name = "OpenRouterError";
    this.status = status;
    this.code = code;
    this.friendly = friendly;
  }
}

export interface StreamResult {
  text: string;
  finishReason?: string;
  model: string;
  /** Worker set X-Wilson-Degraded when a backup brain answered. */
  degraded?: string | null;
}


function rememberWilsonHeaders(response: Response): string | null {
  let degraded: string | null = null;
  try {
    const m = response.headers.get("X-Wilson-Model");
    if (m) localStorage.setItem("wilson_last_model", m);
    const d = response.headers.get("X-Wilson-Degraded");
    if (d) localStorage.setItem("wilson_last_degraded", d);
    else localStorage.removeItem("wilson_last_degraded");
    degraded = d;
  } catch { /* ignore */ }
  return degraded;
}


import { splitSystemContext, SYSTEM_MSG_MAX } from "../lib/systemSplit";
export { splitSystemContext } from "../lib/systemSplit";

export class OpenRouterAdapter implements ModelAdapter {
  private readonly apiKey: string;
  private readonly defaultModel: string;
  private readonly url: string;

  /** If proxyUrl is given, requests go to the Wilson proxy (key held server-side). */
  constructor(apiKey: string, defaultModel: string = "google/gemma-4-31b-it:free", proxyUrl?: string) {
    if (!apiKey && !proxyUrl) throw new Error("OpenRouter API key is required");
    this.apiKey = apiKey;
    this.url = proxyUrl ? proxyUrl.replace(/\/$/, "") + "/v1/chat/completions" : OPENROUTER_URL;
    this.defaultModel = defaultModel;
  }

  private buildMessages(request: ModelRequest): ChatMsg[] {
    // Keep the client in lockstep with src/caps.js in the private Worker.
    // The Worker accepts at most 160 messages, 8,000 chars per user/assistant
    // message, and 1,000,000 total message chars. Use 7,800-char chunks as margin.
    const MAX_MESSAGES = 160;
    const MAX_BODY_CHARS = 1_000_000;
    const chunk = (value: string): string[] => {
      const out: string[] = [];
      for (let offset = 0; offset < value.length; offset += SYSTEM_MSG_MAX) {
        out.push(value.slice(offset, offset + SYSTEM_MSG_MAX));
      }
      return out.length ? out : [""];
    };

    const system = splitSystemContext(request.systemContext).map((content) => ({ role: "system" as const, content }));
    const current = chunk(String(request.userInput ?? "")).map((content) => ({ role: "user" as const, content }));
    let totalChars = [...system, ...current].reduce((n, m) => n + m.content.length, 0);
    if (system.length + current.length > MAX_MESSAGES || totalChars > MAX_BODY_CHARS) {
      throw new OpenRouterError(
        "The current message and Wilson's system context exceed the chat gateway's request limits.",
        413,
        "wilson_request_too_large",
        "This message is too large to send together with Wilson's full operating context. Nothing was sent; shorten the current message and try again.",
      );
    }

    // Keep the newest contiguous history that fits. Older context is already
    // represented by Wilson's thread recap and local/archive memory.
    const kept: ChatMsg[] = [];
    const history = request.conversation ?? [];
    for (let i = history.length - 1; i >= 0; i--) {
      const message = history[i];
      if (message.role !== "system" && message.role !== "user" && message.role !== "assistant") continue;
      const parts = chunk(String(message.content ?? "")).map((content) => ({ role: message.role as ChatMsg["role"], content }));
      const nextCount = system.length + kept.length + parts.length + current.length;
      const nextChars = totalChars + parts.reduce((n, part) => n + part.content.length, 0);
      if (nextCount > MAX_MESSAGES || nextChars > MAX_BODY_CHARS) break;
      kept.unshift(...parts);
      totalChars = nextChars;
    }
    return [...system, ...kept, ...current];
  }

  private buildBody(request: ModelRequest, stream: boolean): Record<string, unknown> {
    const model = (request.metadata?.model as string | undefined) ?? this.defaultModel;
    const messages = this.buildMessages(request);

    const body: Record<string, unknown> = { model, messages, stream };
    // Background task marker for the Wilson proxy (it strips it; no stats/extra context on those calls).
    const task = request.metadata?.task;
    if (typeof task === "string" && this.url !== OPENROUTER_URL) body.wilson_task = task;
    const g = request.generation;
    if (g?.temperature !== undefined) body.temperature = g.temperature;
    if (g?.maxTokens !== undefined) body.max_tokens = g.maxTokens;
    if (g?.topP !== undefined) body.top_p = g.topP;
    return body;
  }

  private headers(): Record<string, string> {
    if (this.url !== OPENROUTER_URL) {
      // Architect device: send the admin key so the worker can attach live app stats (verified server-side).
      let k = ""; try { if (localStorage.getItem("wilson_is_admin") === "1") k = localStorage.getItem("wilson_architect_key") || ""; } catch { /* ignore */ }
      const hd: Record<string, string> = { "Content-Type": "application/json" };
      if (k) hd.Authorization = `Bearer ${k}`;
      // Signed-in account: lets the worker count active people (no message content is stored for this).
      const sess = getToken(); if (sess) hd["X-Wilson-Session"] = sess;
      return hd;
    }
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.apiKey}`,
      "HTTP-Referer": typeof window !== "undefined" ? window.location.origin : "https://wilson.app",
      "X-Title": "Wilson",
    };
  }

  private async fail(response: Response): Promise<never> {
    let detail = "", code: string | undefined;
    try {
      const data = await response.json();
      const error = data?.error;
      detail = typeof error === "string" ? error : (error?.message ?? data?.message ?? "");
      code = typeof error?.code === "string" ? error.code : undefined;
    } catch {
      /* ignore */
    }
    throw new OpenRouterError(
      `OpenRouter ${response.status}${detail ? ` — ${detail}` : ""}`,
      response.status,
      code,
      code === "wilson_cap" || response.status === 413 ? detail : undefined,
    );
  }

  async generate(request: ModelRequest, signal?: AbortSignal): Promise<ModelResponse> {
    const response = await fetch(this.url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(this.buildBody(request, false)),
      signal,
    });
    if (!response.ok) await this.fail(response);
    rememberWilsonHeaders(response);
    const data = await response.json();
    const choice = data.choices?.[0];
    return {
      text: choice?.message?.content ?? "",
      toolCalls: Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : undefined,
      model: data.model ?? this.defaultModel,
      provider: "openrouter",
      finishReason: choice?.finish_reason,
      usage: data.usage
        ? {
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
          }
        : undefined,
      metadata: { id: data.id, created: data.created },
    };
  }

  /** Streams SSE deltas. Abort via signal; partial text is returned on abort. */
  async generateStream(
    request: ModelRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
  ): Promise<StreamResult> {
    let text = "";
    let finishReason: string | undefined;
    let model = this.defaultModel;
    let degraded: string | null = null;

    const handleLine = (raw: string): boolean => {
      const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
      if (!line || line.startsWith(":") || !line.startsWith("data: ")) return false;
      const json = line.slice(6).trim();
      if (json === "[DONE]") { finishReason = finishReason || "stop"; return true; }
      let parsed: any;
      try {
        parsed = JSON.parse(json);
      } catch {
        return false; // partial JSON — ignore
      }
      if (parsed?.error) {
        // Mid-stream upstream error (e.g. Gemini UNAVAILABLE): keep the words we have
        // and mark the reply truncated so the app can auto-continue.
        if (text) { finishReason = finishReason || "length"; return true; }
        throw new OpenRouterError(parsed.error.message ?? "Stream error", Number(parsed.error.code) || 500);
      }
      if (parsed?.model) model = parsed.model;
      const choice = parsed?.choices?.[0];
      const delta: string | undefined = choice?.delta?.content;
      if (delta) {
        text += delta;
        onDelta(delta);
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      return false;
    };

    let activeReader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await fetch(this.url, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(this.buildBody(request, true)),
        signal,
      });
      if (!response.ok) await this.fail(response);
      degraded = rememberWilsonHeaders(response);
      if (!response.body) throw new OpenRouterError("Empty response body", 502);

      const reader = response.body.getReader();
      activeReader = reader;
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      while (!done) {
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        const readResult = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            idleTimer = setTimeout(() => reject(new OpenRouterError(
              "Wilson’s response stream stopped sending data.",
              504,
              "wilson_stream_idle",
              "The response stalled before it finished. Please retry; your conversation is still here.",
            )), STREAM_IDLE_TIMEOUT_MS);
          }),
        ]).finally(() => { if (idleTimer !== undefined) clearTimeout(idleTimer); });
        const { done: rDone, value } = readResult;
        if (rDone) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (handleLine(line)) {
            done = true;
            break;
          }
        }
      }
      if (!done && buffer.trim()) handleLine(buffer);
    } catch (e) {
      if ((e as Error).name === "AbortError") return { text, finishReason: "aborted", model, degraded };
      if (e instanceof OpenRouterError && e.code === "wilson_stream_idle" && activeReader) {
        void activeReader.cancel(e).catch(() => {});
      }
      // Mobile Safari can lose an SSE connection before the first token even when
      // the Worker/provider completed the request. Retry that case once without
      // streaming; never replay after text has appeared, which could duplicate it.
      if (!text && !signal?.aborted && (e instanceof TypeError || (e instanceof OpenRouterError && e.code === "wilson_stream_idle"))) {
        const fallback = await this.generate(request, signal);
        onDelta(fallback.text);
        return {
          text: fallback.text,
          finishReason: fallback.finishReason ?? "stop",
          model: fallback.model || model,
          degraded,
        };
      }
      throw e;
    }
    // Some mobile transports terminate SSE with a clean EOF before delivering
    // any token. Treat that as a failed stream and retry once via non-streaming,
    // just like a pre-token network error. Never replay after text was emitted.
    if (!text && !signal?.aborted) {
      const fallback = await this.generate(request, signal);
      onDelta(fallback.text);
      return {
        text: fallback.text,
        finishReason: fallback.finishReason ?? "stop",
        model: fallback.model || model,
        degraded,
      };
    }
    return { text, finishReason, model, degraded };
  }

  getCapabilities(): ModelCapabilities {
    return { streaming: true, toolCalling: true, vision: true };
  }

  getStatus(): ModelStatus {
    return { available: Boolean(this.apiKey) || this.url !== OPENROUTER_URL, provider: "openrouter", model: this.defaultModel };
  }
}

export default OpenRouterAdapter;
