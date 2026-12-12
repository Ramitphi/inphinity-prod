/**
 * Guards the security headers in vercel.json (DECISIONS §12). The Content-Security-Policy's connect-src has to list
 * every host the browser bundle calls; these tests fail when a dependency upgrade moves one of them, instead of the
 * app silently losing its RPC in production.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { base, mainnet } from 'viem/chains'
import { API } from './bankr'

const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}
const all = vercel.headers.find((h) => h.source === '/(.*)')
const header = (key: string) => all?.headers.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value
const csp = Object.fromEntries(
  (header('Content-Security-Policy') ?? '').split(';').map((d) => d.trim()).filter(Boolean)
    .map((d) => { const [name, ...values] = d.split(/\s+/); return [name, values] }),
) as Record<string, string[]>
const origin = (url: string) => new URL(url).origin

describe('vercel.json security headers', () => {
  test('apply to every route, pages and /api alike', () => {
    expect(all).toBeDefined()
    expect(header('X-Frame-Options')).toBe('DENY')
    expect(header('X-Content-Type-Options')).toBe('nosniff')
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(header('Permissions-Policy')).toContain('camera=()')
  })

  test('no Cross-Origin-Opener-Policy that would cut off the Coinbase Smart Wallet popup', () => {
    // Smart Wallet signs in a keys.coinbase.com popup that talks back through window.opener; `same-origin` severs it
    const coop = header('Cross-Origin-Opener-Policy')
    if (coop) expect(coop).toBe('same-origin-allow-popups')
  })

  test('the CSP is enforced and locks down framing, base, forms, plugins and scripts', () => {
    expect(header('Content-Security-Policy-Report-Only')).toBeUndefined()
    expect(csp['frame-ancestors']).toEqual(["'none'"])
    expect(csp['base-uri']).toEqual(["'none'"])
    expect(csp['form-action']).toEqual(["'none'"])
    expect(csp['object-src']).toEqual(["'none'"])
    expect(csp['script-src']).toEqual(["'self'"])
  })

  test('connect-src lists the hosts the bundle calls', () => {
    const connect = csp['connect-src'] ?? []
    expect(connect).toContain("'self'")
    expect(connect).toContain(origin(API)) // Bankr API (src/lib/bankr.ts)
    // Reads go to /api/rpc ('self', DECISIONS §18) and fall back to viem's default Base RPC (src/config.ts)
    expect(connect).toContain(origin(base.rpcUrls.default.http[0]))
    // ConnectKit looks up ENS names on Ethereum mainnet through viem's default mainnet RPC (its ensFallbackConfig)
    expect(connect).toContain(origin(mainnet.rpcUrls.default.http[0]))
  })

  test('email login (Privy, DECISIONS §57) can reach its API, its Base RPC and its wallet iframe', () => {
    expect(csp['connect-src'] ?? []).toContain('https://auth.privy.io')
    expect(csp['connect-src'] ?? []).toContain('https://base-mainnet.rpc.privy.systems')
    expect(csp['frame-src'] ?? []).toContain('https://auth.privy.io')
  })

  test('OneDollarStats can send (image beacon first, then sendBeacon or fetch; DECISIONS §48)', () => {
    expect(csp['connect-src'] ?? []).toContain('https://collector.onedollarstats.com')
    expect(csp['img-src'] ?? []).toContain('https://collector.onedollarstats.com')
  })

  test('connect-src lets WalletConnect pair from a phone browser (DECISIONS §12)', () => {
    const connect = csp['connect-src'] ?? []
    // Relay the pairing URI travels over; without it ConnectKit's "Other wallets" list stays greyed out
    expect(connect).toContain('wss://relay.walletconnect.org')
    // ConnectKit's mobile "More" button opens Reown's modal, which loads its wallet list and logos (as blobs) here
    expect(connect).toContain('https://api.web3modal.org')
    expect(csp['img-src']).toContain('blob:')
  })
})
