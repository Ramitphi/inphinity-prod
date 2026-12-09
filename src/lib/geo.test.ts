/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import middleware, { config } from '../../middleware'
import { GEO_COOKIE, gates, geoAnalyticsProps, parseGeo, restriction } from './geo'

describe('gates (M-5): exits from everywhere, entries only where allowed', () => {
  test('a restricted place: Buy and Create blocked, Sell and Redeem allowed, no attestation asked', () => {
    for (const attested of [false, true]) {
      const g = gates({ country: 'US', region: 'CA' }, attested)
      expect(g.entry).toEqual({ ok: false, blocked: 'the US', unknown: false, needsAttestation: false })
      expect(g.exit.ok).toBe(true)
      expect(g.exit.needsAttestation).toBe(false)
    }
    expect(gates({ country: 'UA', region: '43' }, true).entry.ok).toBe(false)
    expect(gates({ country: 'UA', region: '43' }, false).exit.ok).toBe(true)
  })
  test('an allowed place: entry after the attestation; exit always', () => {
    expect(gates({ country: 'IN', region: 'MH' }, false).entry).toEqual({ ok: false, blocked: null, unknown: false, needsAttestation: true })
    expect(gates({ country: 'IN', region: 'MH' }, true).entry.ok).toBe(true)
    expect(gates({ country: 'IN' }, false).exit.ok).toBe(true)
  })
  test('an unknown location still needs the attestation for entry, and says so', () => {
    expect(gates({}, false).entry).toEqual({ ok: false, blocked: null, unknown: true, needsAttestation: true })
    expect(gates({ country: ' ' }, true).entry).toEqual({ ok: true, blocked: null, unknown: true, needsAttestation: false })
    expect(gates({}, false).exit.ok).toBe(true)
  })
})

describe('restriction', () => {
  test('blocks the US, its territories, the UK and sanctioned countries', () => {
    for (const cc of ['US', 'us', 'PR', 'GU', 'GB', 'CU', 'IR', 'KP', 'SY']) expect(restriction(cc)).not.toBeNull()
    expect(restriction('US', 'CA')).toBe('the US')
  })
  test('blocks sanctioned regions only', () => {
    expect(restriction('UA', '43')).toBe('a sanctioned region')
    expect(restriction('UA', '14')).toBe('a sanctioned region')
    expect(restriction('UA', '30')).toBeNull()
  })
  test('allows other countries and unknown locations', () => {
    for (const cc of ['IN', 'AE', 'SG', 'DE', 'CA', 'BR']) expect(restriction(cc)).toBeNull()
    expect(restriction(undefined)).toBeNull()
    expect(restriction('')).toBeNull()
  })
})

describe('parseGeo', () => {
  test('reads CC and CC-REGION', () => {
    expect(parseGeo('US-CA')).toEqual({ country: 'US', region: 'CA' })
    expect(parseGeo('UA-43')).toEqual({ country: 'UA', region: '43' })
    expect(parseGeo('IN')).toEqual({ country: 'IN', region: undefined })
    expect(parseGeo(undefined)).toEqual({})
  })
})

describe('middleware', () => {
  const req = (h: Record<string, string>) => new Request('https://www.inphinity.trade/create', { headers: h })
  test('sets the location cookie from Vercel geolocation headers', async () => {
    const res = await middleware(req({ 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'NY' }))
    const cookie = res.headers.get('set-cookie') ?? ''
    expect(cookie).toContain(`${GEO_COOKIE}=US-NY`)
    expect(cookie).toContain('Path=/')
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
  test('passes through without a cookie when the location is unknown', async () => {
    const res = await middleware(req({}))
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
  test('runs on pages, not on API routes or static files', () => {
    const m = new RegExp(`^${config.matcher[0]}$`)
    for (const p of ['/', '/feed', '/create', '/index/0x0bf9b1d2de9215d8777aa87fc4071079f0f87129']) expect(m.test(p)).toBe(true)
    for (const p of ['/api/feed', '/assets/index-abc.js', '/favicon.svg', '/og.png', '/ingest/e/']) expect(m.test(p)).toBe(false)
  })
})

describe('GET /api/geo (iOS app)', () => {
  const ask = async (h: Record<string, string>) => {
    const { GET } = await import('../../api/geo')
    const res = GET(new Request('https://www.inphinity.trade/api/geo', { headers: h }))
    return { body: (await res.json()) as unknown, cache: res.headers.get('cache-control') }
  }
  test('the restriction from Vercel headers, never the country, never cached', async () => {
    expect(await ask({ 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'CA' })).toEqual({ body: { blocked: 'the US', unknown: false }, cache: 'private, no-store' })
    expect((await ask({ 'x-vercel-ip-country': 'GB' })).body).toEqual({ blocked: 'the UK', unknown: false })
    expect((await ask({ 'x-vercel-ip-country': 'UA', 'x-vercel-ip-country-region': '43' })).body).toEqual({ blocked: 'a sanctioned region', unknown: false })
    expect((await ask({ 'x-vercel-ip-country': 'IN', 'x-vercel-ip-country-region': 'MH' })).body).toEqual({ blocked: null, unknown: false })
    expect((await ask({})).body).toEqual({ blocked: null, unknown: true })
    expect(JSON.stringify((await ask({ 'x-vercel-ip-country': 'IN' })).body)).not.toContain('IN')
  })
})

describe('geoAnalyticsProps (PostHog country from Vercel, DECISIONS §35)', () => {
  test('country code and English name, upper-cased; region never included', () => {
    expect(geoAnalyticsProps(parseGeo('in-MH'))).toEqual({ $geoip_country_code: 'IN', $geoip_country_name: 'India' })
    expect(geoAnalyticsProps({ country: 'US' })).toEqual({ $geoip_country_code: 'US', $geoip_country_name: 'United States' })
  })
  test('nothing when the country is missing or not a two-letter code', () => {
    expect(geoAnalyticsProps({})).toEqual({})
    expect(geoAnalyticsProps({ country: '' })).toEqual({})
    expect(geoAnalyticsProps({ country: 'XYZ' })).toEqual({})
    expect(geoAnalyticsProps({ country: '1A' })).toEqual({})
  })
})
