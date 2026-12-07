import { describe, expect, test } from 'bun:test'
import { oneDollarHostname } from './onedollarstats'

describe('oneDollarHostname (DECISIONS §48 update)', () => {
  test('production reports as inphinity.trade, from www or the apex', () => {
    expect(oneDollarHostname('www.inphinity.trade')).toBe('inphinity.trade')
    expect(oneDollarHostname('inphinity.trade')).toBe('inphinity.trade')
  })
  test('staging, previews and anything else keep their own hostname', () => {
    expect(oneDollarHostname('base.inphinity.trade')).toBeUndefined()
    expect(oneDollarHostname('inphinity-prod-git-x.vercel.app')).toBeUndefined()
    expect(oneDollarHostname('localhost')).toBeUndefined()
  })
})
