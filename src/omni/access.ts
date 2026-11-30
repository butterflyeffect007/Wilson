import { isE2EArchitect } from "../terminal/access";

export function isE2EOmni(): boolean {
  try {
    const host = location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]") return false;
    return /(?:^|[?&])e2e_omni=1(?:&|$)/.test(location.search) || isE2EArchitect();
  } catch {
    return false;
  }
}
