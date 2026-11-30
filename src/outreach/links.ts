import type { OutreachItem } from "./types";

/** What Approve opens. Nothing is ever sent by Wilson; this only prefills a draft for Jenny to send herself. */
export function sendLink(it: OutreachItem): { href: string; label: string; copyFirst: boolean } {
  const t = it.target;
  if (it.channel === "email" && t?.email) {
    const q = `subject=${encodeURIComponent(it.subject || "")}&body=${encodeURIComponent(it.text)}`;
    return { href: `mailto:${encodeURIComponent(t.email)}?${q}`, label: "Opens Mail with it filled in", copyFirst: false };
  }
  if (it.channel === "x") return { href: `https://x.com/intent/post?text=${encodeURIComponent(it.text)}`, label: "Opens X with the post filled in", copyFirst: false };
  if (it.channel === "substack") return { href: "https://substack.com/notes", label: "Copies it and opens Substack Notes", copyFirst: true };
  if (it.channel === "substack_dm" && t) return { href: t.url || t.profile || "https://substack.com", label: "Copies it and opens their Substack page", copyFirst: true };
  if (it.channel === "hn_reply" && t) return { href: t.url, label: "Copies it and opens their Hacker News comment", copyFirst: true };
  return { href: t?.url || "https://butterflyeffect007.github.io/Wilson/", label: "Copies it and opens the page", copyFirst: true };
}
export const isSafeHref = (h: string) => /^(https:\/\/|mailto:)/i.test(h);
