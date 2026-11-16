/**
 * Bakes live data for the launch video into data.js (indexes, MAG7 detail, eligible stocks, live Mag 7 cap weights
 * and a real 250 USDC buy quote from Uniswap's V4Quoter). Read-only; sends nothing.
 *   bun marketing/launch-video/data.ts
 */
import { createPublicClient, formatUnits, http } from 'viem'
import { base } from 'viem/chains'
import { writeFileSync } from 'node:fs'
import { BANKR, bankrApi, findMinBuy, hookAbi, lensAbi, quoterAbi, zeroForOne } from '../../src/lib/bankr'
import { FEED_DECIMALS, MAG7, feedAbi, toWeightsBps } from '../../src/lib/mag7'

const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined) })
const indexes = (await bankrApi.listIndexes({ kind: 'stocks', sort: 'strength' })).filter((i) => i.kind === 'stocks')
const mag7 = indexes.find((i) => i.symbol === 'MAG7') ?? indexes[0]
const detail = await bankrApi.getIndex(mag7.address)
const components = (await bankrApi.components('stocks')).filter((c) => c.eligible)

const rounds = await Promise.all(MAG7.map((s) => client.readContract({ address: s.feed, abi: feedAbi, functionName: 'latestRoundData' })))
const caps = MAG7.map((s, i) => ({ symbol: s.symbol, company: s.company, price: Number(rounds[i][1]) / 10 ** FEED_DECIMALS, cap: (Number(rounds[i][1]) / 10 ** FEED_DECIMALS) * s.shares }))
const bps = toWeightsBps(caps.map((c) => c.cap))

const [stableKey] = await client.readContract({ address: BANKR.hook, abi: hookAbi, functionName: 'poolsOf', args: [mag7.address] })
const usdcIn = 250_000_000n
const { result } = await client.simulateContract({
  address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
  args: [{ poolKey: stableKey, zeroForOne: zeroForOne(stableKey, BANKR.usdc), exactAmount: usdcIn, hookData: '0x' }], blockTag: 'latest',
})
const shares = result[0]
const [, , navPerShareE18] = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [mag7.address] })
const [tokens, amounts] = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [mag7.address, 25n * 10n ** 18n] })
const minBuy = await findMinBuy(async (amount) => {
  const r = await client.simulateContract({
    address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
    args: [{ poolKey: stableKey, zeroForOne: zeroForOne(stableKey, BANKR.usdc), exactAmount: amount, hookData: '0x' }], blockTag: 'latest',
  })
  return r.result[0]
}, detail.components.length, detail.feeBps)
const byAddr = new Map(detail.components.map((c) => [c.address.toLowerCase(), c]))

const data = {
  generatedAt: new Date().toISOString(),
  indexes: indexes.map((i) => ({ symbol: i.symbol, name: i.name, n: i.componentCount, basket: i.componentsPreview.map((c) => c.symbol.replace(/c$/, '')), nav: i.navUsd, change: i.change24hPct, vol: i.vol24hUsd, strength: i.strengthUsd, createdAt: i.createdAt })),
  mag7: {
    symbol: detail.symbol, name: detail.name, address: detail.address, navPerShare: detail.navPerShareUsd, nav: detail.navUsd, change: detail.change24hPct, vol: detail.vol24hUsd, fee: detail.feeBps,
    holdings: detail.components.filter((c) => c.lifecycle === 'active').map((c) => ({ t: c.symbol.replace(/c$/, ''), name: c.name, target: c.targetBps, now: c.currentBps, price: c.priceUsd, value: c.valueUsd })),
    buy: { usdc: 250, minBuy: minBuy === null ? null : formatUnits(minBuy, 6), shares: Number(formatUnits(shares, 18)), costPct: 100 * (1 - (Number(formatUnits(shares, 18)) * Number(formatUnits(navPerShareE18, 18))) / 250) },
    redeem: { shares: 25, out: tokens.map((t, i) => { const c = byAddr.get(t.toLowerCase()); return { t: (c?.symbol ?? t).replace(/c$/, ''), amount: Number(formatUnits(amounts[i], c?.decimals ?? 18)) } }) },
  },
  stocks: components.map((c) => ({ t: c.symbol.replace(/c$/, ''), name: c.name, source: c.priceSource, depth: c.depth2PctUsd })),
  caps: caps.map((c, i) => ({ ...c, bps: bps[i] })),
}
writeFileSync(new URL('./data.js', import.meta.url), `window.DATA = ${JSON.stringify(data, null, 1)};\n`)
console.log(`data.js: ${indexes.length} indexes, MAG7 NAV/share $${detail.navPerShareUsd.toFixed(2)}, 250 USDC -> ${data.mag7.buy.shares.toFixed(2)} MAG7, weights ${bps.join('/')}`)
