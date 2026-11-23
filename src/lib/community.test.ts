/// <reference types="bun" />
/**
 * Community coins (src/lib/community.ts, src/lib/community-server.ts): the launch approval rules with injected fakes
 * (every refusal and the happy path), the approval route before it is set up, the metadata route, the opening-value
 * conversion and the pool key. One group runs Bankr's real `createAuthorizeHandler` on a request captured from a launch
 * on a local anvil fork. No network.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getAddress, zeroAddress, type Address } from 'viem'
import { generatePrivateKey } from 'viem/accounts'
import type { AuthorizationRequest } from '@bankr/launch-sdk'
import { BankrApiError, type IndexDetail } from './bankr.ts'
import { memoryStore, type Store } from './store.ts'
import { coinKey, roomKey } from './rooms.ts'
import {
  DEFAULT_OPENING_USD, MIN_INDEX_AGE_MS, METADATA_ORIGIN, OUR_ORIGINS, SITE, coinFormProblem, coinMetadata, coinPoolKey, defaultCoinName, defaultCoinSymbol,
  metadataUri, pairingProblems, parseLaunchpadId, parseMetadataUri, poolIdOf, splitLines, startFdvFor,
} from './community.ts'
import { NOT_SET_UP, authorizeRoute, authorizeRules, metadataHandler, type AuthorizeDeps } from './community-server.ts'

const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const CREATOR = '0xf76210db42f16d422cea31945f1e82b8ff350abb' as Address
const STRANGER = '0x1111111111111111111111111111111111111111' as Address
const PAD = 7n
const T0 = Date.parse('2026-11-23T10:00:00.000Z')

const component = (symbol: string, over: Record<string, unknown> = {}) => ({
  address: '0x0000000000000000000000000000000000000001' as Address, symbol, name: symbol, decimals: 8, imageUrl: null, isStock: true,
  lifecycle: 'active', targetBps: 1000, currentBps: 1000, balanceRaw: '0', valueUsd: 10, priceUsd: 100, priceSource: 'chainlink',
  depth2PctUsd: 100_000, state: 'ok', sessionOnly: false, ...over,
})

/** Trimmed from the live MAG7 detail (22 Nov 2026). */
function index(over: Partial<IndexDetail> = {}): IndexDetail {
  return {
    address: MAG7, name: 'MAG7', symbol: 'MAG7', imageUrl: null, kind: 'stocks', strengthUsd: 408_170, navUsd: 156, change24hPct: 0,
    vol24hUsd: 0, creator: CREATOR, createdAt: '2026-11-11T23:24:27.000Z', description: null, feeRecipient: CREATOR, rebalancer: CREATOR,
    stockBearing: true, navPerShareUsd: 1.9455, navAsOf: new Date(T0 - 60_000).toISOString(), circulatingSupplyRaw: '80185965923731820703',
    feeBps: 50, holderShareBps: 2000, fees: { totalBps: 50, bankrBps: 20, creatorBps: 24, holdersBps: 6 },
    rebalance: { mode: 'auto', rule: 'monthly', driftBps: 0, pending: null }, plan: null,
    status: { buysBlocked: null, sellsBlocked: null, marketOpen: false, navStale: false },
    components: [component('AAPLc'), component('NVDAc'), component('MSFTc'), component('OLDc', { lifecycle: 'removed', state: 'paused', priceUsd: 0 })],
    ...over,
  }
}

const form = { name: 'MAG7 Community', symbol: 'MAG7C', description: 'For MAG7 holders.' }

