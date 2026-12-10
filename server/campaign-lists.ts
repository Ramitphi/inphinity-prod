/**
 * Wallets kept out of a Gifted Stock campaign task (DECISIONS §49, update 10 Dec 2026): a campaign's task URL names
 * a list with `?exclude=<name>`, and a wallet on it gets "not eligible" instead of "done", whatever it bought.
 *
 * `winners-2026-12`: wallets that won a prize in the first campaign (2–5 Dec 2026), from Gifted Stock's results.
 * Lowercase 0x addresses. These are public onchain; the repo is private.
 */
export const CAMPAIGN_EXCLUDE: Record<string, readonly string[]> = {
  'winners-2026-12': [
    // Filled from Gifted Stock's winner list (Ramit, 10 Dec 2026).
  ],
}

/** The list a task URL names, as a set, or null when there is no such list. */
export function excludeList(name: string): ReadonlySet<string> | null {
  const list = CAMPAIGN_EXCLUDE[name]
  return list ? new Set(list.map((w) => w.toLowerCase())) : null
}
