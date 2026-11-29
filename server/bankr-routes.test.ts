/// <reference types="bun" />
/**
 * /api/indexes and /api/index-detail (DECISIONS §42): Bankr's answers behind the CDN. A good answer is CDN-cacheable,
 * Bankr's 404 stays a 404, any other failure is an uncached 502 (the browser then asks Bankr itself), and repeat
 * requests within a few seconds reach Bankr once.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import { BANKR_EDGE_CACHE, BankrApiError, type IndexDetail, type IndexSummary } from '../src/lib/bankr'
import { handle as indexes, resetIndexesForTests } from '../api/indexes'
import { handle as detail, resetIndexDetailForTests } from '../api/index-detail'

const A = '0x290eea2815a04e991a6e4b6da0f46ef847701fa9'
const req = (path: string) => new Request(`https://www.inphinity.trade${path}`, { headers: { 'x-real-ip': '9.9.9.9' } })

beforeEach(() => { resetIndexesForTests(); resetIndexDetailForTests() })

describe('/api/indexes', () => {
  test('lists indexes with the edge cache header, asking Bankr once for repeat requests', async () => {
    let calls = 0
    const list = () => { calls++; return Promise.resolve([{ symbol: '3M' } as IndexSummary]) }
    const r = await indexes(req('/api/indexes'), { list })
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe(BANKR_EDGE_CACHE)
    expect(((await r.json()) as { items: IndexSummary[] }).items.map((i) => i.symbol)).toEqual(['3M'])
    await indexes(req('/api/indexes'), { list })
    expect(calls).toBe(1)
  })
  test('Bankr down: an uncached 502', async () => {
    const r = await indexes(req('/api/indexes'), { list: () => Promise.reject(new Error('down')) })
    expect(r.status).toBe(502)
    expect(r.headers.get('cache-control')).toBe('no-store')
  })
})

describe('/api/index-detail', () => {
  const one = { address: A, symbol: '3M', components: [] } as unknown as IndexDetail
  test('a bad address is a 400 without asking Bankr', async () => {
    let calls = 0
    const r = await detail(req('/api/index-detail?address=nope'), { get: () => { calls++; return Promise.resolve(one) } })
    expect(r.status).toBe(400)
    expect(calls).toBe(0)
  })
  test('an index comes back with the edge cache header; any letter case shares one Bankr call', async () => {
    const asked: string[] = []
    const get = (a: string) => { asked.push(a); return Promise.resolve(one) }
    const r = await detail(req(`/api/index-detail?address=${A}`), { get })
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe(BANKR_EDGE_CACHE)
    expect(((await r.json()) as IndexDetail).symbol).toBe('3M')
    await detail(req(`/api/index-detail?address=${A.toUpperCase().replace('0X', '0x')}`), { get })
    expect(asked).toEqual([A])
  })
  test("Bankr's 404 stays a 404 (cached a minute); other failures are an uncached 502", async () => {
    const missing = await detail(req(`/api/index-detail?address=${A}`), { get: () => Promise.reject(new BankrApiError('Bankr API 404: Not found', 404, null)) })
    expect(missing.status).toBe(404)
    expect(missing.headers.get('cache-control')).toBe('public, s-maxage=60')
    resetIndexDetailForTests()
    const down = await detail(req(`/api/index-detail?address=${A}`), { get: () => Promise.reject(new Error('timeout')) })
    expect(down.status).toBe(502)
    expect(down.headers.get('cache-control')).toBe('no-store')
  })
})
