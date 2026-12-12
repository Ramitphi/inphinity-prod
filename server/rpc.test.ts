import { describe, expect, test } from 'bun:test'
import { base } from 'viem/chains'
import { serverTransport } from './rpc'

const configOf = (env: Record<string, string | undefined>) => {
  const t = serverTransport(env)({ chain: base })
  return t.value as { url?: string; fetchOptions?: { headers?: Record<string, string> } }
}

describe('serverTransport', () => {
  test('sends RPC_SECRET as Basic auth to RPC_URL, like /api/rpc', () => {
    const v = configOf({ RPC_URL: 'https://base-mainnet.example.io/v3/abc123', RPC_SECRET: 's3cret' })
    expect(v.url).toBe('https://base-mainnet.example.io/v3/abc123')
    expect(v.fetchOptions?.headers?.authorization).toBe(`Basic ${btoa(':s3cret')}`)
    expect(v.fetchOptions?.headers?.origin).toBeTruthy()
  })
  test('falls back to the public Base RPC without RPC_URL', () => {
    const v = configOf({})
    expect(v.url).toMatch(/^https:\/\//)
    expect(v.fetchOptions?.headers?.authorization).toBeUndefined()
  })
})
