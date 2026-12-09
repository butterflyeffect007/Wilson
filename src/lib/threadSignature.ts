/**
 * Compact full-thread fingerprint used only for synchronization change detection.
 * It is deliberately not an integrity/security hash; server-side integrity is a separate layer.
 */
import type { StoredThread } from "../memory/LocalMemory";

export function threadSignature(thread: StoredThread): string {
  const source = JSON.stringify(thread);
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return source.length + ":" + (a >>> 0).toString(16) + ":" + (b >>> 0).toString(16);
}
