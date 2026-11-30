import { WILSON_PROXY_URL } from "../App";
import { storedAdminKey } from "../lib/admin";
import { getToken } from "../accounts/store";
import { liveSignInForPreview } from "../lib/previewIsolation";

/** Architect key on this phone, or the signed-in Architect account session (the worker accepts either). */
const auth = () => storedAdminKey() || getToken() || "";
import type { OutreachState } from "./types";

async function call(path: string, body?: unknown): Promise<OutreachState & { status?: number }> {
  try {
    const res = await fetch(`${WILSON_PROXY_URL}/admin/outreach${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth()}`, ...(liveSignInForPreview() ? { "X-Wilson-Live-Auth": liveSignInForPreview() } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ...(data as OutreachState), status: res.status, error: res.ok ? undefined : (data as { error?: string }).error || (res.status === 401 ? "Sign in to Wilson as the Architect first (on the live app, in this same browser), then reopen this page." : `Wilson's server said ${res.status}.`) };
  } catch {
    return { error: "Couldn't reach Wilson's server." } as OutreachState;
  }
}
export const loadOutreach = () => call("");
export const runNow = () => call("/run", {});
export const itemAction = (id: string, action: string, extra: Record<string, string> = {}) => call("/item", { id, action, ...extra });
export const saveConfig = (c: Partial<OutreachState["config"]>) => call("/config", c);