/** The parts of an AuthorizationRequest the rules read; the SDK's handler fills and checks the rest. */
function launch(over: Partial<Omit<AuthorizationRequest, 'params'>> & { params?: Record<string, unknown> } = {}): AuthorizationRequest {
  const launcher = over.launcher ?? getAddress(CREATOR)
  return {
    chain: 'base', chainId: 8453, registry: '0x893Bfef8dD523e9cf28f91498eE305Cbeb37ac80', factory: '0x8cdE4Edb9A51909eef93F102f5Ce1b950769792E',
    launchpadId: PAD, launcher, nativeDevBuy: 0n, paramsHash: `0x${'00'.repeat(32)}`, signer: STRANGER,
    ...over,
    params: {
      name: form.name, symbol: form.symbol, metadataUri: metadataUri(MAG7, form), metadataAdmin: zeroAddress, quote: getAddress(MAG7),
      feeRecipients: [{ recipient: launcher, shareBps: 10_000 }], vestBps: 1500, vestingRecipient: launcher,
      ...over.params,
    },
  } as unknown as AuthorizationRequest
}

type Fakes = { deps: AuthorizeDeps; store: Store & { data: Record<string, unknown> } }
function fakes(opts: { detail?: IndexDetail; loadError?: Error; pass?: boolean; noStore?: boolean } = {}): Fakes {
  const store = memoryStore()
  return {
    store,
    deps: {
      launchpadId: PAD,
      store: opts.noStore ? null : store,
      loadIndex: (a) => {
        if (opts.loadError) return Promise.reject(opts.loadError)
        if (a.toLowerCase() === MAG7) return Promise.resolve(opts.detail ?? index())
        return Promise.reject(new BankrApiError('Bankr API 404: not found', 404, null))
      },
      passRequired: () => Promise.resolve(opts.pass ?? false),
      now: () => T0,
    },
  }
}

const authReq = (headers: Record<string, string> = {}) => new Request(`${SITE}/api/community/authorize`, { method: 'POST', headers })

/** Runs the rules; returns null on approval, else the refusal's status and error. */
async function run(f: Fakes, l: AuthorizationRequest = launch(), headers?: Record<string, string>) {
  try {
    await authorizeRules(f.deps)(authReq(headers), l)
    return null
  } catch (e) {
    if (!(e instanceof Response)) throw e
    return { status: e.status, error: ((await e.json()) as { error: string }).error }
  }
}

