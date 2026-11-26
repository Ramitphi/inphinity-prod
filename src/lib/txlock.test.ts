import { describe, expect, test } from 'bun:test'
import { createTxLock, type TxPhase } from './txlock'

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

function setup(doneMs = 20) {
  const phases: TxPhase[] = []
  const errors: unknown[] = []
  const lock = createTxLock({ onPhase: (p) => phases.push(p), onError: (e) => errors.push(e), doneMs })
  const texts = () => phases.map((p) => (p.state === 'idle' ? 'idle' : p.text))
  return { lock, phases, errors, texts }
}

describe('createTxLock', () => {
  test('locks synchronously: three clicks in one tick start one flow', async () => {
    const { lock } = setup()
    let runs = 0
    const go = async () => { runs++; await tick(5); return false }
    const results = [lock.flow(go), lock.flow(go), lock.flow(go)]
    expect(lock.locked).toBe(true)
    expect(await Promise.all(results)).toEqual([false, false, false])
    expect(runs).toBe(1)
    expect(lock.locked).toBe(false)
  })

  test('stays locked through every await and step, then unlocks after a rejection', async () => {
    const { lock, texts } = setup()
    let release!: () => void
    const p = lock.flow(async ({ steps }) => {
      await tick(1) // a read before the first prompt
      steps(3)
      lock.next(); lock.pending('Approving USDC')
      await tick(1)
      lock.next(); lock.pending('Allowing USDC')
      await new Promise<void>((r) => { release = r }) // the wallet prompt for step 3
      lock.next()
      return false // rejected
    })
    await tick(5)
    expect(lock.locked).toBe(true)
    expect(await lock.flow(() => Promise.resolve(true))).toBe(false) // a click mid-flow does nothing
    release()
    expect(await p).toBe(false)
    expect(lock.locked).toBe(false)
    expect(texts()).toEqual([
      'Preparing…',
      'Confirm in your wallet… (1 of 3)', 'Approving USDC… (1 of 3)',
      'Confirm in your wallet… (2 of 3)', 'Allowing USDC… (2 of 3)',
      'Confirm in your wallet… (3 of 3)',
      'idle',
    ])
  })

  test('last step says "waiting for Base"; success flashes, then unlocks', async () => {
    const { lock, phases, texts } = setup(20)
    const ok = await lock.flow(() => { lock.next(); lock.pending('Buying'); return Promise.resolve(true) })
    expect(ok).toBe(true)
    expect(lock.locked).toBe(true) // still locked during the success flash
    expect(phases[phases.length - 1].state).toBe('done')
    await tick(40)
    expect(lock.locked).toBe(false)
    expect(texts()).toEqual(['Preparing…', 'Confirm in your wallet…', 'Buying… waiting for Base', 'Done ✓', 'idle'])
  })

  test('a throw before the wallet is reported and unlocks', async () => {
    const { lock, errors } = setup()
    expect(await lock.flow(() => Promise.reject(new Error('rpc down')))).toBe(false)
    expect(errors).toHaveLength(1)
    expect(lock.locked).toBe(false)
  })

  test('more transactions than announced extend the count', async () => {
    const { lock, texts } = setup()
    await lock.flow(() => { lock.next(); lock.next(); return Promise.resolve(false) })
    expect(texts()).toContain('Confirm in your wallet… (2 of 2)')
  })
})
