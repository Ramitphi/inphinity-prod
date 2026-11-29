import { describe, expect, test } from 'bun:test'
import { createRelayWake, MIN_HIDDEN_MS, peerName, relayerOf, type Relayer } from './relay-wake'

function setup(opts: { relayer?: Relayer | null; fail?: boolean } = {}) {
  let t = 1_000_000
  let restarts = 0
  let release: (() => void) | undefined
  const errors: unknown[] = []
  const relayer: Relayer = {
    restartTransport: () => new Promise<void>((resolve, reject) => {
      restarts++
      release = () => (opts.fail ? reject(new Error('No internet connection detected')) : resolve())
    }),
  }
  const wake = createRelayWake({
    relayer: () => Promise.resolve(opts.relayer === null ? undefined : opts.relayer ?? relayer),
    now: () => t,
    log: (e) => errors.push(e),
  })
  return { wake, advance: (ms: number) => { t += ms }, restarts: () => restarts, release: () => release?.(), errors }
}

const settled = async (p: Promise<unknown>) => {
  let done = false
  void p.then(() => { done = true })
  for (let i = 0; i < 5; i++) await Promise.resolve()
  return done
}

describe('createRelayWake', () => {
  test('a page that never hid sends at once', async () => {
    const s = setup()
    expect(await settled(s.wake.ready())).toBe(true)
    expect(s.restarts()).toBe(0)
  })

  test('back from the wallet app: restarts once, and a wallet request waits for the new socket', async () => {
    const s = setup()
    s.wake.hidden()
    s.advance(20_000)
    s.wake.visible()
    await Promise.resolve()
    const sending = s.wake.ready() // the next step, while the restart runs
    expect(await settled(sending)).toBe(false)
    s.release()
    expect(await settled(sending)).toBe(true)
    expect(s.restarts()).toBe(1)
    // Later requests don't restart again until the page hides again.
    expect(await settled(s.wake.ready())).toBe(true)
    expect(s.restarts()).toBe(1)
  })

  test('a short hide (under the threshold) changes nothing', async () => {
    const s = setup()
    s.wake.hidden()
    s.advance(MIN_HIDDEN_MS - 1)
    s.wake.visible()
    expect(await settled(s.wake.ready())).toBe(true)
    expect(s.restarts()).toBe(0)
  })

  test('the hide is timed from the first hidden event', async () => {
    const s = setup()
    s.wake.hidden()
    s.advance(MIN_HIDDEN_MS)
    s.wake.hidden() // a repeated event doesn't reset the clock
    s.wake.visible()
    await settled(Promise.resolve())
    expect(s.restarts()).toBe(1)
  })

  test('not WalletConnect: nothing to restart', async () => {
    const s = setup({ relayer: null })
    s.wake.hidden(); s.advance(60_000); s.wake.visible()
    expect(await settled(s.wake.ready())).toBe(true)
  })

  test('a failed restart is logged, and the request goes ahead', async () => {
    const s = setup({ fail: true })
    s.wake.hidden(); s.advance(60_000); s.wake.visible()
    const sending = s.wake.ready()
    await Promise.resolve(); await Promise.resolve()
    s.release()
    expect(await settled(sending)).toBe(true)
    expect(s.errors.length).toBe(1)
  })
})

describe('relayerOf', () => {
  test('finds the relayer on a WalletConnect EthereumProvider', () => {
    const relayer = { restartTransport: () => Promise.resolve() }
    expect(relayerOf({ signer: { client: { core: { relayer } } } })).toBe(relayer)
  })
  test('anything else has none', () => {
    expect(relayerOf(undefined)).toBeUndefined()
    expect(relayerOf({ request: () => {} })).toBeUndefined()
    expect(relayerOf({ signer: { client: { core: { relayer: {} } } } })).toBeUndefined()
  })
})

describe('peerName', () => {
  test("reads the wallet app's name from the WalletConnect session", () => {
    expect(peerName({ session: { peer: { metadata: { name: ' 🌈 Rainbow ' } } } })).toBe('Rainbow')
  })
  test('none without a session or a name', () => {
    expect(peerName(undefined)).toBeUndefined()
    expect(peerName({ session: { peer: { metadata: { name: '  ' } } } })).toBeUndefined()
    expect(peerName({ session: { peer: { metadata: { name: 42 } } } })).toBeUndefined()
    expect(peerName({ session: { peer: { metadata: { name: '🌈' } } } })).toBeUndefined()
  })
})
