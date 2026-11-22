/**
 * Server side of community coins (DECISIONS §13): the launch approval route (`api/community/authorize.ts`), the coin
 * metadata route (`api/coin-metadata.ts`) and the onchain read behind the rooms API's `coin` action. Everything outside
 * comes in through deps, so tests run offline.
 *
 * How a launch is approved: Inphinity's launchpad has a signer, so Bankr's contracts accept only launches that key has
 * approved. The browser's `client.launch` posts the launch's exact terms here (`remoteAuthorizer`); Bankr's
 * `createAuthorizeHandler` refuses another chain, registry or launchpad, recomputes the terms hash, runs `authorizeRules`
 * below and signs. An approval binds the launcher (the account that must send the launch) and expires after 600 s, so
 * no session is needed: only the index's creator can use one.
 *
 * The SDK is imported lazily so the rooms API's GET does not load it.
 */
import { createPublicClient, erc20Abi, getAddress, http, isAddress, zeroAddress, type Address, type Hex } from 'viem'
import { base } from 'viem/chains'
import type { AuthorizationRequest } from '@bankr/launch-sdk'
import { BANKR, BankrApiError, bankrApi, hookAbi, type IndexDetail } from './bankr.js'
import { pairingProblems, parseLaunchpadId, parseMetadataQuery, parseMetadataUri, coinMetadata } from './community.js'
import { restriction } from './geo.js'
import { coinKey, qualifies, roomKey, type Room, type RoomCoin } from './rooms.js'
import { storeFromEnv, type Store } from './store.js'

// ── Responses ────────────────────────────────────────────────────────────────────────────────────────────────────
const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })
export const refusal = (status: number, error: string) => json({ error }, status)
/**
 * Refuses inside `authorize`. Bankr's createAuthorizeHandler returns a thrown Response as it is (anything else becomes
 * a bare 403), so this is the one place that throws a non-Error, on purpose.
 */
function refuse(status: number, error: string): never {
  // oxlint-disable-next-line typescript/only-throw-error
  throw refusal(status, error)
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160)
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

export const NOT_SET_UP = 'Community coins are being set up: this deployment has no launchpad signer yet.'

// ── Approval rules ───────────────────────────────────────────────────────────────────────────────────────────────
export type AuthorizeDeps = {
  /** COMMUNITY_LAUNCHPAD_ID. */
  launchpadId: bigint
  /** The rooms' Blob store (to see whether the room already has a coin); null refuses every launch. */
  store: Store | null
  /** Bankr's index detail; throws BankrApiError 404/400 for an address that isn't an index. */
  loadIndex(index: Address): Promise<IndexDetail>
  /** IndexHook.passRequired(index). */
  passRequired(index: Address): Promise<boolean>
  now(): number
}

/** The room's coin, from room.json or the write-once coin.json. */
export async function existingCoin(store: Store, index: Address): Promise<RoomCoin | null> {
  const [room, coin] = await Promise.all([store.read<Room>(roomKey(index)), store.read<RoomCoin>(coinKey(index))])
  return room?.coin ?? coin ?? null
}

/**
 * Inphinity's admission policy for one launch, as `createAuthorizeHandler`'s `authorize`. Throws a JSON Response
 * `{ error }` with a readable reason to refuse; returns to approve. The launchpad's own ranges already bound every
 * other term onchain (fee, supply, vesting, wallet cap).
 */
export function authorizeRules(deps: AuthorizeDeps) {
  return async (req: Request, launch: AuthorizationRequest): Promise<void> => {
    const where = restriction(req.headers.get('x-vercel-ip-country'), req.headers.get('x-vercel-ip-country-region'))
    if (where) refuse(451, `Launching community coins is not available in ${where}.`)
    if (launch.launchpadId !== deps.launchpadId) refuse(400, "This launch names another launchpad, not Inphinity's.")
    if (!deps.store) refuse(503, "Inphinity can't record a community coin on this deployment yet (no storage connected).")

    const p = launch.params
    const quote = getAddress(p.quote)
    const launcher = getAddress(launch.launcher)
    let d: IndexDetail
    try { d = await deps.loadIndex(quote) } catch (e) {
      if (e instanceof BankrApiError && (e.status === 404 || e.status === 400)) {
        refuse(403, `A community coin is priced in a Bankr index that Inphinity lists, and ${quote} is not a Bankr index.`)
      }
      refuse(502, `Could not check the index with Bankr (${errText(e)}). Try again.`)
    }
    if (!qualifies(d)) refuse(403, `${d.symbol} is not an index Inphinity lists (Inphinity lists indexes made entirely of tokenized stocks).`)
    if (!same(launcher, d.creator)) refuse(403, `Only ${d.symbol}'s creator can launch its community coin, from the wallet that created the index.`)

    let existing: RoomCoin | null
    try { existing = await existingCoin(deps.store, quote) } catch (e) {
      refuse(503, `Could not read the ${d.symbol} room (${errText(e)}). Try again.`)
    }
    if (existing) refuse(409, `The ${d.symbol} room already has a community coin (${existing.symbol}). Each room has one.`)

    let pass = false
    try { pass = await deps.passRequired(quote) } catch (e) {
      refuse(503, `Could not read ${d.symbol}'s trading status on Base (${errText(e)}). Try again.`)
    }
    const problems = pairingProblems(d, deps.now(), { passRequired: pass })
    if (problems.length) refuse(409, `${d.symbol} can't be paired with a coin right now: ${problems.join('; ')}.`)

    // The terms Inphinity's app sends; anything else did not come from it.
    const meta = parseMetadataUri(p.metadataUri)
    if (!meta || !same(meta.index, quote) || meta.name !== p.name || meta.symbol !== p.symbol) {
      refuse(400, "The coin's metadata link must be Inphinity's, for this index, with the coin's own name and symbol.")
    }
    if (!same(p.metadataAdmin, zeroAddress)) refuse(400, "Community coins keep their metadata link fixed (no metadata admin).")
    const recipients = p.feeRecipients
    if (recipients.length !== 1 || !same(recipients[0].recipient, launcher) || Number(recipients[0].shareBps) !== 10_000) {
      refuse(400, "The index's creator is the coin's only fee recipient.")
    }
    if (p.vestBps > 0 && !same(p.vestingRecipient, launcher)) refuse(400, "The creator's vested supply goes to the creator.")
  }
}

