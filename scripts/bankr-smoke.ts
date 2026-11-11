/**
 * Read-only smoke test of src/lib/bankr.ts against Base mainnet. Sends nothing.
 *   bun scripts/bankr-smoke.ts [indexAddress]
 * Lists indexes from the Bankr API, reads the index's pools and NAV onchain, quotes a 100 USDC buy and the sell of
 * the quoted shares through Uniswap's V4Quoter (which runs Bankr's hook), and builds the Universal Router calldata.
 */
import { createPublicClient, formatUnits, http, type Address } from 'viem'
import { base } from 'viem/chains'
import { BANKR, bankrApi, encodeSwap, hookAbi, lensAbi, otherCurrency, quoterAbi, withSlippage, zeroForOne } from '../src/lib/bankr'

const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined) })

const list = await bankrApi.listIndexes()
console.log(`indexes on Base: ${list.length}`)
for (const i of list) console.log(`  ${i.symbol.padEnd(8)} ${i.kind.padEnd(6)} NAV $${i.navUsd.toFixed(2).padStart(10)}  ${i.address}`)

const index = (process.argv[2] ?? list.find((i) => i.kind !== 'tokens')?.address ?? list[0].address) as Address
const detail = await bankrApi.getIndex(index)
console.log(`\n${detail.symbol}: ${detail.components.length} components, API NAV/share $${detail.navPerShareUsd.toFixed(4)}, fee ${detail.feeBps} bps`)

const [stableKey] = await client.readContract({ address: BANKR.hook, abi: hookAbi, functionName: 'poolsOf', args: [index] })
const [, , navPerShareE18, complete] = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [index] })
console.log(`onchain NAV/share $${formatUnits(navPerShareE18, 18)} (complete=${complete})`)
console.log(`stable pool: ${stableKey.currency0} / ${stableKey.currency1}, buy zeroForOne=${zeroForOne(stableKey, BANKR.usdc)}`)

const quote = async (currencyIn: Address, amount: bigint) => {
  const { result } = await client.simulateContract({
    address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
    args: [{ poolKey: stableKey, zeroForOne: zeroForOne(stableKey, currencyIn), exactAmount: amount, hookData: '0x' }],
    blockTag: 'latest',
  })
  return result[0]
}

const usdcIn = 100_000_000n
const shares = await quote(BANKR.usdc, usdcIn)
const paid = Number(formatUnits(usdcIn, 6))
const valueAtNav = Number(formatUnits(shares, 18)) * Number(formatUnits(navPerShareE18, 18))
console.log(`buy 100 USDC -> ${formatUnits(shares, 18)} ${detail.symbol} (worth $${valueAtNav.toFixed(2)} at NAV, cost ${(((paid - valueAtNav) / paid) * 100).toFixed(2)}%)`)

const usdcBack = await quote(otherCurrency(stableKey, BANKR.usdc), shares)
console.log(`sell those shares -> ${formatUnits(usdcBack, 6)} USDC (round trip ${(((Number(formatUnits(usdcBack, 6)) - paid) / paid) * 100).toFixed(2)}%)`)

const data = encodeSwap(stableKey, BANKR.usdc, usdcIn, withSlippage(shares, 100), BigInt(Math.floor(Date.now() / 1000) + 600))
console.log(`router calldata: ${data.slice(0, 10)}… (${(data.length - 2) / 2} bytes)`)
