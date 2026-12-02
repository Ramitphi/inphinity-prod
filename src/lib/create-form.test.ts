/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import {
  basketProblem, createBody, createLink, equal, feePart, feeSplit, nameProblem, parseCreateParams, totalText,
} from './create-form'

describe('weights and validation', () => {
  test('equal splits add up to 10000 with the remainder first', () => {
    expect(equal(3)).toEqual([3334, 3333, 3333])
    expect(equal(7)).toEqual([1429, 1429, 1429, 1429, 1428, 1428, 1428])
    for (let n = 1; n <= 20; n++) expect(equal(n).reduce((s, v) => s + v, 0)).toBe(10000)
  })
  test('basket problems in the order the user fixes them', () => {
    expect(basketProblem([{ address: 'a', bps: 10000 }])).toBe('Pick at least 2 stocks to continue.')
    expect(basketProblem(Array.from({ length: 21 }, (_, i) => ({ address: `${i}`, bps: 476 })))).toContain('at most 20')
    expect(basketProblem([{ address: 'a', bps: 9950 }, { address: 'b', bps: 50 }])).toContain('at least 1%')
    expect(basketProblem([{ address: 'a', bps: 5000 }, { address: 'b', bps: 4500 }])).toBe('Weights add up to 95.00%. They need to total 100%.')
    expect(basketProblem([{ address: 'a', bps: 5000 }, { address: 'b', bps: 5000 }])).toBeNull()
  })
  test('name and ticker', () => {
    expect(nameProblem(' ', 'ABC', true)).toBe('Give your index a name to continue.')
    expect(nameProblem('X', 'A', true)).toBe('The ticker needs 2 to 10 letters or digits.')
    expect(nameProblem('X', 'mag7', false)).toBe('The ticker MAG7 is taken. Try another.')
    expect(nameProblem('X', 'MAG7', undefined)).toBeNull()
  })
  test('total line and fee split', () => {
    expect(totalText(10000)).toBe('100.00% ■ fully allocated')
    expect(totalText(10050)).toBe('100.50% (over by 0.50%)')
    expect(feeSplit(50, 0)).toEqual({ bankr: 2000, creator: 3000, holders: 0 })
    expect(feeSplit(75, 33)).toEqual({ bankr: 3000, creator: 3015, holders: 1485 })
    expect(feePart(15)).toBe('0.0015%')
    expect(feePart(2000)).toBe('0.20%')
  })
})

describe('createBody', () => {
  test('matches what Create.tsx sent before the refactor', () => {
    const b = createBody({
      name: ' Mag 7 ', symbol: 'mag7', components: [{ address: '0xa', bps: 6000 }, { address: '0xb', bps: 4000 }],
      rebalance: 'auto-drift', drift: 50, feeBps: 75, holderPct: 20, firstBuyRaw: 105_000_000n,
    })
    expect(JSON.stringify(b)).toBe('{"name":"Mag 7","symbol":"MAG7","components":[{"address":"0xa","weightBps":6000},{"address":"0xb","weightBps":4000}],"rebalance":{"mode":"auto","rule":"drift","driftBps":5000},"firstBuy":{"token":"stable","amountRaw":"105000000"},"fees":{"feeBps":75,"holderShareBps":2000}}')
    expect(createBody({ name: 'x', symbol: 'XX', components: [], rebalance: 'manual', drift: 90, feeBps: 50, holderPct: 0, firstBuyRaw: 0n }).rebalance)
      .toEqual({ mode: 'manual', rule: 'none', driftBps: 0 })
    expect(createBody({ name: 'x', symbol: 'XX', components: [], rebalance: 'auto-monthly', drift: 90, feeBps: 50, holderPct: 0, firstBuyRaw: 0n }).rebalance)
      .toEqual({ mode: 'auto', rule: 'monthly', driftBps: 0 })
  })
})

describe('/create links', () => {
  test('round trip of a full form', () => {
    const f = {
      basket: [{ symbol: 'NVDAc', bps: 6000 }, { symbol: 'MUc', bps: 4000 }], name: 'Chips & Memory', symbol: 'CHIPS',
      rebalance: 'auto-drift' as const, drift: 70, feeBps: 75, holderPct: 25, firstBuy: '150.5', review: true,
    }
    const url = createLink('https://inphinity.trade/', f)
    expect(url).toBe('https://inphinity.trade/create?basket=NVDAc%3A6000%2CMUc%3A4000&name=Chips+%26+Memory&symbol=CHIPS&rebalance=auto-drift&drift=70&fee=75&holders=25&firstBuy=150.5&review=1')
    expect(parseCreateParams(new URL(url).search)).toEqual(f)
  })
  test('old links keep working, and bad values are dropped', () => {
    expect(parseCreateParams('?basket=MUc:4000,SNDKc:3500&name=Memory&symbol=mem!&firstBuy=105')).toEqual({
      basket: [{ symbol: 'MUc', bps: 4000 }, { symbol: 'SNDKc', bps: 3500 }], name: 'Memory', symbol: 'MEM', firstBuy: '105',
    })
    expect(parseCreateParams('?with=NVDAc')).toEqual({ with: 'NVDAc' })
    expect(parseCreateParams('?basket=MUc:0,SNDKc:3500&firstBuy=-1&rebalance=weekly&drift=55&fee=30&holders=101&review=yes')).toEqual({})
    expect(parseCreateParams('?drift=200&fee=100&holders=0')).toEqual({ drift: 200, feeBps: 100, holderPct: 0 })
  })
  test('drift is only sent for drift rebalancing', () => {
    expect(createLink('https://inphinity.trade', { rebalance: 'manual', drift: 50 })).toBe('https://inphinity.trade/create?rebalance=manual')
    expect(createLink('https://inphinity.trade', {})).toBe('https://inphinity.trade/create')
  })
})
