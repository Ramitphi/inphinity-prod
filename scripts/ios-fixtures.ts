/**
 * Writes the fixtures the iOS app's InphinityKit tests compare against (ios/InphinityKit/Tests/InphinityKitTests/
 * Fixtures/web-tx.json), generated with the web app's own code: src/lib/bankr.ts (swap, quote, redeem, claim, errors),
 * src/lib/funding.ts (gas buffer, approvals), src/lib/tradecost.ts, src/lib/create-check.ts, src/lib/geo.ts and the
 * ERC-8021 Builder Code suffix from ox. The Swift encoders must give the same bytes (DECISIONS §47).
 *
 * Reads Base mainnet for one live stock index (its pool key, a quote and a redeem preview), so the fixtures hold real
 * shapes. Sends nothing, signs nothing, needs no key.
 *   bun scripts/ios-fixtures.ts [indexAddress]
 */
import { writeFileSync } from 'node:fs'
import { Attribution } from 'ox/erc8021'
import {
  createPublicClient, encodeErrorResult, encodeFunctionData, erc20Abi, http, keccak256, parseAbi, toHex, type Address, type Hex,
} from 'viem'
import { base } from 'viem/chains'
import {
  BANKR, WETH, decodeRevert, encodeSwap, estimateMinBuy, feeSplitterAbi, hookAbi, lensAbi, permit2Abi, quoterAbi, revertAbi, vaultAbi,
  withSlippage, zeroForOne, type BuildCreate, type CreateBody,
} from '../src/lib/bankr'
import { approvalsNeeded, PERMIT2_LIFETIME, withGasBuffer } from '../src/lib/funding'
import { costVsNav, tooCostly } from '../src/lib/tradecost'
import { checkBuildCreate, factoryAbi } from '../src/lib/create-check'
import { gates, restriction } from '../src/lib/geo'

const OUT = new URL('../ios/InphinityKit/Tests/InphinityKitTests/Fixtures/web-tx.json', import.meta.url)
const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined) })
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const index = (process.argv[2] ?? MAG7).toLowerCase() as Address
const ME = '0x1111111111111111111111111111111111111111' as Address
const DEADLINE = 1_796_000_000n
const NOW = 1_796_000_000

const s = (v: bigint) => v.toString()

// ── Live index ───────────────────────────────────────────────────────────────────────────────────────────────────
const [stableKey] = await client.readContract({ address: BANKR.hook, abi: hookAbi, functionName: 'poolsOf', args: [index] })
const poolsOfOutput = await client.call({ to: BANKR.hook, data: encodeFunctionData({ abi: hookAbi, functionName: 'poolsOf', args: [index] }) })
const usdcIn = 100_000_000n
const quoteCall = (currencyIn: Address, amount: bigint) =>
  encodeFunctionData({ abi: quoterAbi, functionName: 'quoteExactInputSingle', args: [{ poolKey: stableKey, zeroForOne: zeroForOne(stableKey, currencyIn), exactAmount: amount, hookData: '0x' }] })
const quoted = await client.simulateContract({
  address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
  args: [{ poolKey: stableKey, zeroForOne: zeroForOne(stableKey, BANKR.usdc), exactAmount: usdcIn, hookData: '0x' }],
}).then((r) => r.result[0]).catch(() => 87_050_022_830_061_024_586n) // a stale-price revert still leaves a fixed shape
const shares = quoted < 10n ** 18n ? quoted : 10n ** 18n // previewRedeem reverts above the circulating supply
const previewCall = encodeFunctionData({ abi: lensAbi, functionName: 'previewRedeem', args: [index, shares] })
const previewOutput = (await client.call({ to: BANKR.lens, data: previewCall })).data!
const [tokens, amounts] = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, shares] })

