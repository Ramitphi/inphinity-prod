/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { withPnl } from './pnl'

const pos = (address: string, shares: bigint, valueUsd?: number) => ({ index: { address }, shares, valueUsd })
const led = (vault: string, sharesRaw: bigint, costUsd: number, realisedUsd = 0) =>
  ({ vault, sharesRaw: sharesRaw.toString(), costUsd, realisedUsd, estimated: false, incomplete: false })

describe('withPnl', () => {
  test('unrealised P&L is value minus cost when the ledger matches the balance', () => {
    const r = withPnl([pos('0xA', 10n ** 18n, 110)], [led('0xa', 10n ** 18n, 100, 2)])
    expect(r.rows[0].pnlUsd).toBeCloseTo(10)
    expect(r.rows[0].pnlPct).toBeCloseTo(10)
    expect(r.unrealisedUsd).toBeCloseTo(10)
    expect(r.realisedUsd).toBe(2)
  })
  test('a ledger that does not add up to the balance shows no P&L', () => {
    const r = withPnl([pos('0xa', 2n * 10n ** 18n, 220)], [led('0xa', 10n ** 18n, 100)])
    expect(r.rows[0].complete).toBe(false)
    expect(r.rows[0].pnlUsd).toBeUndefined()
    expect(r.unrealisedUsd).toBe(0)
    expect(r.incomplete).toBe(1)
  })
  test('a holding with no trades found is incomplete; realised from closed positions still counts', () => {
    const r = withPnl([pos('0xb', 5n, 1)], [led('0xc', 0n, 0, -0.05)])
    expect(r.rows[0].complete).toBe(false)
    expect(r.realisedUsd).toBe(-0.05)
  })
})

describe('withPnl while the indexer catches up', () => {
  test('a ledger that is only a prefix shows nothing, even where it happens to match the balance', () => {
    // Fresh database part-way through: the first buy is indexed, a later sell and re-buy of the same size are not.
    const r = withPnl([pos('0xa', 10n ** 18n, 110)], [led('0xa', 10n ** 18n, 100, 3)], false)
    expect(r.syncing).toBe(true)
    expect(r.rows[0].complete).toBe(false)
    expect(r.rows[0].pnlUsd).toBeUndefined()
    expect(r.realisedUsd).toBe(0)
    expect(r.incomplete).toBe(0)
  })
  test('caught up: the same ledger counts', () => {
    const r = withPnl([pos('0xa', 10n ** 18n, 110)], [led('0xa', 10n ** 18n, 100, 3)], true)
    expect(r.syncing).toBe(false)
    expect(r.rows[0].pnlUsd).toBeCloseTo(10)
    expect(r.realisedUsd).toBe(3)
  })
})
