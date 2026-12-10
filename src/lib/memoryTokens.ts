/**
 * Language-aware tokenization shared by fact and conversation recall.
 * Prefer Intl.Segmenter so scripts without whitespace (for example Japanese)
 * can be split into useful word-like units. Keep a Unicode fallback for older runtimes.
 */
type WordSegment = { segment: string; isWordLike?: boolean };
type SegmenterLike = { segment(input: string): Iterable<WordSegment> };
type SegmenterConstructor = new (locales?: string | string[], options?: { granularity: "word" }) => SegmenterLike;

export function memoryTokens(value: string): string[] {
  const normalized = (value || "").normalize("NFKC").toLowerCase();
  const Segmenter = (Intl as unknown as { Segmenter?: SegmenterConstructor }).Segmenter;
  if (Segmenter) {
    const segmenter = new Segmenter(undefined, { granularity: "word" });
    return Array.from(segmenter.segment(normalized))
      .filter((part) => part.isWordLike !== false)
      .map((part) => part.segment)
      .filter(Boolean);
  }
  return normalized.match(/[\\p{L}\\p{N}]+(?:['’][\\p{L}\\p{N}]+)*/gu) || [];
}
