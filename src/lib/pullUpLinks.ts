export type PullUpKind = "map" | "forecast" | "article" | "search";

export interface PullUpLinkResult {
  label: string;
  url: string;
}

export function linkFor(kind: PullUpKind, query: string): PullUpLinkResult {
  const safeQuery = (query || "").trim();
  const encoded = encodeURIComponent(safeQuery);

  if (kind === "map") {
    return {
      label: `Map: ${safeQuery}`,
      url: `https://maps.apple.com/?q=${encoded}`,
    };
  }

  if (kind === "forecast") {
    return {
      label: `Forecast: ${safeQuery}`,
      url: `https://www.google.com/search?q=${encodeURIComponent("weather " + safeQuery)}`,
    };
  }

  if (kind === "article") {
    if (safeQuery.startsWith("https://")) {
      return {
        label: safeQuery,
        url: safeQuery,
      };
    }
    return {
      label: `Article: ${safeQuery}`,
      url: `https://www.google.com/search?q=${encoded}`,
    };
  }

  return {
    label: `Search: ${safeQuery}`,
    url: `https://www.google.com/search?q=${encoded}`,
  };
}
