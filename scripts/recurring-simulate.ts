/**
 * Runs RecurringBuy (contracts/RecurringBuy.sol) against live Base mainnet state with eth_call: no key, no funds,
 * nothing sent. The contract's code is placed at a spare address by a state override (it has no constructor state),
 * and a plan, the user's USDC and the user's approval are storage overrides, so `buyPlan` runs one real buy through
 * Bankr's hook.
 *
 *   forge build && bun scripts/recurring-simulate.ts [indexAddress]
 *   SIM_OWNER=0x… bun scripts/recurring-simulate.ts   (the plan owned by a real wallet, e.g. a Coinbase Smart Wallet)
 *
 * A local fork can't run the buy (Coinbase's stocks are Base precompiles that anvil and eth_simulateV1 don't run), so
 * the schedule, cap, cancel and spend-permission rules are covered by the Foundry tests in
 * contracts/test/RecurringBuy.t.sol instead, with the router mocked.
 */
import { readFileSync } from 'node:fs'
import { createPublicClient, encodeAbiParameters, formatUnits, http, keccak256, numberToHex, pad, type Address, type Hex } from 'viem'
import { base } from 'viem/chains'
import { BANKR, bankrApi } from '../src/lib/bankr'
import { RECURRING_ABI } from '../src/lib/recurring'

const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || 'https://mainnet.base.org') })
const artifact = JSON.parse(readFileSync('contracts/out/RecurringBuy.sol/RecurringBuy.json', 'utf8')) as { deployedBytecode: { object: Hex } }
const code = artifact.deployedBytecode.object

const X = '0x00000000000000000000000000000000000c0de1' as Address // where the simulation puts RecurringBuy
// The plan's owner. SIM_OWNER runs it for a real wallet instead, e.g. a deployed Coinbase Smart Wallet, to check that
// a smart wallet is treated exactly like MetaMask (a buy never runs the owner's code).
const user = (process.env.SIM_OWNER ?? '0x00000000000000000000000000000000000a11ce') as Address
const keeper = '0x000000000000000000000000000000000000b0b0' as Address
const fake = '0x000000000000000000000000000000000000dEaD' as Address

const index = (process.argv[2] ?? (await bankrApi.listIndexes()).find((i) => i.symbol === 'MAG7')!.address) as Address
const now = Number((await client.getBlock()).timestamp)
const usdcSlot = (a: Address) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, 9n]))
const usdc = (n: number) => BigInt(Math.round(n * 1e6))

// ── Live: one eth_call of buyPlan against current Base state ─────────────────────────────────────────────────────
// The plan, the user's commitment, USDC and approval to RecurringBuy are storage overrides. v2 layout (`forge inspect
// RecurringBuy storageLayout`): slot 0 mapping `_plans`, five words: owner | start << 160 | end << 200 |
// maxCostBps << 240; index | period << 160 | nextWindow << 192 | cancelled << 224; amount; executor | keeperFee << 160;
// remaining. Slot 2 mapping `committed`. Executor zero: anyone may trigger, so the keeper address needs no relay here.
const planBase = BigInt(keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [1n, 0n])))
const committedSlot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [user, 2n]))
const word = (n: bigint) => pad(numberToHex(n))
const slotHex = (n: bigint) => pad(numberToHex(n))
function planOverride(maxCostBps: number, amount: bigint) {
  const w0 = BigInt(user) | (BigInt(now - 60) << 160n) | (BigInt(now + 365 * 86_400) << 200n) | (BigInt(maxCostBps) << 240n)
  const w1 = BigInt(index) | (BigInt(7 * 86_400) << 160n)
  return {
    [slotHex(planBase)]: word(w0), [slotHex(planBase + 1n)]: word(w1), [slotHex(planBase + 2n)]: word(amount),
    [slotHex(planBase + 4n)]: word(amount), // remaining: this one buy
    [committedSlot]: word(amount),
  }
}
const allowanceSlot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }],
  [X, keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [user, 10n]))]))