const encodings = {
  index, poolKey: { ...stableKey, fee: stableKey.fee, tickSpacing: stableKey.tickSpacing },
  poolsOfCall: encodeFunctionData({ abi: hookAbi, functionName: 'poolsOf', args: [index] }),
  poolsOfOutput: poolsOfOutput.data,
  quoteBuyCall: quoteCall(BANKR.usdc, usdcIn),
  quoteSellCall: quoteCall(index, shares),
  buy: { amountIn: s(usdcIn), minOut: s(withSlippage(quoted, 100)), deadline: s(DEADLINE), data: encodeSwap(stableKey, BANKR.usdc, usdcIn, withSlippage(quoted, 100), DEADLINE) },
  sell: { amountIn: s(shares), minOut: s(withSlippage(99_000_000n, 100)), deadline: s(DEADLINE), data: encodeSwap(stableKey, index, shares, withSlippage(99_000_000n, 100), DEADLINE) },
  approveUsdc: { amount: s(usdcIn), data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [BANKR.permit2, usdcIn] }) },
  permit2Approve: {
    amount: s(usdcIn), expiration: NOW + PERMIT2_LIFETIME,
    data: encodeFunctionData({ abi: permit2Abi, functionName: 'approve', args: [BANKR.usdc, BANKR.universalRouter, usdcIn, NOW + PERMIT2_LIFETIME] }),
  },
  erc20AllowanceCall: encodeFunctionData({ abi: erc20Abi, functionName: 'allowance', args: [ME, BANKR.permit2] }),
  permit2AllowanceCall: encodeFunctionData({ abi: permit2Abi, functionName: 'allowance', args: [ME, BANKR.usdc, BANKR.universalRouter] }),
  previewRedeemCall: previewCall,
  previewRedeemOutput: previewOutput,
  redeem: {
    shares: s(shares), tokens, previewAmounts: amounts.map(s),
    data: encodeFunctionData({ abi: vaultAbi, functionName: 'redeem', args: [shares, ME, tokens, amounts.map((a) => withSlippage(a, 50)), []] }),
  },
  claimUsdc: encodeFunctionData({ abi: feeSplitterAbi, functionName: 'claim', args: [BANKR.usdc] }),
  claimBoth: encodeFunctionData({ abi: feeSplitterAbi, functionName: 'claimMany', args: [ME, [BANKR.usdc, WETH]] }),
  claimableCall: encodeFunctionData({ abi: feeSplitterAbi, functionName: 'claimable', args: [ME, BANKR.usdc] }),
  balanceOfCall: encodeFunctionData({ abi: vaultAbi, functionName: 'balanceOf', args: [ME] }),
  navCall: encodeFunctionData({ abi: lensAbi, functionName: 'navUsdE18', args: [index] }),
}

// ── Builder Code, hashing ────────────────────────────────────────────────────────────────────────────────────────
const builderSuffix = Attribution.toDataSuffix({ codes: ['bc_c8vbycik'] })
const keccak = ['', 'abc', 'Transfer(address,address,uint256)', 'x'.repeat(135), 'y'.repeat(136), 'z'.repeat(300)]
  .map((t) => ({ text: t, hash: keccak256(toHex(t)) }))

