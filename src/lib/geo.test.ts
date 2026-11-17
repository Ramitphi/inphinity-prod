/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import middleware, { config } from '../../middleware'
import { GEO_COOKIE, parseGeo, restriction } from './geo'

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
  test('sets the location cookie from Vercel geolocation headers', () => {
    const res = middleware(req({ 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'NY' }))
    const cookie = res.headers.get('set-cookie') ?? ''
    expect(cookie).toContain(`${GEO_COOKIE}=US-NY`)
    expect(cookie).toContain('Path=/')
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
  test('passes through without a cookie when the location is unknown', () => {
    const res = middleware(req({}))
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
  test('runs on pages, not on API routes or static files', () => {
    const m = new RegExp(`^${config.matcher[0]}$`)
    for (const p of ['/', '/feed', '/create', '/index/0x0bf9b1d2de9215d8777aa87fc4071079f0f87129']) expect(m.test(p)).toBe(true)
    for (const p of ['/api/feed', '/assets/index-abc.js', '/favicon.svg']) expect(m.test(p)).toBe(false)
  })
})
