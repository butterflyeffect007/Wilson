/** Files printed by a sandbox run as "@@WILSON-FILE <path>\n<base64>". Pure, unit-tested. */
export function parseFileBlocks(stdout: string): { path: string; content: string }[] {
  const out: { path: string; content: string }[] = [];
  const re = /^@@WILSON-FILE (\S+)\r?\n([A-Za-z0-9+/=]*)\r?$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(stdout || "")))) {
    try {
      const bin = atob(m[2]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      out.push({ path: m[1], content: new TextDecoder("utf-8", { fatal: true }).decode(bytes) });
    } catch { /* skip a cut-off or binary file */ }
  }
  return out;
}

/** Hide the base64 blobs when showing output on the phone. */
export function hideFileBlobs(stdout: string): string {
  return String(stdout || "").replace(/^(@@WILSON-FILE \S+)\r?\n[A-Za-z0-9+/=]*\r?$/gm, (_m, h) => `${h.replace("@@WILSON-FILE", "📄 captured")}`);
}
