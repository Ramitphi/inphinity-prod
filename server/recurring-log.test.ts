/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import postgres from 'postgres'
import { encodeAbiParameters, encodeEventTopics, pad, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { migrate } from './db'
import { history, parseBought, pausedAccounts, pausedUntil, recordAttempts, recordRevert, recordTx } from './recurring-log'

const RB = '0x00000000000000000000000000000000000c0de1' as Address
const WALLET = '0x00000000000000000000000000000000000a11ce' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const PERM: Hex = `0x${'ab'.repeat(32)}`
const abi = parseAbi(['event RecurringBought(address indexed account, address indexed index, uint256 indexed planId, bytes32 permissionHash, uint256 usdcIn, uint256 sharesOut, uint256 fee)'])

function boughtLog(planId: bigint, permissionHash: Hex = pad('0x0'), from: Address = RB, logIndex = 3) {
  return {
    address: from, logIndex, blockNumber: 100n, transactionHash: `0x${'11'.repeat(32)}` as const,
    topics: encodeEventTopics({ abi, eventName: 'RecurringBought', args: { account: WALLET, index: MAG7, planId } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }], [permissionHash, 25_000_000n, 12_690_000_000_000_000_000n, 0n]),
  }
}

describe('parseBought', () => {
  test('reads approval-plan and permission buys, only from RecurringBuy', () => {
    const rows = parseBought([boughtLog(7n), boughtLog(0n, PERM, RB, 4), boughtLog(9n, pad('0x0'), MAG7)], RB)
    expect(rows.map((r) => r.key)).toEqual(['plan:7', `perm:${PERM}`])
    expect(rows[0]).toMatchObject({ account: WALLET, index: MAG7, usdcRaw: 25_000_000n, sharesRaw: 12_690_000_000_000_000_000n, logIndex: 3 })
  })
})

const url = process.env.TEST_DATABASE_URL
describe.skipIf(!url)('history against Postgres (TEST_DATABASE_URL)', () => {
  test('stores buys from a receipt once, counts failed tries per period, returns one wallet', async () => {
    const sql = postgres(url!, { prepare: false, max: 1, onnotice: () => {} })
    await migrate(sql) // memoised per process, so empty the tables instead of dropping them
    await sql.unsafe('truncate rec_buys, rec_attempts')
    const client = {
      getTransactionReceipt: () => Promise.resolve({ status: 'success', logs: [boughtLog(7n)] }),
      getBlock: () => Promise.resolve({ timestamp: 1_800_000_000n }),
    } as unknown as PublicClient
    expect(await recordTx(sql, client, RB, `0x${'11'.repeat(32)}`)).toBe(1)
    await recordTx(sql, client, RB, `0x${'11'.repeat(32)}`) // again: no duplicate
    await recordAttempts(sql, RB, [{ key: 'plan:7', account: WALLET, periodStart: 1_799_990_000, reason: 'NavUnavailable' }], 1_799_990_100)
    await recordAttempts(sql, RB, [{ key: 'plan:7', account: WALLET, periodStart: 1_799_990_000, reason: 'NavUnavailable again' }], 1_799_991_000)
    await recordAttempts(sql, RB, [{ key: 'plan:8', account: '0x0000000000000000000000000000000000000bad', periodStart: 1, reason: 'x' }], 2)
    const h = await history(sql, RB, WALLET)
    expect((await history(sql, '0x00000000000000000000000000000000000c0de2', WALLET)).buys).toEqual([]) // another deployment: nothing
    expect(h.buys).toEqual([{ key: 'plan:7', txHash: `0x${'11'.repeat(32)}`, index: MAG7, usdcRaw: '25000000', sharesRaw: '12690000000000000000', at: 1_800_000_000 }])
    expect(h.attempts).toEqual([{ key: 'plan:7', periodStart: 1_799_990_000, tries: 2, reason: 'NavUnavailable again', at: 1_799_991_000 }])
    await sql.end()
  })
})

describe.skipIf(!url)('quarantine against Postgres (TEST_DATABASE_URL)', () => {
  test('pauses only a wallet whose buy burned its gas; ordinary reverts and test wallets are never paused', async () => {
    const sql = postgres(url!, { prepare: false, max: 1, onnotice: () => {} })
    await migrate(sql)
    await sql.unsafe('truncate rec_quarantine')
    const T = 1_800_000_000
    const A = '0x00000000000000000000000000000000000000a1', B = '0x00000000000000000000000000000000000000b2', C = '0x00000000000000000000000000000000000000c3'
    expect(await recordRevert(sql, { account: A, txHash: '0x01', gasUsed: 2_900_000n, gasLimit: 3_000_000n, at: T })).toBe(true) // burned
    expect(await recordRevert(sql, { account: B, txHash: '0x02', gasUsed: 500_000n, gasLimit: 3_000_000n, at: T })).toBe(false) // price moved
    expect(await recordRevert(sql, { account: B, txHash: '0x03', gasUsed: 500_000n, gasLimit: 3_000_000n, at: T + 3_600 })).toBe(false) // again: still not paused
    expect(await recordRevert(sql, { account: C, txHash: '0x04', gasUsed: 2_900_000n, gasLimit: 3_000_000n, at: T, exempt: true })).toBe(false) // a test wallet
    expect([...(await pausedAccounts(sql, T + 3_700))].sort()).toEqual([A])
    expect(await pausedAccounts(sql, T + 8 * 86_400)).toEqual(new Set()) // a week later: running again
    expect(await pausedUntil(sql, A, T + 10)).toMatchObject({ until: T + 7 * 86_400, reason: 'a buy used all its gas and failed' })
    const [b] = await sql<{ strikes: number }[]>`select strikes from rec_quarantine where account = ${B}`
    expect(b.strikes).toBe(2) // counted, for the logs
    await sql.end()
  })
})

