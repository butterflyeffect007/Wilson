import { OpenRouterAdapter } from "../intelligence/OpenRouterAdapter";
import { composeRequest } from "../core/wilson/WilsonCore";
import { getPreferredEngine, DEFAULT_WILSON_POLICY } from "../core/wilson/WilsonPolicy";
import { extractRunnablePython } from "./pythonFence";
import type { Figure } from "./pyodideClient";

const WILSON_PROXY_URL: string =
  ((import.meta.env.VITE_WILSON_PROXY_URL as string | undefined)?.trim()) ||
  "https://wilson-proxy.butterflyeffect007.workers.dev";

export const MAX_PASSES = 8;

export const TERMINAL_SYSTEM = `You are Wilson in Wilson's Terminal — a real Python execution environment that runs on Jenny's phone via Pyodide.

What is already available and working:
- Real executable Python (not a toy). Code you write actually runs and produces real output.
- numpy, matplotlib, and micropip are ready.
- You can install pure-Python packages with: import micropip; await micropip.install("package_name")
- Figures from matplotlib render inline (use plt.show()).
- You can read and write files inside the Pyodide virtual filesystem for the current session.

Hard limits of this room (be honest about them):
- No unrestricted system shell, no git, no Node, no arbitrary native binaries.
- Network access is limited.
- The environment is the phone browser, so keep memory and script size reasonable.

How you work when Jenny asks for code:
1. Think first. Understand the goal. Prefer simple, correct, complete scripts.
2. Reply with one short sentence of intent, then exactly one complete fenced python block that is the full runnable script. No partial snippets. No other language fences.
3. The block is automatically inserted and executed. You will receive the real run result (stdout, stderr, success/failure, any figures).
4. If the run fails or the result is incomplete, diagnose from the actual error/output and send a full corrected script in the same format (one short sentence + one complete python fence).
5. If the run succeeds and meets the goal, stop generating code. Give a clear, concise summary of what the output shows or what was accomplished. Do not include a code block in a success summary.
6. Prefer self-contained scripts that print useful results or produce clear figures. Avoid scripts that only define functions with no execution.
7. Matplotlib text must stay ASCII-only (Pyodide font limitation).
8. You have at most ${MAX_PASSES} automatic passes. Use them to reach a working result, not to keep polishing after success.

Style:
- Direct and competent. No filler.
- When fixing, address the actual error from the run feedback, not a guessed one.
- When the goal is unclear, ask one precise clarifying question instead of guessing a large script.`;

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type LoopHooks = {
  onChat: (role: "user" | "wilson", text: string, replaceLast?: boolean) => void;
  onCode: (code: string) => void;
  typeCode: (code: string, signal: AbortSignal) => Promise<void>;
  run: (code: string) => Promise<{ ok: boolean; output: string; figures: Figure[]; error?: string }>;
  signal: AbortSignal;
};

export function makeTerminalAdapter(): OpenRouterAdapter {
  return new OpenRouterAdapter("", getPreferredEngine(DEFAULT_WILSON_POLICY).model, WILSON_PROXY_URL);
}

export function formatRunFeedback(pass: number, result: { ok: boolean; output: string; figures: Figure[]; error?: string }): string {
  const bits = [
    `Run result (pass ${pass} of ${MAX_PASSES}):`,
    result.ok ? "status: ok" : `status: error${result.error ? " — " + result.error : ""}`,
    result.figures.length ? `(${result.figures.length} figure${result.figures.length === 1 ? "" : "s"} rendered inline)` : "",
    result.output.trim() ? "output:\n" + result.output.trim() : "output: (none)",
  ].filter(Boolean);
  return bits.join("\n");
}

export async function askWilson(
  adapter: OpenRouterAdapter,
  userInput: string,
  conversation: ChatTurn[],
  onDelta: (full: string) => void,
  signal: AbortSignal,
): Promise<string> {
  const request = composeRequest(userInput, conversation, { isArchitect: true, personName: "Jenny" });
  request.systemContext = (request.systemContext ? request.systemContext + "\n\n" : "") + TERMINAL_SYSTEM;
  request.generation = { ...(request.generation ?? {}), temperature: 0.55, maxTokens: 2560 };
  let text = "";
  const result = await adapter.generateStream(request, (chunk) => {
    text += chunk;
    onDelta(text);
  }, signal);
  return result.text || text;
}

export async function runAgentLoop(
  adapter: OpenRouterAdapter,
  jennyText: string,
  hooks: LoopHooks,
  prior: ChatTurn[] = [],
): Promise<void> {
  const convo: ChatTurn[] = [...prior];
  hooks.onChat("user", jennyText);
  let userInput = jennyText;
  for (let pass = 1; pass <= MAX_PASSES; pass++) {
    if (hooks.signal.aborted) return;
    hooks.onChat("wilson", "", false);
    let reply = "";
    try {
      reply = await askWilson(adapter, userInput, convo, (full) => hooks.onChat("wilson", full, true), hooks.signal);
    } catch (err) {
      if (hooks.signal.aborted || (err as Error).name === "AbortError") return;
      hooks.onChat("wilson", "I couldn't reach my brain just then. Try again in a moment, or Run the editor yourself.", true);
      return;
    }
    if (hooks.signal.aborted) return;
    const spoken = reply.trim() || "…";
    hooks.onChat("wilson", spoken, true);
    convo.push({ role: "user", content: userInput });
    convo.push({ role: "assistant", content: spoken });
    const code = extractRunnablePython(spoken);
    if (!code) return;
    hooks.onCode("");
    await hooks.typeCode(code, hooks.signal);
    if (hooks.signal.aborted) return;
    const result = await hooks.run(code);
    if (hooks.signal.aborted) return;
    const feedback = formatRunFeedback(pass, result);
    if (pass >= MAX_PASSES) {
      // Last pass: if it failed, stop; if it worked, ask for a short summary with no more code.
      if (result.ok) {
        userInput = feedback + "\n\nThat was the last automatic pass. Briefly summarize what the output shows or what was accomplished. Do not include a code block.";
        try {
          hooks.onChat("wilson", "", false);
          const summary = await askWilson(adapter, userInput, convo, (full) => hooks.onChat("wilson", full, true), hooks.signal);
          hooks.onChat("wilson", summary.trim() || spoken, true);
        } catch {
          /* the run itself already succeeded */
        }
      }
      return;
    }
    userInput = feedback + (result.ok
      ? "\n\nIf this fully meets the goal, summarize the result in one or two clear sentences with no code block. If anything is still wrong or incomplete, send one short sentence and one complete corrected python fence."
      : "\n\nThe run failed or is incomplete. Diagnose from the actual error/output above and reply with one short sentence plus one complete fixed python fence.");
  }
}
