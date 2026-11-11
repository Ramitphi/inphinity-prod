/**
 * Simulates Inphinity's three Bankr index writes against Base mainnet with eth_call state overrides: no key, no funds,
 * nothing sent. A fresh address is given USDC, Permit2 allowances and index shares only inside the simulation.
 *   bun scripts/bankr-simulate.ts [indexAddress]
 * Checks: buy (USDC → index via Universal Router), sell (index → USDC), redeem (index → basket on the vault).
 */
import {
  createPublicClient, encodeAbiParameters, erc20Abi, formatUnits, http, keccak256, maxUint160, numberToHex, pad,
  type Address, type Hex, type StateOverride,
} from 'viem'
import { base } from 'viem/chains'
import {
  BANKR, bankrApi, encodeSwap, hookAbi, lensAbi, otherCurrency, quoterAbi, vaultAbi, withSlippage, zeroForOne,
} from '../src/lib/bankr'

const client = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || undefined) })
const me = '0x1111111111111111111111111111111111111111' as Address // fresh address, holds nothing on mainnet
const deadline = BigInt(Math.floor(Date.now() / 1000) + 600)

const index = (process.argv[2] ?? (await bankrApi.listIndexes()).find((i) => i.kind !== 'tokens')!.address) as Address
const [stableKey] = await client.readContract({ address: BANKR.hook, abi: hookAbi, functionName: 'poolsOf', args: [index] })

/** keccak256(abi.encode(key, slot)): a Solidity mapping entry. */
const mapSlot = (key: Hex, slot: Hex): Hex => keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [pad(key), pad(slot)]))
const word = (n: bigint): Hex => pad(numberToHex(n))

/** Finds the storage slot of `token`'s balance mapping by overriding candidates and reading balanceOf. */
async function balanceSlot(token: Address, candidates: Hex[]): Promise<Hex> {
  for (const slot of candidates) {
    const probe = 123_456_789n
    const bal = await client.readContract({
      address: token, abi: erc20Abi, functionName: 'balanceOf', args: [me],
      stateOverride: [{ address: token, stateDiff: [{ slot: mapSlot(me, slot), value: word(probe) }] }],
    })
    if (bal === probe) return slot
  }
  throw new Error(`balance slot not found for ${token}`)
}

const OZ_ERC20 = '0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00' as Hex // ERC-7201 namespace
const small = Array.from({ length: 16 }, (_, i) => pad(numberToHex(i)))
const usdcSlot = await balanceSlot(BANKR.usdc, [pad('0x09'), ...small])
const shareSlot = await balanceSlot(index, [OZ_ERC20, ...small])
console.log(`slots: USDC balances ${BigInt(usdcSlot)}, index balances ${shareSlot.length > 6 && BigInt(shareSlot) > 99n ? 'ERC-7201' : BigInt(shareSlot)}`)

/**
 * Overrides: `me` holds `amount` of `token`, has approved Permit2 for it (ERC-20 allowance) and has a Permit2
 * allowance to the router (Permit2 `allowance` mapping at slot 1: amount uint160 | expiration uint48 << 160).
 */
function funded(token: Address, slot: Hex, amount: bigint, allowanceSlot: Hex): StateOverride {
  const erc20Allowance = mapSlot(BANKR.permit2, mapSlot(me, allowanceSlot))
  const p2 = mapSlot(BANKR.universalRouter, mapSlot(token, mapSlot(me, pad('0x01'))))
  const expiration = BigInt(Math.floor(Date.now() / 1000) + 86_400)
  return [
    { address: token, stateDiff: [{ slot: mapSlot(me, slot), value: word(amount) }, { slot: erc20Allowance, value: word(amount) }] },
    { address: BANKR.permit2, stateDiff: [{ slot: p2, value: word((expiration << 160n) | maxUint160) }] },
  ]
}

const quote = async (currencyIn: Address, amount: bigint) => (await client.simulateContract({
  address: BANKR.v4Quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
  args: [{ poolKey: stableKey, zeroForOne: zeroForOne(stableKey, currencyIn), exactAmount: amount, hookData: '0x' }],
  blockTag: 'latest',
})).result[0]

/** Simulates router.execute from `me`. TAKE_ALL enforces the minimum output, so no revert means the trade fills. */
async function simulateExecute(label: string, data: Hex, overrides: StateOverride) {
  await client.call({ account: me, to: BANKR.universalRouter, data, stateOverride: overrides, blockTag: 'latest' })
  console.log(`✓ ${label}: router.execute succeeds in simulation`)
}

// USDC allowance mapping (FiatToken v2.2 `allowed`) is slot 10.
const usdcIn = 100_000_000n
const sharesQuoted = await quote(BANKR.usdc, usdcIn)
await simulateExecute(`buy 100 USDC → ≥ ${formatUnits(withSlippage(sharesQuoted, 100), 18)} shares`,
  encodeSwap(stableKey, BANKR.usdc, usdcIn, withSlippage(sharesQuoted, 100), deadline),
  funded(BANKR.usdc, usdcSlot, usdcIn, pad('0x0a')))

// A too-high minimum must revert: proves amountOutMinimum is enforced by the encoding.
try {
  await simulateExecute('buy with minOut above the quote', encodeSwap(stableKey, BANKR.usdc, usdcIn, sharesQuoted * 2n, deadline),
    funded(BANKR.usdc, usdcSlot, usdcIn, pad('0x0a')))
  throw new Error('expected a revert')
} catch (e) {
  if ((e as Error).message === 'expected a revert') throw e
  console.log('✓ buy with minOut above the quote reverts (slippage guard works)')
}

// Sell: index allowance mapping is the next slot after balances for OZ ERC20 (namespace + 1).
const shareAllowanceSlot = pad(numberToHex(BigInt(shareSlot) + 1n))
const usdcQuoted = await quote(otherCurrency(stableKey, BANKR.usdc), sharesQuoted)
await simulateExecute(`sell ${formatUnits(sharesQuoted, 18)} shares → ≥ ${formatUnits(withSlippage(usdcQuoted, 100), 6)} USDC`,
  encodeSwap(stableKey, index, sharesQuoted, withSlippage(usdcQuoted, 100), deadline),
  funded(index, shareSlot, sharesQuoted, shareAllowanceSlot))

// Redeem: shares for the basket, on the vault. No approvals needed.
const [tokens, amounts] = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'previewRedeem', args: [index, sharesQuoted] })
const sim = await client.simulateContract({
  account: me, address: index, abi: vaultAbi, functionName: 'redeem',
  args: [sharesQuoted, me, tokens, amounts.map((a) => withSlippage(a, 50)), []],
  stateOverride: [{ address: index, stateDiff: [{ slot: mapSlot(me, shareSlot), value: word(sharesQuoted) }] }],
  blockTag: 'latest',
})
console.log(`✓ redeem ${formatUnits(sharesQuoted, 18)} shares → ${sim.result[0].length} tokens (${sim.result[2].filter(Boolean).length} deferred)`)