// ── Maths ────────────────────────────────────────────────────────────────────────────────────────────────────────
const gas = [0n, 1n, 21_000n, 2_583_000n, 3_900_001n, 12_345_678_901_234_567_890n].map((e) => ({ estimate: s(e), limit: s(withGasBuffer(e)) }))
const slippage = [[0n, 100], [1n, 100], [87_050_022_830_061_024_586n, 100], [99_999_999n, 50], [10n ** 30n + 7n, 100]].map(([q, b]) => ({ quoted: s(q as bigint), bps: b, min: s(withSlippage(q as bigint, b as number)) }))
const approvals = [
  { erc20Allowance: 0n, permit2Amount: 0n, permit2Expiration: 0, amount: 1n },
  { erc20Allowance: usdcIn, permit2Amount: usdcIn, permit2Expiration: NOW + 3600, amount: usdcIn },
  { erc20Allowance: usdcIn, permit2Amount: usdcIn, permit2Expiration: NOW + 119, amount: usdcIn },
  { erc20Allowance: usdcIn, permit2Amount: usdcIn, permit2Expiration: NOW + 120, amount: usdcIn },
  { erc20Allowance: usdcIn - 1n, permit2Amount: usdcIn * 2n, permit2Expiration: NOW + 9999, amount: usdcIn },
  { erc20Allowance: 2n ** 256n - 1n, permit2Amount: usdcIn - 1n, permit2Expiration: NOW + 9999, amount: usdcIn },
].map((p) => ({ ...p, erc20Allowance: s(p.erc20Allowance), permit2Amount: s(p.permit2Amount), amount: s(p.amount), now: NOW, need: approvalsNeeded({ ...p, now: NOW }) }))
const minBuy = [[1, 50], [2, 25], [7, 50], [20, 100], [3, 0]].map(([n, f]) => ({ components: n, feeBps: f, min: s(estimateMinBuy(n, f)) }))
const cost = [
  { side: 'buy', amountIn: 100_000_000n, out: 87_050_022_830_061_024_586n, nav: 1.14, feeBps: 50 },
  { side: 'buy', amountIn: 100_000_000n, out: 80_000_000_000_000_000_000n, nav: 1.14, feeBps: 50 },
  { side: 'sell', amountIn: 10n ** 20n, out: 113_000_000n, nav: 1.14, feeBps: 50 },
  { side: 'sell', amountIn: 10n ** 20n, out: 100_000_000n, nav: 1.14, feeBps: 100 },
].map((c) => {
  const v = costVsNav(c.side as 'buy' | 'sell', c.amountIn, c.out, c.nav)
  return { ...c, amountIn: s(c.amountIn), out: s(c.out), cost: v, tooCostly: tooCostly(v, c.feeBps) }
})

// ── Geo ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const geo = [['US', 'CA'], ['PR', undefined], ['GB', undefined], ['gb', undefined], ['IR', undefined], ['UA', '43'], ['UA', '30'], ['IN', 'MH'], [undefined, undefined], [' ', undefined]]
  .map(([country, region]) => ({ country: country ?? null, region: region ?? null, blocked: restriction(country, region) }))
const gateCases = [{ country: 'US' }, { country: 'IN' }, {}].flatMap((g) => [false, true].map((attested) => ({ ...g, attested, ...gates(g, attested) })))

// ── Reverts ──────────────────────────────────────────────────────────────────────────────────────────────────────
const AAPL = '0xb200000000000000000000c2e324d24d7eecd1fb' as Address
const NVDA = '0xb20000000000000000000078ee7ce2fe4908108c' as Address
const wrap = (inner: Hex) => encodeErrorResult({ abi: revertAbi, errorName: 'UnexpectedRevertBytes', args: [
  encodeErrorResult({ abi: revertAbi, errorName: 'WrappedError', args: [BANKR.hook, '0x12345678', inner, '0x'] }),
] })
const revertSamples = [
  encodeErrorResult({ abi: revertAbi, errorName: 'BuyTooSmall' }),
  wrap(encodeErrorResult({ abi: revertAbi, errorName: 'BuyTooSmall' })),
  wrap(encodeErrorResult({ abi: revertAbi, errorName: 'PriceStale', args: [AAPL] })),
  wrap(encodeErrorResult({ abi: revertAbi, errorName: 'LegOutOfBand', args: [NVDA, 10n ** 18n, 9n * 10n ** 17n] })),
  encodeErrorResult({ abi: revertAbi, errorName: 'ZeroShares' }),
  '0xdeadbeef' as Hex,
].map((data) => {
  const r = decodeRevert(data)
  return { data, name: r?.name ?? null, firstArg: r && typeof r.args[0] === 'string' ? r.args[0].toLowerCase() : null }
})
const nothingToClaim = encodeErrorResult({ abi: feeSplitterAbi, errorName: 'NothingToClaim' })

