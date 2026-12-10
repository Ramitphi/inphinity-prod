/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import postgres from 'postgres'
import { encodeAbiParameters, encodeEventTopics, pad, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { migrate } from './db'
import { history, parseBought, recordAttempts, recordTx } from './recurring-log'

const RB = '0x00000000000000000000000000000000000c0de1' as Address
const WALLET = '0x00000000000000000000000000000000000a11ce' as Address
const MAG7 = '0x4a2f6e708868d503fd6401c24dd13bb44136591f' as Address
const PERM: Hex = `0x${'ab'.repeat(32)}`
const abi = parseAbi(['event RecurringBought(address indexed account, address indexed index, uint256 indexed planId, bytes32 permissionHash, uint256 usdcIn, uint256 sharesOut)'])

function boughtLog(planId: bigint, permissionHash: Hex = pad('0x0'), from: Address = RB, logIndex = 3) {
  return {
    address: from, logIndex, blockNumber: 100n, transactionHash: `0x${'11'.repeat(32)}` as const,
    topics: encodeEventTopics({ abi, eventName: 'RecurringBought', args: { account: WALLET, index: MAG7, planId } }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }, { type: 'uint256' }], [permissionHash, 25_000_000n, 12_690_000_000_000_000_000n]),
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
    await recordAttempts(sql, [{ key: 'plan:7', account: WALLET, periodStart: 1_799_990_000, reason: 'NavUnavailable' }], 1_799_990_100)
    await recordAttempts(sql, [{ key: 'plan:7', account: WALLET, periodStart: 1_799_990_000, reason: 'NavUnavailable again' }], 1_799_991_000)
    await recordAttempts(sql, [{ key: 'plan:8', account: '0x0000000000000000000000000000000000000bad', periodStart: 1, reason: 'x' }], 2)
    const h = await history(sql, WALLET)
    expect(h.buys).toEqual([{ key: 'plan:7', txHash: `0x${'11'.repeat(32)}`, index: MAG7, usdcRaw: '25000000', sharesRaw: '12690000000000000000', at: 1_800_000_000 }])
    expect(h.attempts).toEqual([{ key: 'plan:7', periodStart: 1_799_990_000, tries: 2, reason: 'NavUnavailable again', at: 1_799_991_000 }])
    await sql.end()
  })
})
