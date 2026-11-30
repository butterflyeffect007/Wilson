import { cachedIsAdmin } from "../lib/admin";
import { isE2EArchitect } from "../terminal/access";
import { liveSignInForPreview } from "../lib/previewIsolation";

/** Localhost-only screenshot mode with example drafts: ?e2e_outreach=1 */
export function isE2EOutreach(): boolean {
  try {
    const host = location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]") return false;
    return /(?:^|[?&])e2e_outreach=1(?:&|$)/.test(location.search);
  } catch { return false; }
}
export function canOpenOutreach(isAdmin: boolean): boolean {
  // On a preview, her live sign-in lets the room try; the server still decides (read-only check with the live worker).
  return isAdmin || cachedIsAdmin() || isE2EArchitect() || isE2EOutreach() || !!liveSignInForPreview();
}
export function outreachHashOpen(): boolean {
  try { return location.hash.replace(/^#\/?/, "").split(/[?&]/)[0] === "outreach" || isE2EOutreach(); } catch { return false; }
}
export function openOutreachHash(): void { try { location.hash = "#outreach"; } catch { /* ignore */ } }
export function closeOutreachHash(): void {
  try {
    if (location.hash.replace(/^#\/?/, "").split(/[?&]/)[0] === "outreach") {
      history.replaceState(null, "", location.pathname + location.search);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
  } catch { /* ignore */ }
}
