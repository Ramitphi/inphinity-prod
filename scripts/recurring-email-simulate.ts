/**
 * Recurring buys for an email-login wallet (DECISIONS §57), against the LIVE RecurringBuy with eth_call: no key, no
 * funds, nothing sent. Two owners: a fresh plain address (a Privy embedded wallet) and the same after an EIP-7702
 * delegation whose code reverts if called (Privy's sponsorship may delegate the wallet). For each: the app's approve
 * and createPlan, a keeper buy through the relay (plan put in storage at an unused id), cancel by the owner, and a
 * stranger's cancel refused.
 *
 *   bun scripts/recurring-email-simulate.ts
 */
import { createPublicClient, encodeAbiParameters, encodeFunctionData, erc20Abi, formatUnits, http, keccak256, numberToHex, pad, concat, type Address, type Hex } from 'viem'
import { base } from 'viem/chains'
import { BANKR, bankrApi } from '../src/lib/bankr'
import { RECURRING_ABI, RECURRING_BUY, RECURRING_RELAY, DEFAULT_BUYS, KEEPER_FEE, FREQUENCIES, defaultMaxCostBps } from '../src/lib/recurring'

const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || 'https://mainnet.base.org') })
const RB = RECURRING_BUY!, RELAY = RECURRING_RELAY!
const word = (n: bigint) => pad(numberToHex(n))
const usdc = (n: number) => BigInt(Math.round(n * 1e6))
const balSlot = (a: Address) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]))
const allowSlot = (o: Address, s: Address) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }],
  [s, keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [o, 10n]))]))
const idx = (await bankrApi.listIndexes()).find((i) => i.symbol === 'MAG7')!
const index = idx.address
const now = Number((await client.getBlock()).timestamp)
const nextId = await client.readContract({ address: RB, abi: RECURRING_ABI, functionName: 'planCount' }).catch(() => null)
console.log(`RecurringBuy ${RB} · relay ${RELAY} · index MAG7 ${index} · plans so far ${nextId ?? 'n/a'}`)

const REVERTER = '0x000000000000000000000000000000000000beef' as Address // any call into it reverts
let failed = 0
const check = (ok: boolean, label: string) => { if (!ok) failed++; console.log(`  ${ok ? '✓' : '✗'} ${label}`) }

for (const [kind, owner, ownerCode] of [
  ['fresh email wallet (plain address, no code)', '0x00000000000000000000000000000000e3a11001' as Address, undefined],
  ['email wallet after an EIP-7702 delegation (code reverts if called)', '0x00000000000000000000000000000000e3a11002' as Address, concat(['0xef0100', REVERTER])],
] as const) {
  console.log(`\n${kind}`)
  const amount = usdc(5), freq = 'weekly' as const, buys = DEFAULT_BUYS[freq], budget = amount * BigInt(buys)
  const cap = defaultMaxCostBps(50) // MAG7's index fee is 0.50%, as the app reads it on the index page
  const codeOv = ownerCode ? [{ address: owner, code: ownerCode }, { address: REVERTER, code: '0x60006000fd' as Hex }] : []
  // Setup step 1: USDC.approve(RecurringBuy, budget), as the app encodes it.
  try {
    const r = await client.call({ account: owner, to: BANKR.usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [RB, budget] }), stateOverride: codeOv })
    check(r.data === word(1n), `approve ${formatUnits(budget, 6)} USDC to RecurringBuy (no ETH: gas is sponsored)`)
  } catch (e) { check(false, `approve reverts: ${(e as Error).message.split('\n')[0]}`) }
  // Setup step 2: createPlan with the app's arguments, after that approval and with USDC in the wallet.
  const usdcOv = { address: BANKR.usdc, stateDiff: [{ slot: balSlot(owner), value: word(usdc(6)) }, { slot: allowSlot(owner, RB), value: word(budget) }] }
  try {
    const { result } = await client.simulateContract({ account: owner, address: RB, abi: RECURRING_ABI, functionName: 'createPlan',
      args: [index, amount, FREQUENCIES[freq].seconds, buys, cap, RELAY, KEEPER_FEE], stateOverride: [usdcOv, ...codeOv] })
    check(true, `createPlan $5 weekly × ${buys}, cap ${cap / 100}%, executor = relay → plan id ${result}`)
  } catch (e) { check(false, `createPlan reverts: ${(e as Error).message.split('\n').slice(0, 2).join(' ')}`) }
  // A keeper buy: the plan put in storage at an unused id, executor = relay, called from the relay as in production.
  const pid = 1_000_000n
  const planBase = BigInt(keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [pid, 0n])))
  const committed = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [owner, 2n]))
  const w0 = BigInt(owner) | (BigInt(now - 60) << 160n) | (BigInt(now + 365 * 86_400) << 200n) | (BigInt(cap) << 240n)
  const w1 = BigInt(index) | (BigInt(7 * 86_400) << 160n)
  const w3 = BigInt(RELAY)
  const planOv = { address: RB, stateDiff: [
    { slot: word(planBase), value: word(w0) }, { slot: word(planBase + 1n), value: word(w1) }, { slot: word(planBase + 2n), value: word(amount) },
    { slot: word(planBase + 3n), value: word(w3) }, { slot: word(planBase + 4n), value: word(amount) }, { slot: committed, value: word(amount) },
  ] }
  const p = await client.readContract({ address: RB, abi: RECURRING_ABI, functionName: 'plans', args: [pid], stateOverride: [planOv] })
  check(p.owner.toLowerCase() === owner.toLowerCase() && p.amount === amount, `test plan in storage (owner, $5, 1 buy left)`)
  try {
    const { result } = await client.simulateContract({ account: RELAY, address: RB, abi: RECURRING_ABI, functionName: 'buyPlan', args: [pid, 0n],
      stateOverride: [planOv, { address: BANKR.usdc, stateDiff: [{ slot: balSlot(owner), value: word(amount) }, { slot: allowSlot(owner, RB), value: word(amount) }] }, ...codeOv] })
    check(result > 0n, `keeper buy through the relay: $5 → ${formatUnits(result, 18)} MAG7 to the owner (contract checks it arrived)`)
  } catch (e) { check(false, `buyPlan reverts: ${(e as Error).message.split('\n').slice(0, 3).join(' ')}`) }
  try {
    await client.simulateContract({ account: owner, address: RB, abi: RECURRING_ABI, functionName: 'cancelPlan', args: [pid], stateOverride: [planOv, ...codeOv] })
    check(true, 'cancelPlan by the owner')
  } catch (e) { check(false, `cancelPlan reverts: ${(e as Error).message.split('\n').slice(0, 2).join(' ')}`) }
  try {
    await client.simulateContract({ account: '0x00000000000000000000000000000000000bad00', address: RB, abi: RECURRING_ABI, functionName: 'cancelPlan', args: [pid], stateOverride: [planOv] })
    check(false, 'a stranger cancelling should revert')
  } catch { check(true, 'a stranger cannot cancel it') }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed. Nothing was sent.')
process.exit(failed ? 1 : 0)
