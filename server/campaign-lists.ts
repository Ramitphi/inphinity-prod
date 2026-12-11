/**
 * Per-campaign rules for the Gifted Stock task (DECISIONS §49), named by the task URL's `?exclude=<name>` (the name
 * the round 2 task was saved with, so it keeps working without editing the campaign).
 *
 * - `exclude`: wallets that can't take part. Empty: after feedback (Ramit, 11 Dec 2026), earlier participants and
 *   winners can join again; the round 1 winners list that was here is in git history.
 * - `countsFrom`: buys count only from this moment, whatever `since` the URL says. Round 2's URL says
 *   `since=2026-12-10` (midnight UTC), which would let a round 1 buy made earlier that day count again; round 2 counts
 *   from round 1's close (Gifted Stock page qgkl7: ends 2026-12-10T15:11:00Z), so everyone needs one new buy.
 */
export type CampaignRule = { exclude: readonly string[]; countsFrom?: string }

export const CAMPAIGN_RULES: Record<string, CampaignRule> = {
  'winners-2026-12': { exclude: [], countsFrom: '2026-12-10T15:11:00Z' },
}

/** The rule a task URL names, with its wallets as a lowercase set, or null when there is no such rule. */
export function campaignRule(name: string): { excluded: ReadonlySet<string>; countsFrom: Date | null } | null {
  const r = CAMPAIGN_RULES[name]
  if (!r) return null
  return { excluded: new Set(r.exclude.map((w) => w.toLowerCase())), countsFrom: r.countsFrom ? new Date(r.countsFrom) : null }
}