// ── Approval rules ─────────────────────────────────────────────────────────────────────────────────────────────────
describe('launch approval rules', () => {
  test("approves the index creator's launch of a coin priced in a healthy index with an empty room", async () => {
    expect(await run(fakes())).toBeNull()
  })

  test('refuses a quote that is not a Bankr index', async () => {
    const r = await run(fakes(), launch({ params: { quote: STRANGER } }))
    expect(r?.status).toBe(403)
    expect(r?.error).toContain('is not a Bankr index')
  })

  test('refuses an index Inphinity does not list (not stock-only)', async () => {
    const r = await run(fakes({ detail: index({ kind: 'mixed' }) }))
    expect(r?.status).toBe(403)
    expect(r?.error).toContain('not an index Inphinity lists')
  })

  test("refuses anyone but the index's creator", async () => {
    const r = await run(fakes(), launch({ launcher: STRANGER }))
    expect(r?.status).toBe(403)
    expect(r?.error).toContain("Only MAG7's creator")
  })

  test('refuses when the room already has a coin, in room.json or in coin.json', async () => {
    const a = fakes()
    a.store.data[roomKey(MAG7)] = { v: 1, index: getAddress(MAG7), coin: { address: STRANGER, symbol: 'OLDC' } }
    const r = await run(a)
    expect(r?.status).toBe(409)
    expect(r?.error).toContain('already has a community coin (OLDC)')
    const b = fakes()
    b.store.data[coinKey(MAG7)] = { address: STRANGER, symbol: 'RACE' }
    expect((await run(b))?.error).toContain('(RACE)')
  })

  test('refuses an index under the $100 Strength floor', async () => {
    const r = await run(fakes({ detail: index({ strengthUsd: 99 }) }))
    expect(r?.status).toBe(409)
    expect(r?.error).toBe("MAG7 can't be paired with a coin right now: its Strength is $99, under the $100 floor.")
  })

  test('refuses a paused or unpriced component (retired ones do not count)', async () => {
    const paused = index({ components: [component('AAPLc', { state: 'paused' }), component('NVDAc', { priceUsd: 0 })] })
    const r = await run(fakes({ detail: paused }))
    expect(r?.error).toContain('AAPLc is paused')
    expect(r?.error).toContain('NVDAc has no price')
    expect(pairingProblems(index(), T0)).toEqual([])
  })

  test('refuses when buys or sells are paused, or buying needs a pass', async () => {
    expect((await run(fakes({ detail: index({ status: { buysBlocked: 'issuer pause', sellsBlocked: null, marketOpen: true, navStale: false } }) })))?.error)
      .toContain('buys are paused (issuer pause)')
    expect((await run(fakes({ detail: index({ status: { buysBlocked: null, sellsBlocked: 'paused', marketOpen: true, navStale: false } }) })))?.error)
      .toContain('sells are paused')
    expect((await run(fakes({ pass: true })))?.error).toContain('needs a Bankr pass')
  })

  test('refuses a stale NAV, flagged by Bankr or older than 15 minutes', async () => {
    expect((await run(fakes({ detail: index({ status: { buysBlocked: null, sellsBlocked: null, marketOpen: true, navStale: true } }) })))?.error)
      .toContain('NAV is not fresh')
    expect((await run(fakes({ detail: index({ navAsOf: new Date(T0 - 16 * 60_000).toISOString() }) })))?.error).toContain('NAV is not fresh')
  })

  test('refuses an index created less than about an hour ago, and says when to retry', async () => {
    const r = await run(fakes({ detail: index({ createdAt: new Date(T0 - MIN_INDEX_AGE_MS + 10 * 60_000).toISOString() }) }))
    expect(r?.error).toContain('created less than an hour ago (try again in about 10 min)')
    expect(pairingProblems(index({ createdAt: new Date(T0 - MIN_INDEX_AGE_MS).toISOString() }), T0)).toEqual([])
  })

  test('refuses an index on an older version', async () => {
    expect((await run(fakes({ detail: { ...index(), previousVersion: true } as IndexDetail })))?.error).toContain('older index version')
  })

  test('refuses requests from restricted locations (451) before anything else', async () => {
    const r = await run(fakes(), launch(), { 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'CA' })
    expect(r).toEqual({ status: 451, error: 'Launching community coins is not available in the US.' })
    expect((await run(fakes(), launch(), { 'x-vercel-ip-country': 'UA', 'x-vercel-ip-country-region': '43' }))?.status).toBe(451)
    expect(await run(fakes(), launch(), { 'x-vercel-ip-country': 'IN', 'x-vercel-ip-country-region': 'MH' })).toBeNull()
  })

  test('refuses another launchpad, a missing store and a Bankr outage with readable reasons', async () => {
    expect((await run(fakes(), launch({ launchpadId: 8n })))?.status).toBe(400)
    expect((await run(fakes({ noStore: true })))?.status).toBe(503)
    const r = await run(fakes({ loadError: new Error('Bankr API 500: boom') }))
    expect(r?.status).toBe(502)
    expect(r?.error).toContain('Bankr API 500')
  })

  test("refuses terms Inphinity's app does not send: foreign metadata, a metadata admin, other fee or vesting recipients", async () => {
    const foreign = await run(fakes(), launch({ params: { metadataUri: 'ipfs://bafy' } }))
    expect(foreign?.error).toContain("metadata link must be Inphinity's")
    const renamed = await run(fakes(), launch({ params: { name: 'Something else' } }))
    expect(renamed?.status).toBe(400)
    expect((await run(fakes(), launch({ params: { metadataAdmin: STRANGER } })))?.error).toContain('no metadata admin')
    const split = launch({ params: { feeRecipients: [{ recipient: getAddress(CREATOR), shareBps: 5000 }, { recipient: STRANGER, shareBps: 5000 }] } })
    expect((await run(fakes(), split))?.error).toContain('only fee recipient')
    expect((await run(fakes(), launch({ params: { vestingRecipient: STRANGER } })))?.error).toContain('vested supply')
    expect(await run(fakes(), launch({ params: { vestBps: 0, vestingRecipient: STRANGER } }))).toBeNull()
  })
})

