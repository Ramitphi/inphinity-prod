/// <reference types="bun" />
/**
 * H-1: Bankr's build-create answer is checked before signing. The honest answer below has the shape and values of a
 * live build-create response (23 Nov 2026: approve exactly first buy + 1.200172 USDC dead mint to the factory, then
 * createIndex with zero fee recipient and rebalancer, minimum shares 1% under the quote), for a made-up account.
 */
import { describe, expect, test } from 'bun:test'
import { concat, encodeAbiParameters, encodeEventTopics, encodeFunctionData, erc20Abi, parseAbi, type Address, type Hex } from 'viem'
import { BANKR, type BuildCreate, type CreateBody } from './bankr'
import { checkBuildCreate, createdVault, factoryAbi } from './create-check'

const ME: Address = '0x1111111111111111111111111111111111111111'
const EVIL: Address = '0x6666666666666666666666666666666666666666'
const ZERO: Address = '0x0000000000000000000000000000000000000000'
const AAPL: Address = '0xb200000000000000000000c2e324d24d7eecd1fb'
const NVDA: Address = '0xb20000000000000000000078ee7ce2fe4908108c'
const TSLA: Address = '0xb2000000000000000000001e800a7f5189430cd0'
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
const tx = (to: Address, data: Hex, extra: Partial<BuildCreate['transactions'][number]> = {}) => ({ to, data, value: '0x0' as Hex, chainId: 8453, description: 'from the API', ...extra })
const honest = (): BuildCreate => ({
  transactions: [
    tx(BANKR.usdc, approveData(), { description: 'Approve exactly 106200172 USDC base units for the index factory' }),
    tx(BANKR.factory, createData(), { description: 'Create RELCHK with its basket of 2 tokens' }),
  ],
  indexAddress: '0xda8f3aba8bc4fb2276273598f4918f0a8d56f77b', sharesOut: QUOTED.toString(),
})
const check = (b: BuildCreate, q: bigint | undefined = QUOTED) => checkBuildCreate(b, body, ME, q)
const refused = (b: BuildCreate) => { const r = check(b); expect(r.ok).toBe(false); return r.ok ? '' : r.reason }

describe('checkBuildCreate: what is accepted', () => {
  test('the live shape passes, with labels the app writes', () => {
    const r = check(honest())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.steps.map((s) => s.kind)).toEqual(['approve', 'create'])
    expect(r.steps[0].title).toBe("Approve 106.200172 USDC for Bankr's index factory")
    expect(r.steps[1].title).toBe('Create RELCHK')
    expect(r.steps.map((s) => s.title).join(' ')).not.toContain('from the API')
    expect(r.steps[1].tx).toEqual({ to: BANKR.factory, data: createData(), value: 0n })
  })
  test('create alone (allowance already in place), own address as recipient, mixed-case addresses', () => {
    const b = honest()
    b.transactions = [tx(BANKR.factory.toLowerCase() as Address, createData({ feeRecipient: ME, rebalancer: ME, components: [NVDA, AAPL] }))]
    expect(check(b).ok).toBe(true)
  })
  test('a Permit2 route to the factory', () => {
    const permit = encodeFunctionData({ abi: parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)']), functionName: 'approve', args: [BANKR.usdc, BANKR.factory, 106_200_172n, 1_800_000_000] })
    const b = honest()
    b.transactions = [tx(BANKR.usdc, approveData(BANKR.permit2)), tx(BANKR.permit2, permit), b.transactions[1]]
    expect(check(b).ok).toBe(true)
  })
})

