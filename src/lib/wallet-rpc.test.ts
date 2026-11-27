/**
 * WalletConnect gets its RPC URL from our wagmi transports (wagmi's walletConnect connector → extractRpcUrls →
 * rpcMap), and its HttpConnection throws on anything but an absolute http(s) URL. A relative `/api/rpc` made every
 * WalletConnect connection fail right after the wallet approved (DECISIONS §28).
 */
import { describe, expect, test } from 'bun:test'
import { extractRpcUrls } from '@wagmi/core'
import { config, appChain } from '../config'

describe('wallet RPC URLs', () => {
  test('every transport URL WalletConnect can pick is absolute http(s)', () => {
    const urls = extractRpcUrls({ chain: appChain, transports: config._internal.transports })
    expect(urls.length).toBeGreaterThan(0)
    for (const url of urls) expect(url).toMatch(/^https?:\/\//)
    expect(urls[0]).toEndWith('/api/rpc') // the first one is the one WalletConnect uses
  })
})
