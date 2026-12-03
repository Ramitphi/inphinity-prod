/**
 * Writes `ios/InphinityKit/Tests/InphinityKitTests/Fixtures/create-web.json`: the web's answers for the Create form's
 * rules (src/lib/create-form.ts, src/lib/mag7.ts, src/lib/geo.ts, src/lib/format.ts `parse`, `describeBlocker`), which
 * the iOS app's tests compare its Swift port against (DECISIONS §46). Run again after changing any of those:
 *
 *   bun scripts/ios-create-fixtures.ts
 *
 * No network: it reads only the saved Mag 7 feed answer in the same Fixtures folder.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { describeBlocker, type Blocker } from '../src/lib/bankr'
import {
  FEE_CHOICES, basketProblem, createBody, createLink, equal, feePart, feeSplit, nameProblem, totalText, type CreateParams, type Pick, type Rebalance,
} from '../src/lib/create-form'
import { parse } from '../src/lib/format'
import { restriction, parseGeo } from '../src/lib/geo'
import { FEED_DECIMALS, MAG7, toWeightsBps } from '../src/lib/mag7'

const out: Record<string, unknown> = {}

out.equal = Array.from({ length: 20 }, (_, i) => ({ n: i + 1, bps: equal(i + 1) }))

const weightCases: number[][] = [
  [1, 1, 1], [3, 2, 1], [1000, 1], [1000, 1, 1, 1], [0.5, 0.25, 0.25], [7, 7, 7, 7, 7, 7, 7],
  // Mag 7 caps at round prices (USD), the shape the preset feeds in.
  MAG7.map((s, i) => s.shares * [278.1, 512.3, 301.2, 233.4, 181.9, 702.5, 421.7][i]),
  Array.from({ length: 20 }, (_, i) => (i + 1) ** 3),
]
out.toWeightsBps = weightCases.map((values) => ({ values, bps: toWeightsBps(values) }))
out.mag7 = MAG7.map((s) => ({ symbol: s.symbol, feed: s.feed, shares: s.shares }))
// The Mag 7 preset on a saved /api/rpc answer (Fixtures/mag7-rpc.json, 2 Dec 2026): latestRoundData's answer, 8 decimals.
const fixtures = new URL('../ios/InphinityKit/Tests/InphinityKitTests/Fixtures/', import.meta.url).pathname
const rounds = JSON.parse(readFileSync(`${fixtures}mag7-rpc.json`, 'utf8')) as { id: number; result: string }[]
const prices = MAG7.map((_, i) => Number(BigInt(`0x${rounds.find((r) => r.id === i)!.result.slice(2 + 64, 2 + 128)}`)) / 10 ** FEED_DECIMALS)
out.mag7Live = { prices, bps: toWeightsBps(MAG7.map((s, i) => s.shares * prices[i])) }

out.feeSplit = FEE_CHOICES.flatMap((fee) => [0, 1, 20, 33, 50, 67, 99, 100].map((holders) => {
  const f = feeSplit(fee, holders)
  return { fee, holderPct: holders, ...f, text: [feePart(f.bankr), feePart(f.creator), feePart(f.holders)] }
}))

const picks = (...bps: number[]): Pick[] => bps.map((b, i) => ({ address: `0x${String(i).padStart(40, '0')}`, bps: b }))
out.basketProblem = [
  picks(), picks(10000), picks(5000, 5000), picks(5000, 4500), picks(9950, 50), picks(5000, 5001),
  picks(...Array.from({ length: 21 }, () => 476)), picks(3334, 3333, 3333), picks(100, 9900), picks(0, 10000),
].map((p) => ({ bps: p.map((x) => x.bps), problem: basketProblem(p) }))

out.nameProblem = ([
  ['', 'MAG7', true], ['  ', 'MAG7', undefined], ['Mag 7', '', true], ['Mag 7', 'M', true], ['Mag 7', 'ABCDEFGHIJK', true],
  ['Mag 7', 'mag7', false], ['Mag 7', 'MAG7', undefined], ['Mag 7', 'MAG7', true], ['Mag 7', 'MAG-7', true],
] as [string, string, boolean | undefined][]).map(([name, symbol, free]) => ({ name, symbol, free: free ?? null, problem: nameProblem(name, symbol, free) }))

out.totalText = [0, 9999, 10000, 10001, 12345, 9500].map((total) => ({ total, text: totalText(total) }))

out.parseUsdc = ['105', '105.5', '0.01', '0.000001', '0.0000001', '1.1234567', '', 'abc', '0', '-5', '1e3', '1,000', ' 7 ', '100.']
  .map((v) => ({ input: v, raw: parse(v, 6).toString() }))

const NVDA = '0xb20000000000000000000078ee7ce2fe4908108c'
const MU = '0xb200000000000000000000fd2f87532b90095211'
const rebalances: [Rebalance, number][] = [['auto-monthly', 50], ['auto-drift', 70], ['manual', 50], ['off', 200]]
out.createBody = rebalances.map(([rebalance, drift], i) => {
  const form = {
    name: [' Chips & Memory ', 'Mag 7', 'Ünïcode “quotes”', 'x'][i], symbol: ['chips', 'MAG7', 'UNI2', 'XY'][i],
    components: [{ address: NVDA, bps: 6000 + i }, { address: MU, bps: 4000 - i }],
    rebalance, drift, feeBps: FEE_CHOICES[i], holderPct: [0, 25, 50, 100][i], firstBuyRaw: parse(['105', '150.5', '100', '1000000'][i], 6),
  }
  const account = '0x1111111111111111111111111111111111111111'
  return {
    form: { ...form, firstBuyRaw: form.firstBuyRaw.toString() },
    body: JSON.stringify(createBody(form)),
    quoteCreate: JSON.stringify({ chain: 'base', account, ...createBody(form) }),
    account,
  }
})

const links: CreateParams[] = [
  { basket: [{ symbol: 'NVDAc', bps: 6000 }, { symbol: 'MUc', bps: 4000 }], name: 'Chips & Memory', symbol: 'CHIPS', rebalance: 'auto-drift', drift: 70, feeBps: 75, holderPct: 25, firstBuy: '150.5', review: true },
  { basket: [{ symbol: 'AAPLc', bps: 3334 }, { symbol: 'MSFTc', bps: 3333 }, { symbol: 'TSLAc', bps: 3333 }], name: 'Ünïcode “quotes” + spaces/slash', symbol: 'UNI', rebalance: 'manual', drift: 50, feeBps: 50, holderPct: 0, firstBuy: '105', review: true },
  { name: 'Only a name' },
  {},
]
out.createLink = links.map((f) => ({ params: f, url: createLink('https://inphinity.trade', f) }))

const blockers: Blocker[] = [
  { code: 'SEED_BELOW_FLOOR', floorUsd: 100, seedUsd: 49.99 }, { code: 'SEED_BELOW_FLOOR' },
  { code: 'INSUFFICIENT_BALANCE', symbol: 'USDC' }, { code: 'TICKER_TAKEN' },
]
out.describeBlocker = blockers.map((b) => ({ blocker: b, text: describeBlocker(b) }))

out.geo = ['US-CA', 'PR', 'GB-ENG', 'CU', 'UA-43', 'UA-30', 'IN-MH', 'in-mh', '', 'DE', 'US', 'SY-DI']
  .map((cookie) => { const g = parseGeo(cookie); return { cookie, country: g.country ?? null, region: g.region ?? null, restriction: restriction(g.country, g.region) } })

const path = `${fixtures}create-web.json`
writeFileSync(path, JSON.stringify(out, null, 1) + '\n')
console.log(`wrote ${path}`)
