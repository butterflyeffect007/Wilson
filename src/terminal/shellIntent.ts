/**
 * Detect when Jenny wants Wilson to actually DO something with commands or code
 * (run a script, check a site, install, clone, compute, build a tool) so the main chat can hand it
 * to the Terminal, where Wilson runs it on his own Linux computer. Pure (no imports) so it unit-tests directly.
 * App self-changes are checked first by isSelfFixIntent; plain questions and chat stay in chat.
 */
const FILLER = /\b(um+|uh+|erm|hmm+|okay|ok|hey|hi|yo|wilson|actually|basically|just)\b[,.]?\s*/gi;

// "$ ls -la" typed straight in.
const DOLLAR = /^\s*\$\s+\S/;
// Clearly about the shell, commands, or tooling.
const EXPLICIT = new RegExp(String.raw`\b(root shell|your shell|the shell|(in|on) (the |your )?(sandbox|vm|linux( box| machine| computer)?|terminal|command line|server)|linux command|terminal command|shell command|bash (script|command)|run (a |this |that |the |some |my |your )?(command|commands|script|scripts|code|program|shell|bash|python|node|test|tests|benchmark)|(and|then) run (it|that|this|them)|run it for me|run (a |an )?(speed ?test|scan|diagnostics?|health check)|execute (it|this|that|a|the)|apt(-get)? install|pip3? install|npm (install|i)|git clone|clone (the |my |a |this |that |butterflyeffect007|https?:)|docker (run|build|pull)|ffmpeg|curl\s|wget\s|ping\s|traceroute|nslookup|whois|compile (it|this|that|a|the|my)|benchmark (it|this|that|a|the))`, "i");
// "write / code / build … a script / program / tool …"
const CODE_TASK = /\b(write|code|build|make|create|generate|whip up)\b(\s+me)?[^.?!]{0,40}\b(script|program|python|bash|node(\.?js)?|javascript|typescript|rust|golang|c\+\+|function|scraper|crawler|bot|cli|command-line tool|tool|parser|api client)\b/i;
// Questions about his own machine ("what OS and how much disk do you have?").
const MACHINE = /\b(os|operating system|disk( space)?|storage space|cpu|cores|ram|kernel|uptime|ip address|python version|node version|linux version|ubuntu version)\b[^.?!]{0,40}\b(you|your)\b|\byour\b[^.?!]{0,20}\b(os|operating system|disk|cpu|ram|kernel|machine|computer|vm|sandbox|server|linux)\b/i;
// "check / test my site, port, DNS, SSL…"
const CHECK = /\b(check|test|scan|probe|measure|monitor|look up)\b[^?!\n]{0,60}?\b(website|site|url|server|port|ports|ssl|tls|cert(ificate)?|dns|domain|headers|latency|https?:\/\/\S+|[a-z0-9-]+\.(com|net|org|io|dev|app|ai|co)\b)/i;
// "compute / calculate … with code / python / the shell"
const COMPUTE = /\b(compute|calculate|crunch|simulate)\b[^.?!]{0,60}\b(with|using|in|via)\s+(code|python|a script|the shell|bash|node)\b/i;

// Conceptual questions stay in chat ("what is bash?", "how does docker work?") unless she asks him to run or check.
const CONCEPT = /^(what is|what's|whats|what are|explain|how does|how do (i|you|we|they)|why|tell me about|describe|define|who (made|invented|created)|is it true)\b/i;
const DOES_IT = /\b(run|execute|check|test|try|install|clone|compute|calculate)\b|\b(do you have|are you running|have you got|you'?re running|is your|on your)\b/i;

export function isShellIntent(text: string): boolean {
  const raw = String(text || "").trim();
  if (!raw) return false;
  if (DOLLAR.test(raw)) return true;
  const t = raw.replace(/[\u2018\u2019]/g, "'").replace(FILLER, " ").replace(/\s+/g, " ").replace(/^[\s,.!]+/, "").trim();
  if (!t) return false;
  if (CONCEPT.test(t) && !DOES_IT.test(t)) return false;
  return EXPLICIT.test(t) || CODE_TASK.test(t) || MACHINE.test(t) || CHECK.test(t) || COMPUTE.test(t);
}

const GOAL_KEY = "wilson_shell_goal_pending";
export function stashShellGoal(text: string): void {
  const t = String(text || "").trim();
  if (!t) return;
  try { sessionStorage.setItem(GOAL_KEY, t); } catch { /* ignore */ }
}
export function takeShellGoal(): string | null {
  try {
    const t = sessionStorage.getItem(GOAL_KEY);
    if (t) sessionStorage.removeItem(GOAL_KEY);
    return t && t.trim() ? t.trim() : null;
  } catch { return null; }
}

export const SHELL_HANDOFF = "On it. I'm doing that in my Terminal, where I can run real commands on my own Linux computer. You'll see each step as I go.";