describe('the approval route', () => {
  test('answers 503 "being set up" until both the launchpad id and the signer key are set', async () => {
    const deps = fakes().deps
    for (const env of [{}, { COMMUNITY_LAUNCHPAD_ID: '7' }, { COMMUNITY_SIGNER_KEY: `0x${'11'.repeat(32)}` }]) {
      const res = await authorizeRoute(env, authReq(), deps)
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ error: NOT_SET_UP })
    }
  })

  test('answers 503 for a malformed signer key, without echoing it', async () => {
    const res = await authorizeRoute({ COMMUNITY_LAUNCHPAD_ID: '7', COMMUNITY_SIGNER_KEY: 'not-a-key' }, authReq(), fakes().deps)
    expect(res.status).toBe(503)
    const body = await res.text()
    expect(body).toContain('misconfigured')
    expect(body).not.toContain('not-a-key')
  })

  test("once set up, Bankr's handler takes over (it refuses a GET with 405 and a non-JSON body with 4xx)", async () => {
    const env = { COMMUNITY_LAUNCHPAD_ID: '7', COMMUNITY_SIGNER_KEY: `0x${'11'.repeat(32)}` }
    const get = await authorizeRoute(env, new Request(`${SITE}/api/community/authorize`), fakes().deps)
    expect(get.status).toBe(405)
    const bad = await authorizeRoute(env, new Request(`${SITE}/api/community/authorize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), fakes().deps)
    expect(bad.status).toBeGreaterThanOrEqual(400)
    expect(bad.status).toBeLessThan(500)
  })
})

describe("Bankr's real handler with Inphinity's rules (a request captured from a local-fork launch)", () => {
  // The JSON `remoteAuthorizer` posted for MAG7's creator on a local anvil fork of Base (launchpad 2 there), 22 Nov 2026.
  const body = readFileSync(join(import.meta.dir, 'fixtures/mag7-launch-authorize.json'), 'utf8')
  const fixture = JSON.parse(body) as { launchpadId: string; launcher: string; paramsHash: string }
  // A key made for this test run only; nothing is committed. The handler signs with it and ignores the posted signer.
  const env = { COMMUNITY_LAUNCHPAD_ID: fixture.launchpadId, COMMUNITY_SIGNER_KEY: generatePrivateKey() }
  const post = (headers: Record<string, string> = {}) =>
    new Request(`${SITE}/api/community/authorize`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })

  test('signs the exact terms for the index creator: one-use nonce, 600 s deadline, the same terms hash the browser computed', async () => {
    const before = Math.floor(Date.now() / 1000)
    const res = await authorizeRoute(env, post(), fakes().deps)
    expect(res.status).toBe(200)
    const out = (await res.json()) as { nonce: string; deadline: string; signature: string; paramsHash: string }
    expect(out.nonce).toMatch(/^0x[0-9a-f]{64}$/)
    expect(out.signature).toMatch(/^0x[0-9a-f]{130}$/)
    expect(out.paramsHash).toBe(fixture.paramsHash)
    expect(Number(out.deadline) - before).toBeGreaterThanOrEqual(599)
    expect(Number(out.deadline) - before).toBeLessThanOrEqual(602)
  })

  test("returns Inphinity's readable refusals as they are", async () => {
    const notCreator = fakes({ detail: index({ creator: STRANGER }) })
    const r = await authorizeRoute(env, post(), notCreator.deps)
    expect(r.status).toBe(403)
    expect(((await r.json()) as { error: string }).error).toContain("Only MAG7's creator")
    const us = await authorizeRoute(env, post({ 'x-vercel-ip-country': 'US' }), fakes().deps)
    expect(us.status).toBe(451)
  })

  test("refuses the request on any other launchpad id (the SDK's own check)", async () => {
    const res = await authorizeRoute({ ...env, COMMUNITY_LAUNCHPAD_ID: '99' }, post(), fakes().deps)
    expect(res.status).toBe(400)
  })
})

// ── Metadata ───────────────────────────────────────────────────────────────────────────────────────────────────────
describe('coin metadata', () => {
  const handler = metadataHandler({ loadIndex: (a) => fakes().deps.loadIndex(a) })
  const get = async (q: string) => {
    const res = await handler(new Request(`${SITE}/api/coin-metadata?${q}`))
    return { status: res.status, headers: res.headers, body: (await res.json()) as Record<string, string> }
  }

  test('the link the app builds parses back, and only our route counts', () => {
    const uri = metadataUri(MAG7, form)
    expect(uri.startsWith(`${METADATA_ORIGIN}/api/coin-metadata?index=0x4A2F6e708868d503fd6401c24Dd13Bb44136591f&`)).toBe(true)
    expect(parseMetadataUri(uri)).toEqual({ index: getAddress(MAG7), ...form })
    // Any of our hosts (production apex and www, staging) counts; anything else doesn't.
    for (const o of OUR_ORIGINS) expect(parseMetadataUri(uri.replace(METADATA_ORIGIN, o))).toEqual({ index: getAddress(MAG7), ...form })
    expect(parseMetadataUri(uri.replace(METADATA_ORIGIN, 'https://evil.example'))).toBeNull()
    expect(parseMetadataUri(uri.replace(METADATA_ORIGIN, 'https://inphinity.trade.evil.example'))).toBeNull()
    expect(parseMetadataUri('ipfs://bafy')).toBeNull()
  })

  test('serves name, symbol, a description linking the index and the room, the image and the room page', async () => {
    const r = await get(new URL(metadataUri(MAG7, form)).search.slice(1))
    expect(r.status).toBe(200)
    expect(r.body.name).toBe('MAG7 Community')
    expect(r.body.symbol).toBe('MAG7C')
    expect(r.body.image).toBe(`${SITE}/favicon.svg`)
    expect(r.body.external_url).toBe(`${SITE}/index/0x4A2F6e708868d503fd6401c24Dd13Bb44136591f`)
    expect(r.body.description).toContain("From the coin's creator: For MAG7 holders.")
    expect(r.body.description).toContain('priced in MAG7 (0x4A2F6e708868d503fd6401c24Dd13Bb44136591f)')
    expect(r.body.description).toContain(`Room: ${SITE}/index/0x4A2F6e708868d503fd6401c24Dd13Bb44136591f`)
    expect(r.body.description).toContain('not by Inphinity')
    expect(r.body.description).toContain('Not available to US persons. Not advice.')
    expect(r.headers.get('cache-control')).toContain('s-maxage=86400')
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
  })

  test('without a description, only Inphinity lines', () => {
    const m = coinMetadata(index(), { name: 'X', symbol: 'XC', description: '' })
    expect(m.description.startsWith('The community coin of the MAG7 room')).toBe(true)
  })

  test('400 for a bad query, 404 for an index Inphinity does not list', async () => {
    expect((await get('index=nope&name=a&symbol=b')).status).toBe(400)
    expect((await get(`index=${MAG7}&name=&symbol=MAG7C`)).status).toBe(400)
    expect((await get(`index=${MAG7}&name=x&symbol=bad-symbol!`)).status).toBe(400)
    expect((await get(`index=${MAG7}&name=x&symbol=X&description=${'y'.repeat(281)}`)).status).toBe(400)
    expect((await get(`index=${STRANGER}&name=x&symbol=X`)).status).toBe(404)
    const mixed = metadataHandler({ loadIndex: () => Promise.resolve(index({ kind: 'mixed' })) })
    expect((await mixed(new Request(`${SITE}/api/coin-metadata?index=${MAG7}&name=x&symbol=X`))).status).toBe(404)
  })
})

// ── Opening value, form, pool ──────────────────────────────────────────────────────────────────────────────────────
describe('opening value (startFdv)', () => {
  test('converts USD to index base units with the live NAV per share', () => {
    // MAG7 on 22 Nov 2026: NAV per share $1.945502514411355133
    const nav = 1_945_502_514_411_355_133n
    const fdv = startFdvFor(DEFAULT_OPENING_USD, nav)
    expect(fdv).toBe(5_140_060_177_730_312_540_712n) // ≈ 5,140.06 MAG7
    // Valued back at NAV it is $10,000 to well under a cent.
    expect(Math.abs(Number((fdv * nav) / 10n ** 34n) - 1_000_000)).toBeLessThanOrEqual(1)
  })

  test('a $1 NAV gives exactly 1 share per dollar; cents round', () => {
    expect(startFdvFor(10_000, 10n ** 18n)).toBe(10_000n * 10n ** 18n)
    expect(startFdvFor(1234.567, 10n ** 18n)).toBe(123_457n * 10n ** 16n)
  })

  test('refuses a missing NAV or a non-positive value', () => {
    expect(() => startFdvFor(10_000, 0n)).toThrow("NAV is not available")
    expect(() => startFdvFor(0, 10n ** 18n)).toThrow('positive')
    expect(() => startFdvFor(Number.NaN, 10n ** 18n)).toThrow('positive')
  })
})

describe('form, config and pool helpers', () => {
  test('default symbol and name', () => {
    expect(defaultCoinSymbol('MAG7')).toBe('MAG7C')
    expect(defaultCoinSymbol('s&p-ten')).toBe('SPTENC')
    expect(defaultCoinSymbol('A'.repeat(30))).toHaveLength(20)
    expect(defaultCoinName({ name: 'MAG7', symbol: 'MAG7' })).toBe('MAG7 Community')
  })

  test('form problems', () => {
    expect(coinFormProblem(form)).toBeNull()
    expect(coinFormProblem({ ...form, name: '' })).toContain('name')
    expect(coinFormProblem({ ...form, symbol: 'MAG 7' })).toContain('letters or digits')
    expect(coinFormProblem({ ...form, description: 'x'.repeat(281) })).toContain('280')
  })

  test('launchpad ids: positive whole numbers only, never Bankr’s pad 0', () => {
    expect(parseLaunchpadId('7')).toBe(7n)
    expect(parseLaunchpadId(' 12 ')).toBe(12n)
    for (const v of [undefined, '', '0', '-1', '1.5', 'abc', '99999999999999999999']) expect(parseLaunchpadId(v)).toBeNull()
  })

  test('the pool key rebuilds the pool id of a real fork launch (MAG7-quoted coin, token is currency0)', () => {
    const key = coinPoolKey({
      address: '0x08Ee74d624BD9E2b62f72df4048c375E6Ad4A43f', quote: getAddress(MAG7), hook: '0xf8Df392d399aF9c1235B02e5df8c56fEdb7978Cc', tokenIsCurrency0: true,
    })
    expect(key.currency0).toBe('0x08Ee74d624BD9E2b62f72df4048c375E6Ad4A43f')
    expect(key.fee).toBe(0x800000)
    expect(key.tickSpacing).toBe(200)
    expect(poolIdOf(key)).toBe('0x9857bfa9e128985640c14c4db1697d8ca38ed6de80319eb336089ddfda84ff33')
  })

  test('the fee split reads as one line per party, in the index', () => {
    // client.plan(…).volumeSplit on a local fork: 1% fee, Inphinity's payee at 20%, no auto-LP.
    const lines = splitLines({
      feePips: 10_000, bankrPips: 500, holdersBnkrPips: 500, referrerPips: 0, payees: [{ address: STRANGER, pips: 1800 }],
      creatorHoldersPips: 840.24, autoLpPips: 0, buybackPips: 0, creatorPips: 6359.76,
    }, 'MAG7')
    expect(lines).toEqual([
      { who: 'You, the coin creator (fee recipient)', pct: '0.64% of each trade, in MAG7' },
      { who: "The coin's holders", pct: '0.13% of each trade, in MAG7' },
      { who: "Inphinity (the launchpad's payee)", pct: '0.18% of each trade, in MAG7' },
      { who: 'Bankr', pct: '0.05% of each trade, in MAG7' },
    ])
  })
})
