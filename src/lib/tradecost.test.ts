/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { costVsNav, tooCostly } from './tradecost'

describe('costVsNav', () => {
  test('buy: 100 USDC for 99 shares at $1 NAV costs 1%', () => {
    expect(costVsNav('buy', 100_000_000n, 99n * 10n ** 18n, 1)).toBeCloseTo(1, 9)
  })
  test('sell: 100 shares at $1 NAV for 97 USDC costs 3%', () => {
    expect(costVsNav('sell', 100n * 10n ** 18n, 97_000_000n, 1)).toBeCloseTo(3, 9)
  })
  test('no NAV, zero NAV or zero amount: unknown', () => {
    expect(costVsNav('buy', 1n, 1n, null)).toBeUndefined()
    expect(costVsNav('buy', 1n, 1n, 0)).toBeUndefined()
    expect(costVsNav('buy', 0n, 1n, 1)).toBeUndefined()
  })
  test('too costly above the index fee plus 1.5%', () => {
    expect(tooCostly(2.0, 50)).toBe(false) // fee 0.5% + 1.5% = 2.0%
    expect(tooCostly(2.01, 50)).toBe(true)
    expect(tooCostly(undefined, 50)).toBe(false)
  })
})