const overrides = (maxCostBps: number, amount: bigint) => [
  { address: X, code, stateDiff: Object.entries(planOverride(maxCostBps, amount)).map(([slot, value]) => ({ slot: slot as Hex, value })) },
  { address: BANKR.usdc, stateDiff: [{ slot: usdcSlot(user), value: word(amount) }, { slot: allowanceSlot, value: word(amount) }] },
]

let failed = 0
const check = (ok: boolean, label: string) => { if (!ok) failed++; console.log(`${ok ? '✓' : '✗'} ${label}`) }

// The override really is plan 1 (guards the slot layout above).
const plan = await client.readContract({ address: X, abi: RECURRING_ABI, functionName: 'plans', args: [1n], stateOverride: overrides(300, usdc(25)) })
check(plan.owner.toLowerCase() === user.toLowerCase() && plan.index.toLowerCase() === index.toLowerCase() && plan.amount === usdc(25) && plan.remaining === usdc(25),
  `plan 1 in storage: ${formatUnits(plan.amount, 6)} USDC of the index every ${plan.period / 86_400} days, cap ${plan.maxCostBps / 100}%, 1 buy left`)

const floor = await client.readContract({ address: X, abi: RECURRING_ABI, functionName: 'navFloor', args: [index, usdc(25), 300], stateOverride: overrides(300, usdc(25)) })
try {
  const { result } = await client.simulateContract({ account: keeper, address: X, abi: RECURRING_ABI, functionName: 'buyPlan', args: [1n, 0n], stateOverride: overrides(300, usdc(25)) })
  check(result >= floor, `buyPlan through Bankr's real hook: 25 USDC → ${formatUnits(result, 18)} index tokens to the user (NAV floor ${formatUnits(floor, 18)})`)
} catch (e) { check(false, `buyPlan reverts: ${(e as Error).message.split('\n').slice(0, 3).join(' ')}`) }
try {
  await client.simulateContract({ account: keeper, address: X, abi: RECURRING_ABI, functionName: 'buyPlan', args: [1n, 0n], stateOverride: overrides(0, usdc(25)) })
  check(false, 'a 0% cost cap should revert: the index fee alone costs more than NAV')
} catch (e) { check(/TooLittleOut|reverted/.test((e as Error).message), 'a 0% cost cap reverts (the NAV floor is enforced)') }
try {
  await client.simulateContract({ account: keeper, address: X, abi: RECURRING_ABI, functionName: 'buyPlan', args: [1n, 10n ** 30n], stateOverride: overrides(300, usdc(25)) })
  check(false, 'an impossible minShares should revert')
} catch { check(true, 'a minShares above what the pool gives reverts') }
try {
  await client.simulateContract({ account: user, address: X, abi: RECURRING_ABI, functionName: 'createPlan', args: [fake, usdc(25), 86_400, 0, 1, 300, keeper, 0], stateOverride: overrides(300, usdc(25)) })
  check(false, 'a fake index should be refused')
} catch { check(true, 'createPlan refuses an address that is not a Bankr index') }
// A fresh contract (no plan 1) and an approval that covers the 30 buys' budget.
const approve30 = [{ address: X, code }, { address: BANKR.usdc, stateDiff: [{ slot: allowanceSlot, value: word(usdc(25 * 30)) }] }]
const real = await client.simulateContract({ account: user, address: X, abi: RECURRING_ABI, functionName: 'createPlan', args: [index, usdc(25), 86_400, 0, 30, 300, keeper, 0], stateOverride: approve30 })
check(real.result === 1n, 'createPlan accepts a real index with an approval for its 30 buys (plan id 1)')
try {
  await client.simulateContract({ account: user, address: X, abi: RECURRING_ABI, functionName: 'createPlan', args: [index, usdc(25), 86_400, 0, 31, 300, keeper, 0], stateOverride: approve30 })
  check(false, 'a plan bigger than the approval should be refused')
} catch (e) { check(/NotApproved|reverted/.test((e as Error).message), 'createPlan refuses a budget above the approval (NotApproved)') }

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed. Nothing was sent.')
process.exit(failed ? 1 : 0)
