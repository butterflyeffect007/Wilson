export type OutreachStatus = "pending" | "approved" | "sent" | "replied" | "declined";
export type OutreachKind = "post_x" | "post_substack" | "tester" | "press" | "program" | "investor" | "followup";
export type OutreachTarget = {
  name: string; org?: string; url: string; email?: string | null; substack?: string; hn?: string; profile?: string;
  about?: string; why?: string; source?: string; live?: string; how?: string; key?: string;
};
export type OutreachItem = {
  id: string; runId: string; rank: number; createdAt: string; updatedAt: string; stage: string;
  kind: OutreachKind; channel: "x" | "substack" | "email" | "substack_dm" | "hn_reply" | "web";
  status: OutreachStatus; why: string; subject?: string; text: string; target: OutreachTarget | null;
  angle?: string; needsForm?: boolean; flagged?: string | null; edited?: boolean; declineReason?: string; followupOf?: string;
  history: { at: string; status: string; reason?: string }[];
};
export type OutreachRun = {
  id: string; at: string; trigger: string; stage: string; drafted: number; sent: number; note?: string;
  researched: { kind: string; source?: string; checked: number; kept: string[]; note?: string }[];
  skipped: string[]; errors: string[]; drafts?: string[];
};
export type OutreachState = {
  config: { stage: "social" | "testers" | "investors"; formUrl: string; paused: boolean };
  queue: OutreachItem[]; log: OutreachRun[];
  traction: { approved: number; sent: number; replied: number; declined: number; pending: number; postsSent: number; suggest: { stage: string; why: string } | null };
  declineReasons: string[]; schedule: string; error?: string;
};
