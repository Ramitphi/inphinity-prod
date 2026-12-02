/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { BANKR, blockedText, decodeRevert, isBankrPool, isStockOnly, normaliseDetail, type IndexDetail } from './bankr'

const CSUITE = '0xfbc906144e4919ec075fe2edec2a18583177eb3f'

describe('blockedText', () => {
  test('object form from the live API becomes readable text', () => {
    expect(blockedText({ kind: 'component', components: [{ address: '0xb2', symbol: 'SNDKc', state: 'multiplier_changed' }] }))
      .toBe('SNDK multiplier changed')
  })
  test('strings, nulls and unknown shapes', () => {
    expect(blockedText(null)).toBeNull()
    expect(blockedText(undefined)).toBeNull()
    expect(blockedText('')).toBeNull()
    expect(blockedText('market closed')).toBe('market closed')
    expect(blockedText({ kind: 'global_pause' })).toBe('global pause')
    expect(blockedText({})).toBe('blocked by Bankr')
    expect(blockedText({ components: [{ state: 'halted' }, { symbol: 'AAPLc' }] })).toBe('a basket token halted, AAPL not tradable')
  })
})

const detail = (over: Partial<IndexDetail> = {}): IndexDetail => ({
  address: CSUITE, kind: 'stocks', components: [{ isStock: true }, { isStock: true }],
  status: { buysBlocked: null, sellsBlocked: null, marketOpen: true, navStale: false }, ...over,
}) as unknown as IndexDetail

describe('normaliseDetail', () => {
  test('object status fields and component states become strings', () => {
    const d = normaliseDetail(detail({
      status: { buysBlocked: { kind: 'component', components: [{ symbol: 'SNDKc', state: 'multiplier_changed' }] }, sellsBlocked: null } as never,
      components: [{ isStock: true, state: { kind: 'paused' } }] as never,
    }))
    expect(d.status.buysBlocked).toBe('SNDK multiplier changed')
    expect(d.status.sellsBlocked).toBeNull()
    expect(d.status.marketOpen).toBe(true) // a missing flag never claims the market is closed
    expect(d.components[0].state).toBe('paused')
  })
})

describe('isStockOnly', () => {
  test('stock index on its own route', () => expect(isStockOnly(detail(), CSUITE.toUpperCase().replace('0X', '0x'))).toBe(true))
  test('different route address', () => expect(isStockOnly(detail(), '0x4a2f6e708868d503fd6401c24dd13bb44136591f')).toBe(false))
  test('mixed kind', () => expect(isStockOnly(detail({ kind: 'mixed' }), CSUITE)).toBe(false))
  test('a non-stock component', () => expect(isStockOnly(detail({ components: [{ isStock: true }, { isStock: false }] as never }), CSUITE)).toBe(false))
  test('no components', () => expect(isStockOnly(detail({ components: [] }), CSUITE)).toBe(false))
})

describe('isBankrPool', () => {
  const key = { currency0: BANKR.usdc, currency1: '0xFbC906144e4919EC075FE2edEC2A18583177eB3F', fee: 0, tickSpacing: 1, hooks: BANKR.hook } as const
  test('vault paired with USDC on the Bankr hook', () => expect(isBankrPool(CSUITE, key)).toBe(true))
  test('another hook', () => expect(isBankrPool(CSUITE, { ...key, hooks: '0x0000000000000000000000000000000000000001' })).toBe(false))
  test('pool of another vault', () => expect(isBankrPool('0x4a2f6e708868d503fd6401c24dd13bb44136591f', key)).toBe(false))
})

describe('decodeRevert', () => {
  test('MAG7 sell above circulating supply (V4Quoter revert, 2 Dec 2026) unwraps to SellExceedsSupply', () => {
    // UnexpectedRevertBytes(WrappedError(hook, beforeSwap, SellExceedsSupply(), HookCallFailed()))
    const data = ('0x6190b2b0' + '0'.repeat(62) + '20' + '0'.repeat(61) + '104'
      + '90bfb865' + '0'.repeat(24) + '2fd0ba044faa96a9d1b0f010c0dac3f696aa2888' + '575e24b4' + '0'.repeat(56)
      + '0'.repeat(62) + '80' + '0'.repeat(62) + 'c0'
      + '0'.repeat(63) + '4' + 'd586ea38' + '0'.repeat(56)
      + '0'.repeat(63) + '4' + 'a9e35b2f' + '0'.repeat(56) + '0'.repeat(56)) as `0x${string}`
    expect(decodeRevert(data)).toEqual({ name: 'SellExceedsSupply', args: [] })
  })
})
