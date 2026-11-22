/**
 * Registers and configures Inphinity's launchpad on Bankr's Launch SDK contracts on Base (DECISIONS §13), for Ramit to
 * run himself. By default it SENDS NOTHING: it builds the transactions with `@bankr/launch-sdk`, prints them and
 * simulates them with eth_call. `--send` signs with a Foundry keystore through `cast send --account` (cast asks for the
 * keystore password; no key is ever read by this script or written to disk).
 *
 *   bun scripts/community-launchpad.ts --operator 0x… --payee 0x… --signer 0x…          # simulate (default)
 *   bun scripts/community-launchpad.ts --payee 0x… --signer 0x… --send --account inphinity-operator
 *   bun scripts/community-launchpad.ts --id <n> --payee 0x… --send --account …           # configure an existing pad
 *
 * Inputs (flags or env):
 *   --operator / COMMUNITY_OPERATOR  the wallet that registers and operates the pad (the keystore's address). With
 *                                    --account it is read from the keystore.
 *   --payee / COMMUNITY_PAYEE        PLACEHOLDER until Ramit decides: Inphinity's treasury, paid in each coin's index.
 *   --signer / COMMUNITY_SIGNER      the address of the launch signer key whose private key goes in Vercel as
 *                                    COMMUNITY_SIGNER_KEY (generate it offline; only the address is needed here).
 *   --payee-share <percent>          default 20. --fee <percent> default 1.
 *   --metadata-uri <url>             the pad's branding link; default https://base.inphinity.trade/launchpad.json
 *   --rpc-url / RPC_URL              default Base's public RPC.
 *   --id <n>                         skip registration and configure pad n (e.g. after a partial run).
 *   --standin <n>                    simulate mode only: the existing pad whose operator stands in to validate the
 *                                    settings transaction before ours exists (default: the first open pad found).
 *   --unlocked                       with --send against a local anvil fork only (127.0.0.1): `cast send --unlocked`.
 *
 * What it sets, and why:
 *   - Registration: Inphinity's payee at 20% of what is left of each fee after Bankr's cut (Bankr takes 10% of the fee,
 *     half of it for the coin's holders), the signer (so only launches Inphinity's server approves can use the pad),
 *     and the branding link. One-time bond: 0.01 ETH on Base, not refunded (read live from the registry).
 *   - Coin fee fixed at 1% per trade (a launch can't pick another): low enough for a community coin, high enough that
 *     the creator side earns. On a 1% fee a trade splits about 0.64% creator, 0.18% Inphinity, 0.13% holders, 0.05% Bankr.
 *   - Snipe protection by default: a coin opens at a 50% fee that falls to 1% over 20 seconds, so bots that buy in the
 *     first block pay for it (Bankr's own pad opens at 80% over 14 s).
 *   - Auto-LP off by default: index quote tokens are not listed by Bankr, so auto-LP would need a floor and cap per index.
 *   - Supply fixed at 1,000,000,000 whole tokens. Unlisted quotes on (an index is an "unlisted" ERC-20 to Bankr).
 *   - Everything else stays at Bankr's template: 15% creator vesting (30-day cliff, 1 year), a 2% wallet cap for 24 h,
 *     takeover off, Bankr as the wallet cap's controller.
 * Changes reach later launches only; a live coin keeps its terms.
 */
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline/promises'
import {
  bankrLaunchpadRegistryAbi, createLaunchClient, isLaunchSdkError, percentToBps, percentToPips, pipsToPercent, type UnsignedTx,
} from '@bankr/launch-sdk'
import { createPublicClient, decodeFunctionResult, formatEther, getAddress, http, isAddress, type Address, type Hex } from 'viem'
import { base } from 'viem/chains'
import { COIN_SUPPLY, SITE, SNIPE_DECAY_SECS, SNIPE_START_PIPS } from '../src/lib/community'

const { values: a } = parseArgs({
  options: {
    operator: { type: 'string' }, payee: { type: 'string' }, signer: { type: 'string' }, 'payee-share': { type: 'string', default: '20' },
    fee: { type: 'string', default: '1' }, 'metadata-uri': { type: 'string', default: `${SITE}/launchpad.json` }, 'rpc-url': { type: 'string' },
    id: { type: 'string' }, standin: { type: 'string' }, send: { type: 'boolean', default: false }, account: { type: 'string' },
    unlocked: { type: 'boolean', default: false },
  },
})
const die = (msg: string): never => { console.error(`✗ ${msg}`); process.exit(1) }
const addr = (v: string | undefined, name: string): Address => (v && isAddress(v, { strict: false }) ? getAddress(v) : die(`Set ${name} to an address.`))

const rpcUrl = a['rpc-url'] ?? process.env.RPC_URL ?? 'https://mainnet.base.org'
const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(rpcUrl)
if (a.unlocked && !(a.send && local)) die('--unlocked is only for --send against a local anvil fork (127.0.0.1).')
if (a.send && !a.account && !a.unlocked) die('--send needs --account <foundry keystore name> (see `cast wallet import`).')

