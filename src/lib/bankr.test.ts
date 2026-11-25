/// <reference types="bun" />
/**
 * validateBuildCreate (src/lib/bankr.ts): the check between Bankr's build-create answer and the user's wallet. The
 * fixtures are the answers api.bankr.bot gave on 25 Nov 2026 for a 105 USDC and a 0.07 WETH first buy. No network.
 */
import { describe, expect, test } from 'bun:test'
import { encodeFunctionData, erc20Abi, maxUint256, parseAbi, toFunctionSelector, type Address, type Hex } from 'viem'
import { BANKR, CREATE_INDEX_SELECTOR, maxApprovalExtra, validateBuildCreate, type CreateBody } from './bankr.ts'

const createAbi = parseAbi([
  'struct ModeConfig { uint8 mode; uint8 rule; uint16 driftBps; }',
  'struct CreateParams { string name; string symbol; address[] components; uint16[] weightsBps; ModeConfig rebalance; address rebalancer; address feeRecipient; address payToken; uint256 deadMintAmount; uint256 creatorBuyAmount; uint256 creatorBuyMinShares; bytes32 salt; uint16 feeBps; uint16 holderShareBps; }',
  'function createIndex(CreateParams p) returns (address vault)',
])
const ZERO = '0x0000000000000000000000000000000000000000'
const createData = (payToken: Address, deadMintAmount: bigint, creatorBuyAmount: bigint) => encodeFunctionData({
  abi: createAbi, functionName: 'createIndex',
  args: [{
    name: 'Validation Probe', symbol: 'ZQPROBE1',
    components: ['0xb200000000000000000000C2e324d24d7eEcd1fb', '0xb200000000000000000000d9192b6B456483C2E8'], weightsBps: [5000, 5000],
    rebalance: { mode: 1, rule: 0, driftBps: 0 }, rebalancer: ZERO, feeRecipient: ZERO, payToken, deadMintAmount, creatorBuyAmount,
    creatorBuyMinShares: 86181030553655331703n, salt: '0x80e3f6f78fa433ea78bc049a99f3ee4013b93817d618a922f16af3ea761fcf22', feeBps: 50, holderShareBps: 0,
  }],
})
const approveData = (spender: Address, amount: bigint) => encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] })

type Tx = { to: string; data: string; value: unknown; chainId: unknown; description?: string }
const STABLE: CreateBody['firstBuy'] = { token: 'stable', amountRaw: '105000000' }
const WETH: CreateBody['firstBuy'] = { token: 'weth', amountRaw: '70000000000000000' }
const FACTORY_LOWER = '0x49a3a6d33110425099a9f070d22f576f592b46eb' // the API answers in lowercase; BANKR.factory is checksummed

/** The live answer for a 105 USDC first buy, as the API sent it (approval calldata verbatim). */
const stable = (): { transactions: Tx[]; indexAddress: string; sharesOut: string } => ({
  transactions: [
    {
      to: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      data: '0x095ea7b300000000000000000000000049a3a6d33110425099a9f070d22f576f592b46eb0000000000000000000000000000000000000000000000000000000006547c57',
      value: '0x0', chainId: 8453, description: 'Approve exactly 106200151 USDC base units for the index factory',
    },
    { to: FACTORY_LOWER, data: createData(BANKR.usdc, 1200151n, 105000000n), value: '0x0', chainId: 8453, description: 'Create ZQPROBE1 with its basket of 2 tokens' },
  ],
  indexAddress: '0x1e987f61e4ba067eb55d2e4caa77b0ff5c3105bb', sharesOut: '87051546013793264347',
})
/** The live answer for a 0.07 WETH first buy. */
const weth = () => ({
  transactions: [
    {
      to: '0x4200000000000000000000000000000000000006',
      data: '0x095ea7b300000000000000000000000049a3a6d33110425099a9f070d22f576f592b46eb00000000000000000000000000000000000000000000000000fb3879c69ab815',
      value: '0x0', chainId: 8453, description: 'Approve exactly 70712314828601365 WETH base units for the index factory',
    },
    { to: FACTORY_LOWER, data: createData(BANKR.weth, 712314828601365n, 70000000000000000n), value: '0x0', chainId: 8453, description: 'Create ZQPROBE1 with its basket of 2 tokens' },
  ] as Tx[],
  indexAddress: '0x1e987f61e4ba067eb55d2e4caa77b0ff5c3105bb', sharesOut: '96801999946274690356',
})
/** The stable answer with one change. */
const withTx = (i: 0 | 1, patch: Partial<Tx>) => { const r = stable(); r.transactions[i] = { ...r.transactions[i], ...patch }; return r }
const reason = (res: unknown, firstBuy = STABLE) => { const c = validateBuildCreate(res, firstBuy); return c.ok ? 'ok' : c.reason }

