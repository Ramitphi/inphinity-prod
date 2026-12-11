import { describe, expect, test } from 'bun:test'
import { encodeAbiParameters, pad, toEventSelector, type Address, type Log } from 'viem'
import {
  approvalsNeeded, batchRefused, canBatch, carriesSuffix, COINBASE_BUY_USDC_URL, ethNeeded, GAS_BUFFER_PCT, withGasBuffer, ethText, fundingNeeds, gasUnits, onrampUrl, received,
  SHARE_ORIGIN, shareIntent, shareLink, shareText,
} from './funding'

const ME = '0x00000000000000000000000000000000000000aa' as Address
const OTHER = '0x00000000000000000000000000000000000000bb' as Address
const TOKEN = '0x00000000000000000000000000000000000000cc' as Address
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address
const TRANSFER = toEventSelector('Transfer(address,address,uint256)')

const transfer = (token: Address, from: Address, to: Address, value: bigint) => ({
  address: token, topics: [TRANSFER, pad(from), pad(to)], data: encodeAbiParameters([{ type: 'uint256' }], [value]),
  blockHash: null, blockNumber: null, logIndex: null, transactionHash: null, transactionIndex: null, removed: false,
}) as unknown as Log

describe('fundingNeeds', () => {
  test('zero USDC needs USDC before an amount is typed', () => {
    expect(fundingNeeds({ usdc: 0n, eth: 10n ** 16n, ethNeededWei: 10n ** 12n, needsUsdc: true })).toEqual({ usdc: true, eth: false })
  })
  test('USDC below the amount needs USDC; enough does not', () => {
    expect(fundingNeeds({ usdc: 12_400_000n, usdcNeeded: 50_000_000n, needsUsdc: true }).usdc).toBe(true)
    expect(fundingNeeds({ usdc: 60_000_000n, usdcNeeded: 50_000_000n, needsUsdc: true }).usdc).toBe(false)
  })
  test('sells and redeems never ask for USDC', () => {
    expect(fundingNeeds({ usdc: 0n, needsUsdc: false }).usdc).toBe(false)
  })
  test('zero ETH needs ETH; unknown balances never flag', () => {
    expect(fundingNeeds({ eth: 0n, ethNeededWei: 1n, needsUsdc: false }).eth).toBe(true)
    expect(fundingNeeds({ needsUsdc: true })).toEqual({ usdc: false, eth: false })
  })
})

describe('gas', () => {
  test('grows with the basket and approvals; floor of 0.000001 ETH', () => {
    expect(gasUnits('buy', 7, 2)).toBeGreaterThan(gasUnits('buy', 7, 0))
    expect(gasUnits('buy', 10)).toBeGreaterThan(gasUnits('buy', 2))
    expect(ethNeeded(1n, 1n)).toBe(1_000_000_000_000n)
    expect(ethNeeded(1_000_000n, 10_000_000n)).toBe(27_000_000_000_000n) // 1.35M limit × 2 × 0.01 gwei
  })
  test('gas limit is the estimate plus 35%, rounded up', () => {
    expect(GAS_BUFFER_PCT).toBe(35n)
    expect(withGasBuffer(100n)).toBe(135n)
    expect(withGasBuffer(2_630_685n)).toBe(3_551_425n) // the failed COMPUTE sell needed 2.63M; its limit was 2.58M
    expect(withGasBuffer(1n)).toBe(2n)
  })
  test('trade gas estimate covers what Base measured (~550k per stock)', () => {
    expect(gasUnits('buy', 7)).toBeGreaterThanOrEqual(3_900_000n)
    expect(gasUnits('sell', 5)).toBeGreaterThanOrEqual(2_600_000n)
    expect(gasUnits('redeem', 3)).toBeGreaterThanOrEqual(233_000n)
  })
  test('ethText trims', () => {
    expect(ethText(1_234_567_890_000n)).toBe('0.0000012')
    expect(ethText(10n ** 18n)).toBe('1')
  })
})

describe('approvalsNeeded', () => {
  const now = 1_000_000
  test('fresh wallet needs both', () => {
    expect(approvalsNeeded({ erc20Allowance: 0n, permit2Amount: 0n, permit2Expiration: 0, amount: 5n, now })).toEqual({ approve: true, permit2: true })
  })
  test('both in place: none', () => {
    expect(approvalsNeeded({ erc20Allowance: 5n, permit2Amount: 5n, permit2Expiration: now + 600, amount: 5n, now })).toEqual({ approve: false, permit2: false })
  })
  test('Permit2 expiring within two minutes is renewed', () => {
    expect(approvalsNeeded({ erc20Allowance: 5n, permit2Amount: 5n, permit2Expiration: now + 60, amount: 5n, now })).toEqual({ approve: false, permit2: true })
  })
})

