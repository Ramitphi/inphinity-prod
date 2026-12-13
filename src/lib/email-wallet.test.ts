/**
 * The email-login connector and bridge (DECISIONS §57), without Privy: the bridge is filled in by hand the way
 * `email-wallet-privy.tsx` fills it, and the connector is set up with a stub wagmi config.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import { getAddress, type Address, type Hex } from 'viem'
import { appChain } from '../config'
import { EMAIL_CONNECTOR, EMAIL_CONNECTOR_ID, emailBridge, isEmailConnector, isRateLimited, sendEmailTx, updateEmailBridge, withRateLimitRetry } from './email-wallet'

const A = getAddress('0x00000000000000000000000000000000e3a11001')
const B = getAddress('0x00000000000000000000000000000000e3a11002')

/** The rejection message of `p`, or '' if it resolved. */
const failure = (p: Promise<unknown>) => p.then(() => '', (e: unknown) => (e instanceof Error ? e.message : String(e)))

function setup() {
  const events: { name: string; data?: unknown }[] = []
  const config = { chains: [appChain], emitter: { emit: (name: string, data?: unknown) => events.push({ name, data }) } }
  const c = (EMAIL_CONNECTOR as unknown as (cfg: unknown) => Record<string, (...a: never[]) => unknown>)(config)
  return { c: c as unknown as {
    id: string; name: string
    connect: (p?: { isReconnecting?: boolean }) => Promise<{ accounts: Address[]; chainId: number }>
    disconnect: () => Promise<void>; getAccounts: () => Promise<Address[]>; getChainId: () => Promise<number>
    isAuthorized: () => Promise<boolean>; switchChain: (p: { chainId: number }) => Promise<unknown>
  }, events }
}

beforeEach(() => updateEmailBridge({ ready: true, failed: undefined, address: undefined, login: undefined, logout: undefined, send: undefined, provider: undefined }))

describe('email wallet connector', () => {
  test('is the email connector, on Base only', async () => {
    const { c } = setup()
    expect(c.id).toBe(EMAIL_CONNECTOR_ID)
    expect(isEmailConnector(c)).toBe(true)
    expect(isEmailConnector({ id: 'injected' })).toBe(false)
    expect(await c.getChainId()).toBe(appChain.id)
    expect(await c.switchChain({ chainId: appChain.id })).toBe(appChain)
    expect(await failure(c.switchChain({ chainId: 1 }))).toContain('Base only')
  })

  test('connect with a Privy session returns the wallet without opening login', async () => {
    let opened = 0
    updateEmailBridge({ address: A, login: () => { opened++; return Promise.resolve(A) } })
    const { c } = setup()
    expect(await c.connect()).toEqual({ accounts: [A], chainId: appChain.id })
    expect(opened).toBe(0)
    expect(await c.isAuthorized()).toBe(true)
    expect(await c.getAccounts()).toEqual([A])
  })

  test('connect without a session opens email login and returns the new wallet', async () => {
    updateEmailBridge({ login: () => Promise.resolve(B) })
    const { c } = setup()
    expect((await c.connect()).accounts).toEqual([B])
  })

  test('connect waits for the lazily loaded Privy half', async () => {
    const { c } = setup()
    const pending = c.connect()
    setTimeout(() => updateEmailBridge({ login: () => Promise.resolve(A) }), 20)
    expect((await pending).accounts).toEqual([A])
  })

  test('closing the login window rejects the connect', async () => {
    updateEmailBridge({ login: () => Promise.reject(new Error('Email login closed.')) })
    const { c } = setup()
    expect(await failure(c.connect())).toContain('closed')
  })

  test('a silent reconnect without a session fails instead of opening login', async () => {
    let opened = 0
    updateEmailBridge({ login: () => { opened++; return Promise.resolve(A) } })
    const { c } = setup()
    expect(await failure(c.connect({ isReconnecting: true }))).toBeTruthy()
    expect(opened).toBe(0)
    expect(await c.isAuthorized()).toBe(false)
  })

  test('Privy failing to load turns email login off at once', async () => {
    updateEmailBridge({ failed: true })
    const { c } = setup()
    expect(await failure(c.connect())).toContain('unavailable')
  })

  test('logging out elsewhere disconnects; a new wallet is a change', async () => {
    updateEmailBridge({ address: A })
    const { c, events } = setup()
    await c.connect()
    updateEmailBridge({ address: B })
    expect(events[events.length - 1]).toEqual({ name: 'change', data: { accounts: [B] } })
    updateEmailBridge({ address: undefined })
    expect(events[events.length - 1]?.name).toBe('disconnect')
  })

  test('disconnect logs out of Privy', async () => {
    let out = 0
    updateEmailBridge({ address: A, logout: () => { out++; return Promise.resolve() } })
    const { c } = setup()
    await c.connect()
    await c.disconnect()
    expect(out).toBe(1)
  })
})

describe('sendEmailTx', () => {
  const tx = { to: B, data: '0x095ea7b3' as Hex }

  test('sends through the bridge once logged in', async () => {
    const sent: unknown[] = []
    updateEmailBridge({ address: A, send: (t) => { sent.push(t); return Promise.resolve('0xabc' as Hex) } })
    expect(await sendEmailTx(tx)).toBe('0xabc')
    expect(sent).toEqual([tx])
  })

  test('waits for the wallet when the send is ready first', async () => {
    updateEmailBridge({ send: () => Promise.resolve('0xdef' as Hex) })
    const p = sendEmailTx(tx)
    setTimeout(() => updateEmailBridge({ address: A }), 20)
    expect(await p).toBe('0xdef')
    expect(emailBridge().address).toBe(A)
  })
})

describe('Privy rate limit (429)', () => {
  const limited = Object.assign(new Error('Too many requests. Please wait to try again.'), { status: 429 })
  const noWait = () => Promise.resolve()

  test('recognises Privy\'s 429 by status or message', () => {
    expect(isRateLimited(limited)).toBe(true)
    expect(isRateLimited(new Error('Too many requests. Please wait to try again.'))).toBe(true)
    expect(isRateLimited(new Error('execution reverted'))).toBe(false)
  })

  test('retries after a 429 and returns the send', async () => {
    let calls = 0
    const r = await withRateLimitRetry(() => { calls++; return calls < 3 ? Promise.reject(limited) : Promise.resolve('0xabc') }, [1, 1, 1], noWait)
    expect(r).toBe('0xabc')
    expect(calls).toBe(3)
  })

  test('gives up after the last delay, and never retries other errors', async () => {
    let calls = 0
    expect(await withRateLimitRetry(() => { calls++; return Promise.reject(limited) }, [1, 1], noWait).then(() => '', (e: Error) => e.message)).toContain('Too many')
    expect(calls).toBe(3)
    calls = 0
    expect(await withRateLimitRetry(() => { calls++; return Promise.reject(new Error('reverted')) }, [1, 1], noWait).then(() => '', (e: Error) => e.message)).toBe('reverted')
    expect(calls).toBe(1)
  })
})

