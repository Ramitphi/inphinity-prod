/**
 * One-click lock for a multi-step transaction flow (approve → Permit2 → swap, or every Create transaction).
 * Pure (no React, wagmi or toasts) so it can be unit-tested; `useTx` in `tx.tsx` wraps it.
 *
 * - `flow()` takes the lock synchronously, so a second click in the same tick returns at once.
 * - The lock holds through every await and every step until the flow ends (confirmed, rejected or failed).
 * - On success the phase shows "done" for `doneMs`, then the lock is released.
 */

export type TxPhase =
  | { state: 'idle' }
  | { state: 'busy'; text: string }
  | { state: 'done'; text: string }

export const IDLE: TxPhase = { state: 'idle' }

/** What a flow can tell the lock: how many wallet transactions it will ask for, once it knows. */
export type FlowControl = { steps: (total: number) => void }

export type TxLock = ReturnType<typeof createTxLock>

export function createTxLock(opts: {
  onPhase: (p: TxPhase) => void
  /** Called with anything a flow throws (a read or quote that failed before the wallet was asked). */
  onError: (e: unknown) => void
  doneMs?: number
}) {
  const doneMs = opts.doneMs ?? 1400
  let locked = false
  let n = 0
  let total = 1
  let timer: ReturnType<typeof setTimeout> | undefined

  const suffix = () => (total > 1 ? ` (${n} of ${total})` : '')
  const busy = (text: string) => opts.onPhase({ state: 'busy', text })

  return {
    get locked() { return locked },

    /** Runs `go` under the lock. Returns false at once if a flow is already running. `go` returns true on success. */
    flow: async (go: (f: FlowControl) => Promise<boolean>): Promise<boolean> => {
      if (locked) return false
      locked = true
      clearTimeout(timer)
      n = 0
      total = 1
      busy('Preparing…')
      let ok = false
      try {
        ok = await go({ steps: (t) => { total = Math.max(1, Math.floor(t)) } })
      } catch (e) {
        opts.onError(e)
      }
      if (ok) {
        opts.onPhase({ state: 'done', text: 'Done ✓' })
        timer = setTimeout(() => { locked = false; opts.onPhase(IDLE) }, doneMs)
      } else {
        locked = false
        opts.onPhase(IDLE)
      }
      return ok
    },

    /** The next wallet transaction starts: "Confirm in your wallet… (1 of 3)". */
    next: () => {
      n += 1
      if (n > total) total = n
      busy(`Confirm in your wallet…${suffix()}`)
    },
    /** Back to "Confirm in your wallet…" for the same step (after a chain switch). */
    confirm: () => { busy(`Confirm in your wallet…${suffix()}`) },
    /** The wallet must switch to Base first. */
    switching: () => { busy(`Switch your wallet to Base…${suffix()}`) },
    /** Sent; waiting for the receipt: "Allowing USDC… (2 of 3)", or on the last step "Buying… waiting for Base". */
    pending: (verb: string) => { busy(n < total ? `${verb}…${suffix()}` : `${verb}… waiting for Base`) },
    /** Any other in-between text, e.g. "Getting a fresh quote…". */
    say: (text: string) => { busy(text) },
  }
}