const publicClient = createPublicClient({ chain: base, transport: http(rpcUrl) })
const client = createLaunchClient({ chain: 'base', publicClient, ...(local ? { fork: true } : {}) })
const { settings, launchpads } = client.contracts()

/** cast, with the terminal attached so it can ask for the keystore password; returns stdout. */
async function cast(args: string[]): Promise<string> {
  const p = Bun.spawn(['cast', ...args], { stdin: 'inherit', stdout: 'pipe', stderr: 'inherit' })
  const out = await new Response(p.stdout).text()
  if ((await p.exited) !== 0) die(`cast ${args[0]} ${args[1] ?? ''} failed.`)
  return out.trim()
}

const operator = a.send && a.account
  ? getAddress(await cast(['wallet', 'address', '--account', a.account]))
  : addr(a.operator ?? process.env.COMMUNITY_OPERATOR, '--operator (or COMMUNITY_OPERATOR)')
if (a.operator && getAddress(a.operator) !== operator) die(`--operator ${a.operator} is not the keystore's address ${operator}.`)
const payee = addr(a.payee ?? process.env.COMMUNITY_PAYEE, '--payee (or COMMUNITY_PAYEE): PLACEHOLDER for Inphinity’s treasury, Ramit decides')
const feePips = percentToPips(a.fee)
const payeeShareBps = percentToBps(a['payee-share'])
const existingId = a.id === undefined ? null : BigInt(a.id)

/** The settings transaction's changes, named whole so it means the same on any pad. */
const changes = {
  knobs: {
    steadyPips: { min: feePips, max: feePips, default: feePips },
    startPips: { default: SNIPE_START_PIPS },
    decaySecs: { default: SNIPE_DECAY_SECS },
    autoLpBps: { default: 0 },
    supply: { min: COIN_SUPPLY, max: COIN_SUPPLY, default: COIN_SUPPLY },
  },
  switches: { unlistedQuotes: true, takeover: false },
  payees: [{ address: payee, shareBps: payeeShareBps }],
}

const show = (label: string, tx: UnsignedTx) =>
  console.log(`  ${label}: to ${tx.to}, value ${formatEther(tx.value)} ETH, ${(tx.data.length - 2) / 2} bytes of calldata${tx.gas ? `, gas ${tx.gas}` : ''}`)

/** eth_call from `from`, giving it 1 ETH more than the value when its balance is short. Returns the raw result. */
async function simulate(label: string, tx: UnsignedTx, from: Address): Promise<Hex | undefined> {
  const bal = await publicClient.getBalance({ address: from })
  const need = tx.value + 10n ** 18n
  const stateOverride = bal < need ? [{ address: from, balance: need }] : undefined
  try {
    const r = await publicClient.call({ account: from, to: tx.to, data: tx.data, value: tx.value, stateOverride })
    console.log(`  ✓ ${label}: eth_call from ${from} succeeds${stateOverride ? ' (balance overridden for the simulation)' : ''}`)
    return r.data
  } catch (e) {
    return die(`${label}: eth_call from ${from} reverts: ${(e as Error).message.split('\n').slice(0, 3).join(' ')}`)
  }
}

