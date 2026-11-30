import type { OutreachState } from "./types";
/** Localhost screenshot mode only (?e2e_outreach=1). Never shown on the real site. */
const at = "2026-11-30T14:00:00.000Z";
export const EXAMPLE_STATE: OutreachState = {
  config: { stage: "social", formUrl: "", paused: false },
  traction: { approved: 0, sent: 0, replied: 0, declined: 0, pending: 3, postsSent: 0, suggest: null },
  declineReasons: ["Not a fit", "Too big for now", "Wrong topic", "Don't like the draft", "Already know them"],
  schedule: "Twice a day: about 8 AM and 7 PM Central. Up to 3 drafts per run.",
  queue: [
    { id: "a", runId: "r", rank: 1, createdAt: at, updatedAt: at, stage: "social", kind: "post_x", channel: "x", status: "pending", why: "Raw clip of Wilson's own words plus a free tester link. Lowest effort, highest signal.", text: "Truth and safety are physics, not style. That's Wilson, the AI I built to remember you and tell you the truth instead of flattering you. Try him free: https://butterflyeffect007.github.io/Wilson/", target: null, needsForm: true, history: [] },
    { id: "b", runId: "r", rank: 2, createdAt: at, updatedAt: at, stage: "social", kind: "tester", channel: "substack_dm", status: "pending", why: "She just wrote that she's tired of chatbots agreeing with her.", subject: "", text: "Hi! Your note about chatbots that just agree with you hit home...\n\nJenny Cox, founder of Wilson", target: { name: "Example Writer", org: "Example Notes", url: "https://substack.com/@example/note/c-1", source: "Substack search \"tired of chatbots agreeing with me\"" }, history: [] },
  ],
  log: [{ id: "r", at, trigger: "cron", stage: "social", drafted: 2, sent: 0, researched: [{ kind: "tester", source: "Substack search", checked: 8, kept: ["Example Writer — https://substack.com/@example/note/c-1"] }], skipped: [], errors: [], drafts: ["#1 post_x", "#2 tester → Example Writer"] }],
};
