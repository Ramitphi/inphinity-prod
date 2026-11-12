/**
 * Prints live market-cap weights for the Magnificent 7 from Chainlink feeds on Base. Read-only.
 *   bun scripts/mag7-weights.ts
 * Checks each feed's description matches its stock and flags prices older than 4 days.
 */
import { createPublicClient, http } from 'viem'
import { base } from 'viem/chains'
import { FEED_DECIMALS, MAG7, feedAbi, toWeightsBps } from '../src/lib/mag7'

const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined) })
const descAbi = [{ type: 'function', name: 'description', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] }] as const

const rows = await Promise.all(MAG7.map(async (s) => {
  const [round, desc] = await Promise.all([
    client.readContract({ address: s.feed, abi: feedAbi, functionName: 'latestRoundData' }),
    client.readContract({ address: s.feed, abi: descAbi, functionName: 'description' }),
  ])
  const price = Number(round[1]) / 10 ** FEED_DECIMALS
  const ageH = (Date.now() / 1000 - Number(round[3])) / 3600
  const ticker = s.symbol.replace(/c$/, '')
  if (!desc.includes(ticker)) throw new Error(`${s.symbol}: feed description "${desc}" does not match`)
  return { ...s, price, ageH, cap: price * s.shares }
}))

const bps = toWeightsBps(rows.map((r) => r.cap))
const total = rows.reduce((s, r) => s + r.cap, 0)
console.log(`MAG7 total market cap $${(total / 1e12).toFixed(2)}T\n`)
console.log('stock    price       shares          market cap   weight   bps   feed age')
rows.forEach((r, i) => console.log(
  `${r.symbol.padEnd(7)} $${r.price.toFixed(2).padStart(8)}  ${(r.shares / 1e9).toFixed(3).padStart(7)}B  $${(r.cap / 1e12).toFixed(3).padStart(6)}T  ${(bps[i] / 100).toFixed(2).padStart(6)}%  ${String(bps[i]).padStart(5)}  ${r.ageH.toFixed(1)}h${r.ageH > 96 ? '  STALE' : ''}`,
))
console.log(`\nsum ${bps.reduce((s, b) => s + b, 0)} bps`)
