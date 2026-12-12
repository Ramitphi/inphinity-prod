/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { EVENTS, clean, cleanUrl, failureReason, setSender, toStringProps, track, usdBucket } from './analytics'

describe('clean', () => {
  test('keeps only declared keys, in order, at most two on Pro', () => {
    expect(clean('trade_started', { index: 'MAG7', side: 'buy', extra: 'x' })).toEqual({ side: 'buy', index: 'MAG7' })
    expect(Object.keys(clean('trade_started', { side: 'buy', index: 'MAG7' }, 1))).toEqual(['side'])
  })
  test('drops addresses, hashes, emails, empty and over-long values', () => {
    expect(clean('trade_started', { side: '0x02f9be9D8844aFe421fE622025956340963E7a22', index: 'MAG7' })).toEqual({ index: 'MAG7' })
    expect(clean('trade_failed', { side: 'buy', reason: '0x9ccedfe7119a75efbdaf24ad898a4bf9f946fae05d383e63ff9f284d6a0c4174' })).toEqual({ side: 'buy' })
    expect(clean('share_clicked', { channel: 'me@example.com', kind: 'buy' })).toEqual({ kind: 'buy' })
    expect(clean('share_clicked', { channel: '', kind: 'x'.repeat(256) })).toEqual({})
  })
  test('numbers and booleans pass; NaN does not', () => {
    expect(clean('create_started', { stocks: 7, fee: 50 })).toEqual({ stocks: 7, fee: 50 })
    expect(clean('create_started', { stocks: Number.NaN, fee: 50 })).toEqual({ fee: 50 })
  })
  test('recurring and login events keep their most important properties first', () => {
    expect(clean('recurring_started', { index: 'MAG7', usd: usdBucket(25), freq: 'weekly' })).toEqual({ freq: 'weekly', usd: '10-50' })
    expect(clean('recurring_started', { index: 'MAG7', usd: usdBucket(25), freq: 'weekly' }, 8)).toEqual({ freq: 'weekly', usd: '10-50', index: 'MAG7' })
    expect(clean('recurring_cancel_failed', { action: 'cancel', reason: 'rejected', step: 'cancel' })).toEqual({ reason: 'rejected', step: 'cancel' })
    expect(clean('login_chooser_dismissed', { how: 'escape' })).toEqual({ how: 'escape' })
    expect(clean('profile_address_copied', { where: 'receive' })).toEqual({ where: 'receive' })
  })
  test('every event has at most eight properties and snake_case names', () => {
    for (const [name, keys] of Object.entries(EVENTS)) {
      expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/)
      expect(keys.length).toBeLessThanOrEqual(8)
    }
  })
})

describe('helpers', () => {
  test('usdBucket', () => {
    expect(usdBucket(2)).toBe('<10')
    expect(usdBucket(105)).toBe('100-250')
    expect(usdBucket(50_000)).toBe('10k+')
    expect(usdBucket(undefined)).toBeUndefined()
  })
  test('failureReason', () => {
    expect(failureReason({ code: 4001, message: 'User rejected the request.' })).toBe('rejected')
    expect(failureReason({ name: 'ContractFunctionExecutionError', shortMessage: 'execution reverted' })).toBe('reverted')
    expect(failureReason(new Error('transfer amount exceeds balance'))).toBe('funds')
    expect(failureReason(new Error('HTTP request failed'))).toBe('network')
    expect(failureReason(new Error('?'))).toBe('other')
  })
  test('cleanUrl drops query strings but keeps the share channel', () => {
    expect(cleanUrl('https://inphinity.trade/index/0xabc?buy=50')).toBe('https://inphinity.trade/index/0xabc')
    expect(cleanUrl('https://inphinity.trade/index/0xabc?ref=x-k3j2a9')).toBe('https://inphinity.trade/index/0xabc?ref=x')
  })
  test('track sends cleaned props and never throws', () => {
    const got: unknown[] = []
    setSender((n, p) => got.push([n, p]))
    track('trade_completed', { side: 'buy', usd: usdBucket(25) })
    setSender(() => { throw new Error('boom') })
    expect(() => track('wallet_disconnected')).not.toThrow()
    setSender(null)
    expect(got).toEqual([['trade_completed', { side: 'buy', usd: '10-50' }]])
  })
})

describe('toStringProps (OneDollarStats takes string values only)', () => {
  test('stringifies numbers and booleans, drops null and undefined', () => {
    expect(toStringProps({ side: 'buy', usd: '100-500', stocks: 7, smart: true, none: null, gone: undefined }))
      .toEqual({ side: 'buy', usd: '100-500', stocks: '7', smart: 'true' })
  })
})
