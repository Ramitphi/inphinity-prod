/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { positions, unrealised, type Move } from './ledger.js'
import type { Hex } from 'viem'
import { classify, movesFromLogs, type Log } from './receipt.js'

const E18 = 10n ** 18n
const V = '0x4a2f6e708868d503fd6401c24dd13bb44136591f'
const mv = (block: number, shares: bigint, usd: number, kind: Move['kind'] = shares > 0n ? 'buy' : 'sell'): Move =>
  ({ vault: V, block, txIndex: 0, sharesRaw: shares, usd, kind, estimated: kind === 'in' || kind === 'out' })

describe('positions (average cost)', () => {
  test('two buys then a partial sell', () => {
    // 10 @ $2 = $20, 10 @ $3 = $30 → 20 shares, cost $50 (avg $2.50). Sell 5 for $20 → cost out $12.50, realised $7.50.
    const [p] = positions([mv(1, 10n * E18, 20), mv(2, 10n * E18, 30), mv(3, -5n * E18, 20)])
    expect(p.sharesRaw).toBe(15n * E18)
    expect(p.costUsd).toBeCloseTo(37.5)
    expect(p.realisedUsd).toBeCloseTo(7.5)
    expect(p.paidUsd).toBe(50)
    expect(p.receivedUsd).toBe(20)
    expect(p.incomplete).toBe(false)
  })

  test('selling everything zeroes the cost basis', () => {
    const [p] = positions([mv(1, 4n * E18, 10), mv(2, -4n * E18, 8)])
    expect(p.sharesRaw).toBe(0n)
    expect(p.costUsd).toBe(0)
    expect(p.realisedUsd).toBeCloseTo(-2)
  })

  test('order comes from block, not input order', () => {
    const [p] = positions([mv(3, -5n * E18, 20), mv(1, 10n * E18, 20), mv(2, 10n * E18, 30)])
    expect(p.realisedUsd).toBeCloseTo(7.5)
  })

  test('selling shares never seen arriving is flagged incomplete', () => {
    const [p] = positions([mv(1, 2n * E18, 4), mv(2, -3n * E18, 6)])
    expect(p.incomplete).toBe(true)
    expect(p.sharesRaw).toBe(0n)
  })

  test('NAV-valued moves mark the position estimated', () => {
    const [p] = positions([mv(1, 2n * E18, 4, 'in')])
    expect(p.estimated).toBe(true)
  })

  test('unrealised at live NAV', () => {
    const u = unrealised({ costUsd: 37.5 }, 15n * E18, 3)
    expect(u.valueUsd).toBeCloseTo(45)
    expect(u.pnlUsd).toBeCloseTo(7.5)
    expect(u.pnlPct).toBeCloseTo(20)
  })
})

describe('movesFromLogs', () => {
  const T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
  const pad = (a: string): Hex => `0x${a.slice(2).padStart(64, '0')}`
  const amt = (n: bigint): Hex => `0x${n.toString(16)}`
  const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
  const PM = '0x498581ff718922c3f8e6a244956af099b2652b2b'
  const FACTORY = '0x49a3a6d33110425099a9f070d22f576f592b46eb'
  const USER = '0xa384b2eb96e10ada169291cd04ee6a157781146a' // a smart account; the tx sender was a bundler
  const ZERO = '0x0000000000000000000000000000000000000000'
  const log = (token: string, from: string, to: string, v: bigint): Log => ({ address: token, topics: [T, pad(from), pad(to)], data: amt(v) })

  // The shape of a real creation buy (tx 0xa936…0932): USDC user → factory → pool manager; shares minted to the
  // pool manager, $1 burned, the rest to the user.
  const logs = [
    log(USDC, USER, FACTORY, 110_700_583n),
    log(USDC, FACTORY, PM, 110_700_583n),
    log(V, ZERO, PM, 40n * E18),
    log(V, PM, ZERO, 1n * E18),
    log(V, PM, USER, 39n * E18),
  ]
  const infra = new Set([PM, FACTORY])

  test('finds the smart account, its shares and the USDC it paid', () => {
    const moves = movesFromLogs(logs, new Set([V]), USDC, infra)
    expect(moves).toEqual([{ vault: V, wallet: USER, sharesRaw: 39n * E18, usdcRaw: -110_700_583n, vaultsInTx: 1 }])
    expect(classify(moves[0])).toEqual({ kind: 'buy', usdFromUsdc: 110.700583 })
  })

  test('the creation burn to 0x…dead is not a wallet', () => {
    const DEAD = '0x000000000000000000000000000000000000dead'
    expect(movesFromLogs([log(V, PM, DEAD, 1n * E18)], new Set([V]), USDC, infra)).toEqual([])
  })

  test('a transfer between wallets is valued at NAV', () => {
    const B = '0x00000000000000000000000000000000000000bb'
    const moves = movesFromLogs([log(V, USER, B, 5n * E18)], new Set([V]), USDC, infra)
    expect(moves.map((m) => [m.wallet, m.sharesRaw, classify(m).kind])).toEqual([[USER, -5n * E18, 'out'], [B, 5n * E18, 'in']])
  })
})