describe('accepts what Bankr returns', () => {
  test('a USDC first buy: approval then createIndex, addresses in any letter case', () => {
    const c = validateBuildCreate(stable(), STABLE)
    expect(c.ok).toBe(true)
    if (!c.ok) return
    // Only to, data and a zero value go on to the wallet; the API's description and chainId are dropped.
    expect(c.approve).toEqual({ to: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', data: stable().transactions[0].data as Hex, value: 0n })
    expect(c.create).toEqual({ to: FACTORY_LOWER, data: stable().transactions[1].data as Hex, value: 0n })
    expect(c.indexAddress).toBe('0x1e987f61e4ba067eb55d2e4caa77b0ff5c3105bb')
    expect(reason(withTx(0, { to: BANKR.usdc.toUpperCase().replace('0X', '0x') }))).toBe('ok')
    expect(reason(withTx(1, { to: BANKR.factory }))).toBe('ok')
    expect(reason(withTx(0, { data: approveData(BANKR.factory, 106200151n).toUpperCase().replace('0X', '0x') }))).toBe('ok')
  })

  test('the docs example: 106.200259 USDC approved for a 105 USDC first buy', () => {
    expect(reason(withTx(0, { data: approveData(BANKR.factory, 106200259n) }))).toBe('ok')
  })

  test('a WETH first buy approves WETH, not USDC', () => {
    expect(reason(weth(), WETH)).toBe('ok')
    expect(reason(weth(), STABLE)).toBe('The approval is on 0x4200000000000000000000000000000000000006, not USDC.')
    expect(reason(stable(), WETH)).toBe('The approval is on 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913, not WETH.')
  })

  test('the create selector is createIndex(CreateParams) from the published factory ABI', () => {
    expect(toFunctionSelector(createAbi[0])).toBe(CREATE_INDEX_SELECTOR)
  })

  test('a zero value written as "0x0", "0x00" or "0"', () => {
    for (const value of ['0x0', '0x00', '0']) expect(reason(withTx(1, { value }))).toBe('ok')
  })
})

describe('bounds the approval', () => {
  const approving = (amount: bigint, r = stable()) => { r.transactions[0].data = approveData(BANKR.factory, amount); return r }

  test('USDC: from the first buy up to 2 USDC above it', () => {
    expect(maxApprovalExtra('stable', 105000000n)).toBe(2_000_000n)
    expect(maxApprovalExtra('stable', 1_000_000_000n)).toBe(2_000_000n)
    expect(reason(approving(105000000n))).toBe('ok')
    expect(reason(approving(107000000n))).toBe('ok')
    expect(reason(approving(107000001n))).toBe('The approval is for 107.000001 USDC; expected 105 to 107 for a first buy of 105.')
    expect(reason(approving(104999999n))).toBe('The approval is for 104.999999 USDC; expected 105 to 107 for a first buy of 105.')
  })

  test('an unlimited approval is refused', () => {
    expect(reason(approving(maxUint256))).toBe('The approval is for an unlimited amount of USDC; expected 105 to 107 for a first buy of 105.')
  })

  test('WETH: 2% of the first buy, never more than 0.01 WETH', () => {
    expect(maxApprovalExtra('weth', 70000000000000000n)).toBe(1400000000000000n)
    expect(maxApprovalExtra('weth', 10n ** 19n)).toBe(10n ** 16n)
    expect(reason(approving(71400000000000000n, weth()), WETH)).toBe('ok')
    expect(reason(approving(71400000000000001n, weth()), WETH)).toBe('The approval is for 0.071400000000000001 WETH; expected 0.07 to 0.0714 for a first buy of 0.07.')
    expect(reason(approving(69999999999999999n, weth()), WETH)).toContain('expected 0.07 to 0.0714')
  })

  test('the bound follows the first buy that was asked for', () => {
    expect(reason(stable(), { token: 'stable', amountRaw: '100000000' })).toBe('The approval is for 106.200151 USDC; expected 100 to 102 for a first buy of 100.')
    expect(reason(stable(), { token: 'stable', amountRaw: '0' })).toBe('The first buy amount is not a positive whole number of base units.')
    expect(reason(stable(), { token: 'stable', amountRaw: '105.5' })).toBe('The first buy amount is not a positive whole number of base units.')
  })
})

describe('rejects anything else', () => {
  const ATTACKER = '0x00000000000000000000000000000000DeaDBeef'

  test('another spender', () => {
    expect(reason(withTx(0, { data: approveData(ATTACKER, 106200151n) }))).toBe("The approval is for 0x00000000000000000000000000000000deadbeef, not Bankr's index factory.")
    // Non-zero bytes above the address: not a clean ABI-encoded address.
    const dirty = approveData(BANKR.factory, 106200151n).replace('0x095ea7b3000000', '0x095ea7b3ff0000')
    expect(reason(withTx(0, { data: dirty }))).toBe("The approval is for an unreadable spender, not Bankr's index factory.")
  })

  test('another token, or a call on USDC that is not approve', () => {
    expect(reason(withTx(0, { to: ATTACKER }))).toBe(`The approval is on ${ATTACKER}, not USDC.`)
    const transfer = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [BANKR.factory, 106200151n] })
    expect(reason(withTx(0, { data: transfer }))).toBe('The first transaction is not a plain USDC approval.')
    expect(reason(withTx(0, { data: `${approveData(BANKR.factory, 106200151n)}00` }))).toBe('The first transaction is not a plain USDC approval.')
  })

  test('a create call to another contract or another function', () => {
    expect(reason(withTx(1, { to: ATTACKER }))).toBe(`The create call goes to ${ATTACKER}, not Bankr's index factory.`)
    expect(reason(withTx(1, { data: '0x9b57b7c30000000000000000000000000000000000000000000000000000000000000001' }))).toBe("The second transaction calls 0x9b57b7c3, not the factory's createIndex.")
  })

  test('ETH attached to either transaction', () => {
    expect(reason(withTx(0, { value: '0x1' }))).toBe('The approval would send ETH (value 0x1); it must send none.')
    expect(reason(withTx(1, { value: '1000000000000000000' }))).toBe('The create call would send ETH (value 1000000000000000000); it must send none.')
    for (const value of [undefined, null, '', '0x', 0, 'zero']) expect(reason(withTx(1, { value }))).toContain('The create call would send ETH')
  })

  test('another chain', () => {
    expect(reason(withTx(0, { chainId: 1 }))).toBe('The approval is for chain 1, not Base (8453).')
    expect(reason(withTx(1, { chainId: 84532 }))).toBe('The create call is for chain 84532, not Base (8453).')
    expect(reason(withTx(1, { chainId: '8453' }))).toBe('The create call is for chain 8453, not Base (8453).') // must be the number
    expect(reason(withTx(1, { chainId: undefined }))).toBe('The create call is for chain undefined, not Base (8453).')
  })

  test('extra, missing or reordered transactions', () => {
    const extra = stable(); extra.transactions.push({ to: BANKR.usdc, data: approveData(ATTACKER, maxUint256), value: '0x0', chainId: 8453 })
    expect(reason(extra)).toBe('Expected 2 transactions (an approval, then the create call) but got 3.')
    const one = stable(); one.transactions.pop()
    expect(reason(one)).toBe('Expected 2 transactions (an approval, then the create call) but got 1.')
    expect(reason({ ...stable(), transactions: [] })).toBe('Expected 2 transactions (an approval, then the create call) but got 0.')
    const swapped = stable(); swapped.transactions.reverse()
    expect(reason(swapped)).toBe(`The approval is on ${FACTORY_LOWER}, not USDC.`)
  })

  test('malformed answers', () => {
    for (const res of [null, undefined, 'ok', 42, {}, { transactions: 'none' }, { transactions: { length: 2 } }]) {
      expect(reason(res)).toBe('The response has no list of transactions.')
    }
    expect(reason({ ...stable(), transactions: [null, null] })).toBe('The approval has no valid target address.')
    expect(reason(withTx(0, { to: '0x8335' }))).toBe('The approval has no valid target address.')
    expect(reason(withTx(1, { data: '0x' }))).toBe('The create call has no valid calldata.')
    expect(reason(withTx(1, { data: '0x0051b3e7zz' }))).toBe('The create call has no valid calldata.')
    expect(reason({ ...stable(), indexAddress: '/../feed' })).toBe('The response has no valid address for the new index.')
    expect(reason({ ...stable(), indexAddress: undefined })).toBe('The response has no valid address for the new index.')
  })
})
