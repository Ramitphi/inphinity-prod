/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { fillDays, sharePct, toCsv } from './analytics-data'

describe('analytics data', () => {
  test('fillDays gives the last N UTC days, oldest first, zero-filled', () => {
    const today = new Date('2026-11-30T05:00:00Z')
    const out = fillDays([{ day: '2026-11-29', inphinityTrades: 3, inphinityVolumeUsd: 12.5, inphinityWallets: 2, allTrades: 9, allVolumeUsd: 40 }], 3, today)
    expect(out.map((d) => d.day)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30'])
    expect(out[1].inphinityTrades).toBe(3)
    expect(out[0]).toEqual({ day: '2026-11-28', inphinityTrades: 0, inphinityVolumeUsd: 0, inphinityWallets: 0, allTrades: 0, allVolumeUsd: 0 })
  })
  test('sharePct', () => {
    expect(sharePct(25, 100)).toBe(25)
    expect(sharePct(0, 0)).toBeNull()
  })
  test('toCsv quotes only what needs it', () => {
    expect(toCsv(['day', 'note'], [['2026-11-29', 'a, b'], ['2026-11-30', 'say "hi"']])).toBe('day,note\n2026-11-29,"a, b"\n2026-11-30,"say ""hi"""\n')
  })
})