describe('canBatch', () => {
  test('atomic supported (EIP-5792 v2) or atomicBatch (older)', () => {
    expect(canBatch({ 8453: { atomic: { status: 'supported' } } }, 8453)).toBe(true)
    expect(canBatch({ 8453: { atomicBatch: { supported: true } } }, 8453)).toBe(true)
  })
  test('"ready", other chains, or nothing: no batching', () => {
    expect(canBatch({ 8453: { atomic: { status: 'ready' } } }, 8453)).toBe(false)
    expect(canBatch({ 1: { atomic: { status: 'supported' } } }, 8453)).toBe(false)
    expect(canBatch(undefined, 8453)).toBe(false)
  })
})

describe('received', () => {
  test('sums transfers of the token to the wallet only', () => {
    const logs = [
      transfer(TOKEN, OTHER, ME, 3n), transfer(TOKEN, OTHER, ME, 4n),
      transfer(TOKEN, ME, OTHER, 100n), transfer(USDC, OTHER, ME, 9n),
    ]
    expect(received(logs, TOKEN, ME)).toBe(7n)
    expect(received(logs, USDC, ME)).toBe(9n)
    expect(received([], TOKEN, ME)).toBe(0n)
  })
})

describe('onrampUrl', () => {
  test('falls back to the general page without an app id', () => {
    expect(onrampUrl(ME, undefined)).toBe(COINBASE_BUY_USDC_URL)
    expect(onrampUrl(ME, '  ')).toBe(COINBASE_BUY_USDC_URL)
  })
  test('with an app id: Base, preset asset, the wallet address', () => {
    const u = new URL(onrampUrl(ME, 'app-123', 'ETH'))
    expect(u.host).toBe('pay.coinbase.com')
    expect(u.searchParams.get('appId')).toBe('app-123')
    expect(JSON.parse(u.searchParams.get('addresses')!)).toEqual({ [ME]: ['base'] })
    expect(u.searchParams.get('defaultAsset')).toBe('ETH')
  })
})

describe('share', () => {
  test('link carries ?ref= with the channel and a tag, never the address', () => {
    const l = shareLink('https://base.inphinity.trade/', TOKEN, 'x', 'abc123')
    expect(l).toBe(`https://base.inphinity.trade/index/${TOKEN}?ref=x-abc123`)
  })
  test('the app shares production links (inphinity.trade), even from staging', () => {
    expect(SHARE_ORIGIN).toBe('https://inphinity.trade')
    expect(shareLink(SHARE_ORIGIN, TOKEN, 'farcaster', 'abc123')).toBe(`https://inphinity.trade/index/${TOKEN}?ref=farcaster-abc123`)
  })
  test('text has no price or return words and no availability notice', () => {
    for (const k of ['buy', 'sell', 'redeem', 'create'] as const) {
      const t = shareText(k, 'MAG7', 7)
      expect(t).toContain('MAG7')
      expect(t).not.toMatch(/not available/i)
      expect(t).not.toMatch(/\$|%|return|profit|gain|up |moon|endorse|coinbase/i)
    }
  })
  test('intents for X and Farcaster', () => {
    const x = new URL(shareIntent('x', 'hi', 'https://a.b/c'))
    expect(x.searchParams.get('url')).toBe('https://a.b/c')
    expect(x.searchParams.get('via')).toBe('inphinitytrade')
    const f = new URL(shareIntent('farcaster', 'hi', 'https://a.b/c'))
    expect(f.searchParams.getAll('embeds[]')).toEqual(['https://a.b/c'])
  })
})

describe('batchRefused (DECISIONS §56)', () => {
  test('the wallet refusing the batch itself: falls back to plain transactions', () => {
    expect(batchRefused({ code: 5700, message: 'Unsupported non-optional capability: dataSuffix' })).toBe(true)
    expect(batchRefused({ message: 'wrapped', cause: { code: 4200 } })).toBe(true)
    expect(batchRefused({ cause: { cause: { code: -32601 } } })).toBe(true)
    expect(batchRefused({ code: -32602, message: 'Invalid capabilities: dataSuffix' })).toBe(true)
  })
  test('the user saying no, or anything else: no fallback', () => {
    expect(batchRefused({ code: 4001, cause: { code: 5700 } })).toBe(false)
    expect(batchRefused({ code: -32602, message: 'invalid address' })).toBe(false)
    expect(batchRefused(new Error('execution reverted'))).toBe(false)
    expect(batchRefused(undefined)).toBe(false)
  })
})

describe('carriesSuffix', () => {
  const suffix = '0x62635f633876627963696b0b0080218021802180218021802180218021'
  test('finds the code at the end of a transaction or inside a user operation', () => {
    expect(carriesSuffix(`0xa9059cbb${'00'.repeat(64)}${suffix.slice(2)}`, suffix)).toBe(true)
    expect(carriesSuffix(`0x765e827f${'00'.repeat(32)}${suffix.slice(2).toUpperCase()}${'00'.repeat(40)}`, suffix)).toBe(true)
    expect(carriesSuffix(`0xa9059cbb${'00'.repeat(64)}`, suffix)).toBe(false)
  })
})