/**
 * The approval route: 503 until COMMUNITY_LAUNCHPAD_ID and COMMUNITY_SIGNER_KEY are both set, then Bankr's
 * `createAuthorizeHandler` with `authorizeRules`.
 */
export async function authorizeRoute(env: Record<string, string | undefined>, request: Request, deps?: Omit<AuthorizeDeps, 'launchpadId'>): Promise<Response> {
  const launchpadId = parseLaunchpadId(env.COMMUNITY_LAUNCHPAD_ID)
  const key = env.COMMUNITY_SIGNER_KEY?.trim()
  if (launchpadId === null || !key) return refusal(503, NOT_SET_UP)
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    console.error('COMMUNITY_SIGNER_KEY is not a 32-byte hex private key')
    return refusal(503, 'Community coins are misconfigured on this deployment (the launchpad signer key is invalid).')
  }
  const [{ privateKeyToAccount }, { createAuthorizeHandler }] = await Promise.all([import('viem/accounts'), import('@bankr/launch-sdk/server')])
  const handler = createAuthorizeHandler({
    account: privateKeyToAccount(key as Hex),
    chain: 'base',
    launchpadId,
    authorize: authorizeRules({ ...(deps ?? authorizeDepsFromEnv(env, request)), launchpadId }),
    onError: (e) => console.error(`community authorize failed: ${errText(e)}`),
  })
  return handler(request)
}

function publicClient(env: Record<string, string | undefined>) {
  return createPublicClient({ chain: base, transport: http(env.RPC_URL?.trim() || undefined) })
}

export function authorizeDepsFromEnv(env: Record<string, string | undefined>, request: Request): Omit<AuthorizeDeps, 'launchpadId'> {
  const client = publicClient(env)
  return {
    store: storeFromEnv(env, request),
    loadIndex: (index) => bankrApi.getIndex(index),
    passRequired: (index) => client.readContract({ address: BANKR.hook, abi: hookAbi, functionName: 'passRequired', args: [index] }),
    now: () => Date.now(),
  }
}

// ── Reading a coin onchain ───────────────────────────────────────────────────────────────────────────────────────
/** What the rooms API's `coin` action needs from Base about a token. */
export type CoinRead = {
  launchpadId: bigint; launcher: Address; quote: Address; poolId: Hex; hook: Address; tokenIsCurrency0: boolean
  symbol: string; name: string
}

/** `launchInfo(token)` from Bankr's contracts plus the token's ERC-20 name and symbol; null for a token they didn't launch. */
export async function readCoinOnchain(env: Record<string, string | undefined>, token: Address): Promise<CoinRead | null> {
  const { createLaunchClient } = await import('@bankr/launch-sdk')
  const rpcUrl = env.RPC_URL?.trim() || undefined
  const info = await createLaunchClient({ chain: 'base', ...(rpcUrl ? { rpcUrl } : {}) }).launchInfo(token)
  if (!info) return null
  const client = publicClient(env)
  const [symbol, name] = await Promise.all([
    client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: token, abi: erc20Abi, functionName: 'name' }),
  ])
  return {
    launchpadId: info.launchpadId, launcher: getAddress(info.launcher), quote: getAddress(info.quote), poolId: info.poolId,
    hook: getAddress(info.hook), tokenIsCurrency0: info.tokenIsCurrency0, symbol, name,
  }
}

// ── Metadata ─────────────────────────────────────────────────────────────────────────────────────────────────────
export type MetadataDeps = { loadIndex(index: Address): Promise<IndexDetail> }

/** GET /api/coin-metadata?index=0x…&name=…&symbol=…[&description=…]: the coin's metadata JSON. */
export function metadataHandler(deps: MetadataDeps) {
  return async function GET(request: Request): Promise<Response> {
    const q = new URL(request.url).searchParams
    const raw = q.get('index') ?? ''
    if (!isAddress(raw, { strict: false })) return refusal(400, 'Missing or invalid index address (index=0x…).')
    const meta = parseMetadataQuery(q)
    if (!meta) return refusal(400, 'Missing or invalid name or symbol (a name of 1–100 characters, a symbol of 1–20 letters or digits, a description of at most 280).')
    let d: IndexDetail
    try { d = await deps.loadIndex(meta.index) } catch (e) {
      if (e instanceof BankrApiError && (e.status === 404 || e.status === 400)) return refusal(404, 'No Bankr index at this address on Base.')
      return refusal(502, `Could not load the index from Bankr: ${errText(e)}`)
    }
    if (!qualifies(d)) return refusal(404, 'Community coins are only for indexes Inphinity lists.')
    // The link is fixed at launch, so the answer for a given query never changes: cache it at the CDN for a day.
    return json(coinMetadata(d, meta), 200, { 'cache-control': 'public, max-age=300, s-maxage=86400', 'access-control-allow-origin': '*' })
  }
}
