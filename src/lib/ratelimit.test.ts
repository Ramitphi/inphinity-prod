/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { clientIp, createLimiter, memo } from './ratelimit'

const req = (ip: string) => new Request('https://base.inphinity.trade/api/stats', { headers: { 'x-real-ip': ip } })

describe('createLimiter', () => {
  test('allows N per window per IP, then refuses, and resets after the window', () => {
    const l = createLimiter(3)
    expect([1, 2, 3].map(() => l.limited(req('1.1.1.1'), 0))).toEqual([false, false, false])
    expect(l.limited(req('1.1.1.1'), 10)).toBe(true)
    expect(l.limited(req('2.2.2.2'), 10)).toBe(false)
    expect(l.limited(req('1.1.1.1'), 60_001)).toBe(false)
  })
  test('client IP: x-real-ip, then the first x-forwarded-for hop', () => {
    expect(clientIp(new Request('https://x/', { headers: { 'x-forwarded-for': '3.3.3.3, 10.0.0.1' } }))).toBe('3.3.3.3')
    expect(clientIp(new Request('https://x/'))).toBe('unknown')
  })
})

describe('memo', () => {
  test('one load per TTL, shared by concurrent callers; failures are not kept', async () => {
    const m = memo<number>(1000)
    let n = 0
    const load = () => Promise.resolve(++n)
    expect(await Promise.all([m.get(load, 0), m.get(load, 1)])).toEqual([1, 1])
    expect(await m.get(load, 999)).toBe(1)
    expect(await m.get(load, 1000)).toBe(2)
    const f = memo<number>(1000)
    let err = ''
    try { await f.get(() => Promise.reject(new Error('db down')), 0) } catch (e) { err = (e as Error).message }
    expect(err).toBe('db down')
    expect(await f.get(() => Promise.resolve(7), 1)).toBe(7)
  })
})
