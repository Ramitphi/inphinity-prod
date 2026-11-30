/**
 * Tells our server about a create, redeem or fee claim the app just completed, so the public analytics can count it
 * (api/activity.ts, DECISIONS §44). Only the kind and the transaction hash are sent; the server reads everything else
 * from the chain and stores the action only if it checks out. This goes to our own API, never to an analytics
 * provider (the no-hashes rule in DECISIONS §35 is about those). Fire and forget: a failure never touches the flow.
 */
export type ActivityKind = 'create' | 'redeem' | 'claim'

/** Which flows count: create, redeem (its own flow, or the trade box on its Redeem side) and fee claims. */
export function activityKind(flow: string, props?: Record<string, unknown>): ActivityKind | null {
  if (flow === 'create') return 'create'
  if (flow === 'redeem' || (flow === 'trade' && props?.side === 'redeem')) return 'redeem'
  if (flow === 'fees_claim') return 'claim'
  return null
}

export function reportActivity(kind: ActivityKind, hash: string): void {
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return
  try {
    void fetch('/api/activity', {
      method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, hash }),
    }).catch(() => {})
  } catch { /* never affects the user's flow */ }
}
