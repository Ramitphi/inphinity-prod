/**
 * POST /api/activity { kind: 'create' | 'redeem' | 'claim', hash } → stores one action the app completed, after
 * checking it onchain (`server/activity.ts`, DECISIONS §44). The browser sends only the kind and the transaction hash;
 * the index, the wallet and the value come from the chain. Anyone may post any hash: only a successful transaction that
 * carries Inphinity's Builder Code and does what `kind` says is stored, once.
 *
 * Values: a create at the USDC its first buy took, a claim at the USDC it paid (WETH fees are not valued), a redeem at
 * the shares burned times the index's onchain NAV in the block before.
 */
import type { Address, Hex } from 'viem'
import { db, migrate, type Sql } from '../server/db.js'
import { hasActivity, isActivityKind, parseActivity, saveActivity, type ActivityRow, type TxFacts } from '../server/activity.js'
import { builderSuffixHex, rpcClient } from '../server/sync.js'
import { BANKR, bankrApi, lensAbi } from '../src/lib/bankr.js'
import { createLimiter, tooMany } from '../src/lib/ratelimit.js'

export type Deps = {
  sql: () => Sql
  suffix: () => string | null
  facts: (hash: Hex) => Promise<(TxFacts & { block: bigint; ts: Date }) | null>
  /** NAV per share in USD × 1e18 at `block`, or null when the lens has no complete answer. */
  navAt: (vault: Address, block: bigint) => Promise<bigint | null>
  isIndex: (vault: Address) => Promise<boolean>
}

const limiter = createLimiter(30)
export const resetActivityForTests = () => limiter.reset()
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (limiter.limited(req)) return tooMany()
  const body = (await req.json().catch(() => null)) as { kind?: unknown; hash?: unknown } | null
  if (!body || !isActivityKind(body.kind) || typeof body.hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(body.hash)) {
    return json({ error: 'send { kind: create | redeem | claim, hash }' }, 400)
  }
  const kind = body.kind
  const hash = body.hash.toLowerCase() as Hex
  const suffix = deps.suffix()
  if (!suffix) return json({ error: 'no Builder Code configured' }, 503)
  try {
    const sql = deps.sql()
    await migrate(sql)
    if (await hasActivity(sql, hash)) return json({ ok: true, stored: false })
    const tx = await deps.facts(hash)
    if (!tx) return json({ error: 'transaction not found' }, 404)
    const parsed = parseActivity(kind, tx, suffix, { factory: BANKR.factory, feeSplitter: BANKR.feeSplitter, usdc: BANKR.usdc })
    if ('error' in parsed) return json({ error: parsed.error }, 422)
    let usd = Number(parsed.usdcRaw) / 1e6
    if (kind === 'redeem') {
      if (!parsed.vault || !(await deps.isIndex(parsed.vault as Address))) return json({ error: 'the burned token is not a Bankr index' }, 422)
      const nav = await deps.navAt(parsed.vault as Address, tx.block - 1n)
      usd = nav === null ? 0 : Number((parsed.sharesRaw * nav) / 10n ** 30n) / 1e6
    }
    const row: ActivityRow = { hash, kind, vault: parsed.vault, wallet: parsed.wallet, usd, block: tx.block, ts: tx.ts }
    return json({ ok: true, stored: await saveActivity(sql, row) }, 201)
  } catch (e) {
    console.error(e)
    return json({ error: 'could not check the transaction right now' }, 503)
  }
}

function liveDeps(): Deps {
  const client = rpcClient()
  return {
    sql: db,
    suffix: builderSuffixHex,
    facts: async (hash) => {
      // The app posts right after its own receipt arrived; give this RPC a moment to see it too.
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 20_000 }).catch(() => null)
      if (!receipt) return null
      const [tx, block] = await Promise.all([client.getTransaction({ hash }), client.getBlock({ blockNumber: receipt.blockNumber })])
      return { status: receipt.status, input: tx.input, from: tx.from, logs: receipt.logs, block: receipt.blockNumber, ts: new Date(Number(block.timestamp) * 1000) }
    },
    navAt: async (vault, block) => {
      const r = await client.readContract({ address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [vault], blockNumber: block }) as readonly unknown[]
      return r[3] === true && typeof r[2] === 'bigint' ? r[2] : null
    },
    isIndex: async (vault) => bankrApi.getIndex(vault).then(() => true, () => false),
  }
}

export const POST = (req: Request) => handle(req, liveDeps())
