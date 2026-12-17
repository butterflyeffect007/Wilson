export type RootRunCompletion = {
  status: "done" | "error";
  code: number | null;
  ms: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  error?: string;
  finishedAt: number;
};

/** A completed Actions workflow is not a verified command result unless its exit marker was parsed. */
export function normalizeRootRunCompletion(data: Record<string, unknown>, now = Date.now()): RootRunCompletion {
  const code = typeof data.code === "number" ? data.code : null;
  const stdout = String(data.stdout || "");
  const stderr = String(data.stderr || "");
  const ms = Number(data.ms) || 0;
  const truncated = !!data.truncated;
  if (code === null) {
    const error = String(data.diagnostic || stderr || "The shell run completed without a verifiable exit code.");
    return { status: "error", code: null, ms, stdout, stderr, truncated, error, finishedAt: now };
  }
  return { status: "done", code, ms, stdout, stderr, truncated, finishedAt: now };
}
