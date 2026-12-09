/**
 * Who moved what in one transaction, read from its receipt logs. Pure, so it is unit-tested.
 *
 * Wallets come from the ERC-20 Transfer logs, never from `tx.from`: with an ERC-4337 smart wallet (common on Base)
 * the transaction sender is a bundler, and the user is the smart account that sent USDC and received the shares.
 * Pool, hook, router and vault addresses are skipped, because shares and USDC pass through them on every trade, and so
 * are the zero and 0x…dead burn addresses.
 */
import type { Hex } from 'viem'

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const ZERO = '0x0000000000000000000000000000000000000000'
/** Every index burns $1 of shares here at creation. */
const DEAD = '0x000000000000000000000000000000000000dead'

export type Log = { address: string; topics: readonly Hex[] | Hex[]; data: Hex }

/** One wallet's net change in one index, plus its net USDC change in the same transaction. */
export type RawMove = { vault: string; wallet: string; sharesRaw: bigint; usdcRaw: bigint; vaultsInTx: number }

const topicAddr = (t: Hex) => `0x${t.slice(26)}`.toLowerCase()

export function movesFromLogs(logs: readonly Log[], vaults: ReadonlySet<string>, usdc: string, infra: ReadonlySet<string>): RawMove[] {
  const shares = new Map<string, bigint>() // `${vault}|${wallet}`
  const cash = new Map<string, bigint>() // wallet → USDC delta
  const add = (m: Map<string, bigint>, k: string, d: bigint) => m.set(k, (m.get(k) ?? 0n) + d)
  const skip = (a: string, token: string) => a === ZERO || a === DEAD || a === token || infra.has(a)
  const usdcL = usdc.toLowerCase()

  for (const l of logs) {
    if (l.topics[0] !== TRANSFER || l.topics.length !== 3) continue // ERC-721 Transfers have 4 topics
    const token = l.address.toLowerCase()
    const from = topicAddr(l.topics[1])
    const to = topicAddr(l.topics[2])
    const value = BigInt(l.data)
    if (vaults.has(token)) {
      if (!skip(from, token)) add(shares, `${token}|${from}`, -value)
      if (!skip(to, token)) add(shares, `${token}|${to}`, value)
    } else if (token === usdcL) {
      add(cash, from, -value)
      add(cash, to, value)
    }
  }

  const moves: RawMove[] = []
  for (const [k, d] of shares) {
    if (d === 0n) continue
    const [vault, wallet] = k.split('|') as [string, string]
    moves.push({ vault, wallet, sharesRaw: d, usdcRaw: cash.get(wallet) ?? 0n, vaultsInTx: 0 })
  }
  for (const m of moves) m.vaultsInTx = moves.filter((x) => x.wallet === m.wallet).length
  return moves
}

/**
 * How a move is valued. A buy is shares in for USDC out; a sell is shares out for USDC in. Anything else (a WETH or
 * ETH trade, a redeem for the basket, a transfer between wallets, several indexes in one transaction) is valued at
 * NAV in that block and marked estimated.
 */
export function classify(m: RawMove): { kind: 'buy' | 'sell' | 'in' | 'out'; usdFromUsdc: number | null } {
  const single = m.vaultsInTx === 1
  if (single && m.sharesRaw > 0n && m.usdcRaw < 0n) return { kind: 'buy', usdFromUsdc: Number(-m.usdcRaw) / 1e6 }
  if (single && m.sharesRaw < 0n && m.usdcRaw > 0n) return { kind: 'sell', usdFromUsdc: Number(m.usdcRaw) / 1e6 }
  return { kind: m.sharesRaw > 0n ? 'in' : 'out', usdFromUsdc: null }
}
