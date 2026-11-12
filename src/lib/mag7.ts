/**
 * Live market-cap weights for the "Magnificent 7" (Apple, Microsoft, Alphabet, Amazon, NVIDIA, Meta, Tesla).
 *
 * Market cap = token price from the stock's Chainlink feed on Base × shares outstanding.
 * - The feed answer is the B20 token price (underlying price × the token's multiplier), 8 decimals.
 * - Shares outstanding come from each company's latest SEC filing cover page (dated below). They change slowly
 *   (buybacks, issuance); update them each quarter.
 * - Using the token price (not price ÷ multiplier) keeps caps right through splits and stock dividends: those raise
 *   the multiplier by the same factor as the share count, so an out-of-date share count stays correct. Ordinary
 *   dividends reinvested through the multiplier inflate the cap by less than 0.1%.
 * Feeds: docs.base.org "List tokenized stocks" (Chainlink data feeds on Base); verified onchain 12 Nov 2026.
 */
import type { Address } from 'viem'

export type Mag7Stock = {
  /** Coinbase B20 symbol on Base, as Bankr lists it. */
  symbol: string
  company: string
  feed: Address
  shares: number
  /** Where `shares` comes from. */
  source: string
}

export const MAG7: Mag7Stock[] = [
  { symbol: 'AAPLc', company: 'Apple', feed: '0x787f13dEa48Db0897CbCDD985de77809D837F988', shares: 14_532_182_000, source: 'FY2026 10-K, as of 23 Oct 2026' },
  { symbol: 'MSFTc', company: 'Microsoft', feed: '0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c', shares: 7_426_194_552, source: '10-Q Q1 FY2027, as of 22 Oct 2026' },
  // Alphabet: all three classes (A 5,888M + B 827M + C 5,579M), priced at the Class A feed.
  { symbol: 'GOOGLc', company: 'Alphabet', feed: '0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2', shares: 12_294_000_000, source: '10-Q Q3 2026, as of 21 Oct 2026 (A+B+C)' },
  { symbol: 'AMZNc', company: 'Amazon', feed: '0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295', shares: 10_813_138_306, source: '10-Q Q3 2026, as of 21 Oct 2026' },
  { symbol: 'NVDAc', company: 'NVIDIA', feed: '0x04689a41629776563E6822F76f2e57D148d28513', shares: 24_100_000_000, source: '10-Q Q2 FY2027, as of 21 Aug 2026 (rounded to 0.1B in the filing)' },
  // Meta: Class A 2,214,472,367 + Class B 341,768,886.
  { symbol: 'METAc', company: 'Meta', feed: '0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D', shares: 2_556_241_253, source: '10-Q Q3 2026, as of 16 Oct 2026 (A+B)' },
  { symbol: 'TSLAc', company: 'Tesla', feed: '0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4', shares: 3_952_757_946, source: '10-Q Q3 2026, as of 15 Oct 2026' },
]

export const feedAbi = [
  {
    type: 'function', name: 'latestRoundData', stateMutability: 'view', inputs: [],
    outputs: [
      { name: 'roundId', type: 'uint80' }, { name: 'answer', type: 'int256' }, { name: 'startedAt', type: 'uint256' },
      { name: 'updatedAt', type: 'uint256' }, { name: 'answeredInRound', type: 'uint80' },
    ],
  },
] as const

/** Chainlink equity feeds on Base report 8 decimals. */
export const FEED_DECIMALS = 8

/**
 * Converts positive values into integer basis points that sum to exactly 10000, each at least `minBps`
 * (Bankr's floor is 100 = 1%). Largest-remainder rounding; any name lifted to the floor is paid for by the others.
 */
export function toWeightsBps(values: number[], minBps = 100): number[] {
  const total = values.reduce((s, v) => s + v, 0)
  if (!(total > 0) || values.some((v) => !(v > 0))) throw new Error('every value must be positive')
  if (values.length * minBps > 10_000) throw new Error('too many components for the minimum weight')
  // Lift names below the floor, then share the rest pro rata among the others.
  const floored = new Set<number>()
  for (;;) {
    const freeTotal = values.reduce((s, v, i) => (floored.has(i) ? s : s + v), 0)
    const room = 10_000 - floored.size * minBps
    const next = values.findIndex((v, i) => !floored.has(i) && (v / freeTotal) * room < minBps)
    if (next === -1) break
    floored.add(next)
  }
  const freeTotal = values.reduce((s, v, i) => (floored.has(i) ? s : s + v), 0)
  const room = 10_000 - floored.size * minBps
  const exact = values.map((v, i) => (floored.has(i) ? minBps : (v / freeTotal) * room))
  const out = exact.map(Math.floor)
  let left = 10_000 - out.reduce((s, v) => s + v, 0)
  const order = exact.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0])
  for (const [, i] of order) {
    if (left <= 0) break
    out[i] += 1
    left -= 1
  }
  return out
}
