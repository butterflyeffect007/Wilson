/**
 * Detects when a user asks to pull up a map, forecast, article, or search.
 * Examples handled:
 * - "pull up the forecast for Dallas" -> kind: "forecast", query: "Dallas"
 * - "show me directions to Target" -> kind: "map", query: "Target"
 * - "open that article" -> kind: "article", query: "that article"
 * - "pull up Tesla stock" -> kind: "search", query: "Tesla stock"
 */

export type PullUpKind = "map" | "forecast" | "article" | "search";

export function detectPullUp(text: string): { kind: PullUpKind; query: string } | null {
  const clean = (text || "").trim();
  if (!clean) return null;

  // Match patterns like "pull up", "show me", "open", "bring up"
  const regex = /^(?:please\s+)?(?:pull\s+up|show\s+me|open|bring\s+up)\s+(?:the\s+|that\s+|a\s+|an\s+)?(.+)$/i;
  const match = clean.match(regex);
  if (!match) return null;

  const rawQuery = match[1].trim();
  const lower = rawQuery.toLowerCase();

  let kind: PullUpKind = "search";

  if (/(map|directions|route|location|where is|navigate to)/i.test(lower)) {
    kind = "map";
  } else if (/(forecast|weather|temperature|rain|snow|sunny)/i.test(lower)) {
    kind = "forecast";
  } else if (/(article|post|story|essay|blog|reading)/i.test(lower)) {
    kind = "article";
  }

  return {
    kind,
    query: rawQuery,
  };
}
