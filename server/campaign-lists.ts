/**
 * Per-campaign rules for the Gifted Stock task (DECISIONS §49), named by the task URL's `?exclude=<name>` (the name
 * the round 2 task was saved with, so it keeps working without editing the campaign).
 *
 * - `exclude`: wallets that can't take part. Empty: after feedback (Ramit, 11 Dec 2026), earlier participants and
 *   winners can join again; the round 1 winners list that was here is in git history.
 * - `countsFrom` (optional): buys count only from this moment, whatever `since` the URL says.
 *
 * Round 2 counts buys from its task URL's `since=2026-12-10` (00:00 UTC), as Ramit chose (11 Dec 2026): anyone with a
 * buy through Inphinity since then passes.
 */
export type CampaignRule = { exclude: readonly string[]; countsFrom?: string }

export const CAMPAIGN_RULES: Record<string, CampaignRule> = {
  'winners-2026-12': { exclude: [] },
}

/** The rule a task URL names, with its wallets as a lowercase set, or null when there is no such rule. */
export function campaignRule(name: string): { excluded: ReadonlySet<string>; countsFrom: Date | null } | null {
  const r = CAMPAIGN_RULES[name]
  if (!r) return null
  return { excluded: new Set(r.exclude.map((w) => w.toLowerCase())), countsFrom: r.countsFrom ? new Date(r.countsFrom) : null }
}
