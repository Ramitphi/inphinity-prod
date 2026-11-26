/// <reference types="bun" />
/** The public P&L routes refuse bursts from one IP before touching Postgres (security review, 26 Nov 2026). */
import { describe, expect, test } from 'bun:test'
import { GET as pnl, PNL_PER_IP_PER_MIN, resetPnlForTests } from '../api/pnl'

describe('/api/pnl', () => {
  test('bad wallets get 400 without a database; a burst from one IP gets 429', async () => {
    resetPnlForTests()
    const r = (ip: string) => new Request('https://base.inphinity.trade/api/pnl?wallet=nope', { headers: { 'x-real-ip': ip } })
    for (let i = 0; i < PNL_PER_IP_PER_MIN; i++) expect((await pnl(r('9.9.9.9'))).status).toBe(400)
    const over = await pnl(r('9.9.9.9'))
    expect(over.status).toBe(429)
    expect(over.headers.get('retry-after')).toBe('60')
    expect((await pnl(r('8.8.8.8'))).status).toBe(400)
  })
})
