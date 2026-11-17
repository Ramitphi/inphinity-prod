/**
 * Dedupe for ingested stories: exact (same id: SEC accession number or canonical URL) and near-duplicate headlines
 * (the same event reported by a newsroom post and an 8-K, or a re-posted release). No browser-only code.
 */

const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'at', 'by', 'from', 'its', 'is', 'as', 'new', 'files', 'inc', 'corp', 'corporation', 'announces', 'announce', 'says'])

/** Lower-case word tokens without punctuation or filler words. */
export function tokens(headline: string): Set<string> {
  return new Set(headline.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)))
}

/** Jaccard similarity of two headlines' tokens (0–1). */
export function similarity(a: string, b: string): number {
  const x = tokens(a)
  const y = tokens(b)
  if (!x.size || !y.size) return 0
  let both = 0
  for (const w of x) if (y.has(w)) both++
  return both / (x.size + y.size - both)
}

/** Headlines at least this similar, about the same company, within NEAR_DUP_HOURS, count as one story. */
export const NEAR_DUP_THRESHOLD = 0.6
export const NEAR_DUP_HOURS = 72

/** The earlier story `h` duplicates, if any. */
export function nearDuplicate<T extends { headline: string; symbol?: string; publishedAt: string }>(
  h: { headline: string; symbol?: string; publishedAt: string }, existing: T[],
): T | undefined {
  const t = new Date(h.publishedAt).getTime()
  return existing.find((e) =>
    (!h.symbol || !e.symbol || e.symbol === h.symbol)
    && Math.abs(new Date(e.publishedAt).getTime() - t) <= NEAR_DUP_HOURS * 3_600_000
    && similarity(e.headline, h.headline) >= NEAR_DUP_THRESHOLD)
}