/** Sends with cast and returns the receipt (read back through viem, for the SDK's parsers). */
async function send(label: string, tx: UnsignedTx) {
  const who = a.unlocked ? ['--unlocked', '--from', operator] : ['--account', a.account!]
  console.log(`→ sending ${label} from ${operator}${a.unlocked ? ' (unlocked, local fork)' : ': cast will ask for the keystore password'}`)
  const out = await cast(['send', tx.to, tx.data, '--value', tx.value.toString(), '--rpc-url', rpcUrl, '--json', ...who])
  const hash = (JSON.parse(out) as { transactionHash: Hex }).transactionHash
  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success') die(`${label} reverted: ${hash}`)
  console.log(`  ✓ ${label}: ${local ? hash : `https://basescan.org/tx/${hash}`}`)
  return receipt
}

/** One line reader for every question (a terminal or piped answers), opened on the first one. */
let lines: AsyncIterator<string> | null = null
async function confirm(question: string) {
  lines ??= createInterface({ input: process.stdin, terminal: false })[Symbol.asyncIterator]()
  process.stdout.write(`${question} Type "yes" to continue: `)
  const next: IteratorResult<string> = await lines.next()
  if (next.done || String(next.value).trim().toLowerCase() !== 'yes') die('Stopped; nothing more sent.')
}

try {
  const status = await client.status()
  console.log(`Base: launches paused ${status.paused}, gated ${status.gated}. RPC ${local ? `${rpcUrl} (LOCAL FORK)` : rpcUrl}`)
  if (status.paused || status.gated) die('A launchpad registered now could not launch on this chain. Stop.')
  console.log(`Operator ${operator}\nPayee    ${payee} at ${a['payee-share']}% of each fee after Bankr's cut  (PLACEHOLDER until Ramit decides)`)
  console.log(`Signer   ${a.signer ?? process.env.COMMUNITY_SIGNER ?? '(none)'}\nFee      ${pipsToPercent(feePips)}% per trade, snipe fee ${pipsToPercent(SNIPE_START_PIPS)}% falling over ${SNIPE_DECAY_SECS} s`)

  let id = existingId
  if (id === null) {
    const signer = addr(a.signer ?? process.env.COMMUNITY_SIGNER, '--signer (or COMMUNITY_SIGNER): the launch signer key’s address')
    // Bankr's contracts check the approval as a plain-key signature: an address with code (a contract, or an EIP-7702
    // delegation, as on well-known test keys) makes every launch revert. Use a freshly generated key.
    const code = await publicClient.getCode({ address: signer })
    if (code && code !== '0x') die(`The signer ${signer} has code on Base (${code.slice(0, 10)}…). Generate a fresh key for it.`)
    if (signer === operator) die('Use a separate key for the signer: it sits on Vercel, the operator controls the pad.')
    const reg = await launchpads.register({ operator, signer, payees: [{ address: payee, shareBps: payeeShareBps }], metadataUri: a['metadata-uri'] })
    console.log('\n1. Register the launchpad')
    show('register', reg)
    console.log(`  bond: ${formatEther(reg.value)} ETH (not refunded)`)
    const ret = await simulate('register', reg, operator)
    if (ret && ret !== '0x') {
      try {
        const predicted = decodeFunctionResult({ abi: bankrLaunchpadRegistryAbi, functionName: 'register', data: ret })
        console.log(`  the simulation assigns launchpad id ${String(predicted)} (the real id is read from the receipt)`)
      } catch { /* no return value to decode */ }
    }
    if (a.send) {
      await confirm(`This registers a launchpad on ${local ? 'a LOCAL FORK' : 'Base mainnet'} and pays a ${formatEther(reg.value)} ETH bond from ${operator}.`)
      id = launchpads.launchpadIdFromReceipt(await send('register', reg))
      console.log(`  registered launchpad ${id}`)
    }
  }

  console.log('\n2. Configure it (fee, snipe protection, auto-LP default, supply, unlisted quotes, payee)')
  if (id !== null) {
    const cfg = await launchpads.configure(id, changes)
    show('configure', cfg)
    await simulate('configure', cfg, operator)
    if (a.send) {
      await confirm(`This sends the settings transaction for launchpad ${id}.`)
      await send('configure', cfg)
    }
  } else {
    // The builder reads the pad as it stands, so ours can't be built before it exists. Validate the same change set
    // (every field it writes is named) on an existing pad, from that pad's operator.
    const count = await publicClient.readContract({ address: client.provider.addresses.launchpadRegistry, abi: bankrLaunchpadRegistryAbi, functionName: 'launchpadCount' })
    let standin = a.standin === undefined ? null : BigInt(a.standin)
    for (let i = 1n; standin === null && i <= BigInt(count); i++) if ((await settings.pad(i)).signer === null) standin = i
    if (standin === null) die('No pad to stand in; pass --standin <id>.')
    const pad = await settings.pad(standin!)
    const cfg = await launchpads.configure(standin!, changes)
    show(`configure (built against stand-in pad ${standin})`, cfg)
    await simulate(`configure on stand-in pad ${standin}`, cfg, pad.operator)
    console.log('  (the real settings transaction is built from our pad once the registration has landed)')
  }

  if (id !== null && a.send) {
    const pad = await settings.pad(id)
    const k = pad.atLaunch.knobs
    console.log(`\nLaunchpad ${id}: operator ${pad.operator}, signer ${pad.signer}, paused ${pad.paused}`)
    console.log(`  fee ${pipsToPercent(k.steadyPips.min)}%–${pipsToPercent(k.steadyPips.max)}%, opens at ${pipsToPercent(k.startPips.default)}% for ${k.decaySecs.default} s, unlisted quotes ${pad.atLaunch.switches.unlistedQuotes}`)
    console.log(`  payees ${pad.payees.map((p) => p.address).join(', ')}`)
    console.log(`\nNext: set COMMUNITY_LAUNCHPAD_ID=${id} and VITE_COMMUNITY_LAUNCHPAD_ID=${id} in Vercel, and COMMUNITY_SIGNER_KEY (server only).`)
  } else console.log('\nSimulation only: nothing was sent. Add --send --account <keystore> to send.')
} catch (e) {
  if (isLaunchSdkError(e)) die(`${e.code}: ${e.detail ?? e.message}`)
  throw e
}
process.exit(0)
