/**
 * Read-only smoke test of src/lib/bankr.ts against Base mainnet. Sends nothing.
 *   bun scripts/bankr-smoke.ts [indexAddress]
 * Lists indexes from the Bankr API, reads the index's pools and NAV onchain, quotes a 100 USDC buy and the sell of
 * the quoted shares through Uniswap's V4Quoter (which runs Bankr's hook), and builds the Universal Router calldata.
 * Then checks that a too-small buy decodes to Bankr's BuyTooSmall and prints the minimum buy of every index.
 * Last, asks build-create for the unsigned transactions of a probe index (USDC and WETH first buys) and checks they
 * pass validateBuildCreate, so a change in what Bankr returns shows up here before it blocks the Create page.
 */
import { createPublicClient, formatUnits, http, type Address } from 'viem'
import { base } from 'viem/chains'
import {
  BANKR, BankrApiError, bankrApi, bankrRevert, encodeSwap, estimateMinBuy, findMinBuy, hookAbi, lensAbi, maxApprovalExtra, otherCurrency,
  quoterAbi, validateBuildCreate, withSlippage, zeroForOne, type Blocker, type CreateBody,
} from '../src/lib/bankr'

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

const quote = async (currencyIn: Address, amount: bigint, key = stableKey) => {
  const { result } = await client.simulateContract({
    address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
    args: [{ poolKey: key, zeroForOne: zeroForOne(key, currencyIn), exactAmount: amount, hookData: '0x' }],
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

// A too-small buy reverts inside Bankr's hook; the quoter wraps it in UnexpectedRevertBytes(WrappedError(…)).
const tiny = await quote(BANKR.usdc, 1n).then(() => null, (e: unknown) => bankrRevert(e))
if (tiny?.name !== 'BuyTooSmall') throw new Error(`expected BuyTooSmall for a 0.000001 USDC buy, got ${tiny?.name ?? 'a fill'}`)
console.log('buy 0.000001 USDC -> reverts with IndexHook.BuyTooSmall() (decoded through the quoter wrappers)')

console.log('\nminimum buy per index (smallest whole cent the quoter fills):')
for (const i of list) {
  const d = await bankrApi.getIndex(i.address)
  const [key] = await client.readContract({ address: BANKR.hook, abi: hookAbi, functionName: 'poolsOf', args: [i.address] })
  const min = await findMinBuy((a) => quote(BANKR.usdc, a, key), d.components.length, d.feeBps)
  const est = formatUnits(estimateMinBuy(d.components.length, d.feeBps), 6)
  console.log(`  ${i.symbol.padEnd(8)} ${String(d.components.length).padStart(2)} tokens, fee ${String(d.feeBps).padStart(3)} bps: ${min === null ? 'n/a (quote fails for another reason)' : `${formatUnits(min, 6)} USDC`} (estimate ${est})`)
}

// build-create only builds: nothing is signed or sent. It refuses accounts that can't pay, so the `account` is a public
// contract that holds the pay token (Aave v3's aBasUSDC and aBasWETH reserves); no one can sign for it.
console.log('\nbuild-create answers checked by validateBuildCreate:')
const stocks = (await bankrApi.components('stocks')).filter((c) => c.eligible).slice(0, 2)
const probes: { account: Address; firstBuy: CreateBody['firstBuy']; decimals: number; unit: string }[] = [
  { account: '0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB', firstBuy: { token: 'stable', amountRaw: '105000000' }, decimals: 6, unit: 'USDC' },
  { account: '0xD4a0e0b9149BCee3C920d2E00b5dE09138fd8bb7', firstBuy: { token: 'weth', amountRaw: '70000000000000000' }, decimals: 18, unit: 'WETH' },
]
for (const p of probes) {
  const build = (firstBuy: CreateBody['firstBuy']) => bankrApi.buildCreate(p.account, {
    name: 'Validation Probe', symbol: 'ZQPROBE1', components: stocks.map((c) => ({ address: c.address, weightBps: 5000 })),
    rebalance: { mode: 'manual', rule: 'none', driftBps: 0 }, firstBuy, fees: { feeBps: 50, holderShareBps: 0 },
  }).then((res) => ({ res, firstBuy }))
  const blockers = (e: unknown) => (e instanceof BankrApiError && e.status === 409 ? (e.body as { blockers?: Blocker[] }).blockers ?? [] : null)
  // If the amount is under the $100 floor at today's price, retry once a little above the minimum the API names.
  const built = await build(p.firstBuy).catch((e: unknown) => {
    const min = blockers(e)?.find((b) => b.code === 'SEED_BELOW_FLOOR')?.minBuyRaw
    if (!min) throw e
    return build({ ...p.firstBuy, amountRaw: ((BigInt(min) * 105n) / 100n).toString() })
  }).catch((e: unknown) => {
    const b = blockers(e)
    if (!b) throw e
    console.log(`  ${p.unit}: skipped, the API would not build (${b.map((x) => x.code).join(', ')})`)
    return null
  })
  if (!built) continue
  const checked = validateBuildCreate(built.res, built.firstBuy)
  if (!checked.ok) throw new Error(`validateBuildCreate rejected Bankr's ${p.unit} answer: ${checked.reason}`)
  const want = BigInt(built.firstBuy.amountRaw)
  const extra = BigInt(`0x${checked.approve.data.slice(74)}`) - want
  console.log(`  ${p.unit}: ok. First buy ${formatUnits(want, p.decimals)}, approval +${formatUnits(extra, p.decimals)} ${p.unit} (allowed up to +${formatUnits(maxApprovalExtra(built.firstBuy.token, want), p.decimals)}), create ${checked.create.data.slice(0, 10)} on the factory`)
}