describe('checkBuildCreate: tampered answers are refused', () => {
  test('approval to another address, or for too much', () => {
    const b = honest(); b.transactions[0] = tx(BANKR.usdc, approveData(EVIL))
    expect(refused(b)).toContain('unknown address')
    const c = honest(); c.transactions[0] = tx(BANKR.usdc, approveData(BANKR.factory, 2n ** 256n - 1n))
    expect(refused(c)).toContain('more than your first buy')
  })
  test('a USDC transfer instead of an approval', () => {
    const b = honest(); b.transactions[0] = tx(BANKR.usdc, encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [EVIL, 105_000_000n] }))
    expect(refused(b)).toContain('not an approval')
  })
  test('an extra transaction, a foreign address, or the wrong order', () => {
    const b = honest(); b.transactions.splice(1, 0, tx(EVIL, '0x'))
    expect(refused(b)).toContain('not USDC, Permit2')
    const c = honest(); c.transactions.reverse()
    expect(check(c).ok).toBe(false)
    const d = honest(); d.transactions = [...d.transactions, ...d.transactions]
    expect(refused(d)).toContain('one to three')
    const e = honest(); e.transactions = [e.transactions[0]]
    expect(check(e).ok).toBe(false)
  })
  test('ETH value or another chain', () => {
    const b = honest(); b.transactions[1] = { ...b.transactions[1], value: '0x1' }
    expect(refused(b)).toContain('send ETH')
    const c = honest(); c.transactions[1] = { ...c.transactions[1], chainId: 1 }
    expect(refused(c)).toContain('not for Base')
  })
  test('fee recipient or rebalancer swapped for someone else', () => {
    const b = honest(); b.transactions[1] = tx(BANKR.factory, createData({ feeRecipient: EVIL }))
    expect(refused(b)).toContain('fees would go to someone else')
    const c = honest(); c.transactions[1] = tx(BANKR.factory, createData({ rebalancer: EVIL }))
    expect(refused(c)).toContain('rebalancing')
  })
  test('name, ticker, basket, weights, mode, fees, pay token or first buy changed', () => {
    const cases: [Partial<P>, string][] = [
      [{ name: 'Release Check ' }, 'name'],
      [{ symbol: 'RELCHX' }, 'ticker'],
      [{ components: [AAPL, TSLA] }, 'basket'],
      [{ weightsBps: [9000, 1000] }, 'weights'],
      [{ components: [AAPL] , weightsBps: [10000] }, 'basket'],
      [{ rebalance: { mode: 1, rule: 0, driftBps: 0 } }, 'rebalancing'],
      [{ feeBps: 100 }, 'fee settings'],
      [{ holderShareBps: 0, feeBps: 50, payToken: EVIL }, 'USDC'],
      [{ creatorBuyAmount: 1_000_000_000n }, 'first buy'],
      [{ deadMintAmount: 50_000_000n }, 'setup amount'],
      [{ creatorBuyMinShares: 0n }, 'no minimum'],
      [{ creatorBuyMinShares: 1n }, 'far below the quote'],
    ]
    for (const [p, want] of cases) {
      const b = honest(); b.transactions[1] = tx(BANKR.factory, createData(p))
      expect(refused(b)).toContain(want)
    }
  })
  test('trailing bytes, an unknown selector or a different factory', () => {
    const b = honest(); b.transactions[1] = tx(BANKR.factory, concat([createData(), '0xdeadbeef']))
    expect(refused(b)).toContain('not "create index"')
    const c = honest(); c.transactions[1] = tx(BANKR.factory, '0x12345678')
    expect(check(c).ok).toBe(false)
    const d = honest(); d.transactions[1] = tx('0x49a3A6D33110425099A9f070d22f576f592b46eC', createData())
    expect(refused(d)).toContain('not USDC, Permit2')
  })
  test('the reason is plain words and says nothing was sent', () => {
    const b = honest(); b.transactions[1] = tx(BANKR.factory, createData({ feeRecipient: EVIL }))
    expect(refused(b)).toMatch(/^Inphinity stopped this before your wallet: .* Nothing was sent\. Try again later\.$/)
  })
})

describe('createdVault', () => {
  test('reads the vault from the factory\'s IndexCreated event for this creator', () => {
    const vault: Address = '0xda8f3aba8bc4fb2276273598f4918f0a8d56f77b'
    const topics = encodeEventTopics({ abi: factoryAbi, eventName: 'IndexCreated', args: { vault, creator: ME } })
    const data = encodeAbiParameters(
      [{ type: 'string' }, { type: 'string' }, { type: 'address[]' }, { type: 'uint16[]' }, { type: 'bytes32' }, { type: 'bytes32' },
        { type: 'tuple', components: [{ type: 'uint16' }, { type: 'uint16' }] }, { type: 'uint16' },
        { type: 'tuple', components: [{ type: 'uint8' }, { type: 'uint8' }, { type: 'uint16' }] }, { type: 'bool' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }],
      ['Release Check', 'RELCHK', [AAPL, NVDA], [5000, 5000], `0x${'1'.repeat(64)}`, `0x${'2'.repeat(64)}`, [50, 0], 6000, [2, 1, 0], false, true, 1n, 2n],
    )
    const log = { address: BANKR.factory, topics, data } as never
    expect(createdVault([log], ME)?.toLowerCase()).toBe(vault)
    expect(createdVault([log], EVIL)).toBeUndefined()
    expect(createdVault([{ ...(log as object), address: EVIL } as never], ME)).toBeUndefined()
  })
})

describe('checkBuildCreate: hardening from the 26 Nov security review', () => {
  test('no quote means no check of the minimum shares, so the build is refused', () => {
    const r = checkBuildCreate(honest(), body, ME, undefined)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain('no current quote')
    expect(check(honest(), 0n).ok).toBe(false)
  })
  test('a transaction whose address is not a string or not 20 bytes is refused, not thrown', () => {
    const b = honest()
    b.transactions[1] = { ...b.transactions[1], to: undefined as unknown as Address }
    expect(refused(b)).toContain('unreadable address')
    const c = honest()
    c.transactions[1] = { ...c.transactions[1], to: `${BANKR.factory}00` as Address }
    expect(refused(c)).toContain('unreadable address')
  })
})