// ── checkBuildCreate ─────────────────────────────────────────────────────────────────────────────────────────────
const ZERO = '0x0000000000000000000000000000000000000000' as Address
const EVIL = '0x6666666666666666666666666666666666666666' as Address
const QUOTED = 87_050_022_830_061_024_586n
const body: CreateBody = {
  name: 'Release Check', symbol: 'RELCHK',
  components: [{ address: AAPL, weightBps: 5000 }, { address: NVDA, weightBps: 5000 }],
  rebalance: { mode: 'auto', rule: 'monthly', driftBps: 0 },
  firstBuy: { token: 'stable', amountRaw: '105000000' },
  fees: { feeBps: 50, holderShareBps: 0 },
}
const params = {
  name: 'Release Check', symbol: 'RELCHK', components: [AAPL, NVDA], weightsBps: [5000, 5000],
  rebalance: { mode: 2, rule: 1, driftBps: 0 }, rebalancer: ZERO, feeRecipient: ZERO, payToken: BANKR.usdc as Address,
  deadMintAmount: 1_200_172n, creatorBuyAmount: 105_000_000n, creatorBuyMinShares: 86_179_522_601_760_414_340n,
  salt: '0x99fbbba33c108019dc7e902e0ca68803759cf72e75739a581a79a09df570e807' as Hex, feeBps: 50, holderShareBps: 0,
}
type P = typeof params
const createData = (p: Partial<P> = {}) => encodeFunctionData({ abi: factoryAbi, functionName: 'createIndex', args: [{ ...params, ...p }] })
const approveData = (spender: Address = BANKR.factory, amount = 106_200_172n) => encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] })
const p2Data = (token: Address = BANKR.usdc, spender: Address = BANKR.factory, amount = 106_200_172n) =>
  encodeFunctionData({ abi: parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)']), functionName: 'approve', args: [token, spender, amount, 1_800_000_000] })
type T = BuildCreate['transactions'][number]
const tx = (to: string, data: string, extra: Partial<Record<keyof T, unknown>> = {}) => ({ to, data, value: '0x0', chainId: 8453, description: 'from the API', ...extra }) as unknown as T
const built = (txs: T[]): BuildCreate => ({ transactions: txs, indexAddress: '0xda8f3aba8bc4fb2276273598f4918f0a8d56f77b', sharesOut: QUOTED.toString() })
const A = () => tx(BANKR.usdc, approveData())
const C = (p: Partial<P> = {}) => tx(BANKR.factory, createData(p))
const createCases: { name: string; built: BuildCreate; body?: CreateBody; quoted?: string | null }[] = [
  { name: 'honest', built: built([A(), C()]) },
  { name: 'create alone, mixed case', built: built([tx(BANKR.factory.toUpperCase().replace('0X', '0x'), createData())]) },
  { name: 'own address as recipient and rebalancer', built: built([A(), C({ feeRecipient: ME, rebalancer: ME })]) },
  { name: 'approve to Permit2 then permit2 then create', built: built([tx(BANKR.usdc, approveData(BANKR.permit2)), tx(BANKR.permit2, p2Data()), C()]) },
  { name: 'no quote', built: built([A(), C()]), quoted: null },
  { name: 'zero quote', built: built([A(), C()]), quoted: '0' },
  { name: 'no transactions', built: built([]) },
  { name: 'four transactions', built: built([A(), A(), A(), C()]) },
  { name: 'weth first buy', built: built([A(), C()]), body: { ...body, firstBuy: { token: 'weth', amountRaw: '105000000' } } },
  { name: 'value', built: built([A(), tx(BANKR.factory, createData(), { value: '0x1' })]) },
  { name: 'value as number', built: built([A(), tx(BANKR.factory, createData(), { value: 5 })]) },
  { name: 'bad value', built: built([A(), tx(BANKR.factory, createData(), { value: 'zz' })]) },
  { name: 'other chain', built: built([A(), tx(BANKR.factory, createData(), { chainId: 1 })]) },
  { name: 'chain as string', built: built([A(), tx(BANKR.factory, createData(), { chainId: '8453' })]) },
  { name: 'bad data', built: built([A(), tx(BANKR.factory, 'nothex')]) },
  { name: 'bad to', built: built([A(), tx('0x1234', createData())]) },
  { name: 'unknown target', built: built([A(), tx(EVIL, createData())]) },
  { name: 'approval last', built: built([C(), A()]) },
  { name: 'approval too big', built: built([tx(BANKR.usdc, approveData(BANKR.factory, 200_000_000n)), C()]) },
  { name: 'approval to someone else', built: built([tx(BANKR.usdc, approveData(EVIL)), C()]) },
  { name: 'usdc transfer, not approval', built: built([tx(BANKR.usdc, encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [EVIL, 1n] })), C()]) },
  { name: 'trailing bytes on approval', built: built([tx(BANKR.usdc, approveData() + 'ab'), C()]) },
  { name: 'permit2 for other spender', built: built([tx(BANKR.permit2, p2Data(BANKR.usdc, EVIL)), C()]) },
  { name: 'permit2 too big', built: built([tx(BANKR.permit2, p2Data(BANKR.usdc, BANKR.factory, 10n ** 12n)), C()]) },
  { name: 'two permit2', built: built([tx(BANKR.permit2, p2Data()), tx(BANKR.permit2, p2Data()), C()]) },
  { name: 'trailing bytes on create', built: built([A(), tx(BANKR.factory, createData() + '00')]) },
  { name: 'not createIndex', built: built([A(), tx(BANKR.factory, approveData())]) },
  { name: 'name', built: built([A(), C({ name: 'Other' })]) },
  { name: 'symbol', built: built([A(), C({ symbol: 'OTHER' })]) },
  { name: 'basket', built: built([A(), C({ components: [AAPL, EVIL] })]) },
  { name: 'weights', built: built([A(), C({ weightsBps: [6000, 4000] })]) },
  { name: 'basket length', built: built([A(), C({ components: [AAPL], weightsBps: [10000] })]) },
  { name: 'rebalance', built: built([A(), C({ rebalance: { mode: 1, rule: 0, driftBps: 0 } })]) },
  { name: 'fee', built: built([A(), C({ feeBps: 100 })]) },
  { name: 'holder share', built: built([A(), C({ holderShareBps: 10 })]) },
  { name: 'fee recipient', built: built([A(), C({ feeRecipient: EVIL })]) },
  { name: 'rebalancer', built: built([A(), C({ rebalancer: EVIL })]) },
  { name: 'pay token', built: built([A(), C({ payToken: WETH })]) },
  { name: 'first buy amount', built: built([A(), C({ creatorBuyAmount: 1n })]) },
  { name: 'dead mint', built: built([A(), C({ deadMintAmount: 5_000_000n })]) },
  { name: 'no minimum', built: built([A(), C({ creatorBuyMinShares: 0n })]) },
  { name: 'minimum far below quote', built: built([A(), C({ creatorBuyMinShares: QUOTED / 2n })]) },
  { name: 'minimum exactly 95%', built: built([A(), C({ creatorBuyMinShares: (QUOTED * 9500n) / 10000n + 1n })]) },
  { name: 'drift rebalance', built: built([A(), C({ rebalance: { mode: 2, rule: 2, driftBps: 500 } })]), body: { ...body, rebalance: { mode: 'auto', rule: 'drift', driftBps: 500 } } },
]
const createCheck = createCases.map((c) => {
  const q = c.quoted === null ? undefined : BigInt(c.quoted ?? QUOTED.toString())
  const r = checkBuildCreate(c.built, c.body ?? body, ME, q)
  return {
    name: c.name, built: c.built, body: c.body ?? body, account: ME, quoted: q === undefined ? null : s(q),
    ok: r.ok, reason: r.ok ? null : r.reason, steps: r.ok ? r.steps.map((x) => ({ kind: x.kind, title: x.title, to: x.tx.to.toLowerCase(), data: x.tx.data })) : null,
  }
})

writeFileSync(OUT, JSON.stringify({
  generatedFrom: 'scripts/ios-fixtures.ts (web code: src/lib/bankr.ts, funding.ts, tradecost.ts, create-check.ts, geo.ts; ox/erc8021)',
  generatedAt: new Date().toISOString(), account: ME, now: NOW,
  builderSuffix, keccak, encodings, gas, slippage, approvals, minBuy, cost, geo, gateCases, revertSamples, nothingToClaim, createCheck,
}, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n')
console.log(`wrote ${OUT.pathname}: ${createCheck.length} create-check cases (${createCheck.filter((c) => c.ok).length} accepted), index ${index}, quote ${quoted}`)
