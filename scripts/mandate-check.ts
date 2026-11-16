/**
 * Checks the mandate rules (src/lib/mandate.ts), then runs every sample story through them against the live
 * stock-only indexes on Base. Read-only: reads Bankr's public API, sends nothing.
 *   bun scripts/mandate-check.ts
 */
import { bankrApi } from '../src/lib/bankr'
import { DEFAULT_MANDATE, allocate, overlapBps, propose, violations, type Basket, type Mandate } from '../src/lib/mandate'
import { SAMPLE_NEWS } from '../src/lib/news'

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const sum = (w: Record<string, number>) => Object.values(w).reduce((s, v) => s + v, 0)

// allocate: sums to 100%, respects the cap, refuses instead of bending it.
const a = allocate({ PLTRc: 0.91, MSFTc: 0.62, GOOGLc: 0.56, METAc: 0.52 }, 3000)
check(a.ok && sum(a.weights) === 10_000 && Object.values(a.weights).every((v) => v <= 3000 && v >= 100), 'allocate: 4 names under a 30% cap sum to 100%, each 1–30%')
check(a.ok && a.weights.PLTRc === 3000, 'allocate: the most relevant name is pinned at the cap')
const r = allocate({ NVDAc: 0.71, AMZNc: 0.55, GOOGLc: 0.52 }, 3000)
check(!r.ok && r.code === 'cap' && r.needBps === 3400, 'allocate: 3 names cannot reach 100% at 30% each; needs a 34% cap')
const one = allocate({ SPCXc: 0.95 }, 10_000)
check(!one.ok && one.code === 'too-few', 'allocate: one name is refused (an index needs two)')
for (let i = 0; i < 2000; i++) {
  const n = 2 + Math.floor(Math.random() * 19)
  const scores = Object.fromEntries(Array.from({ length: n }, (_, k) => [`S${k}`, 0.05 + Math.random()]))
  const cap = Math.max(Math.ceil(10_000 / n / 100) * 100, 100 * (1 + Math.floor(Math.random() * 60)))
  const x = allocate(scores, cap)
  if (!x.ok || sum(x.weights) !== 10_000 || Object.values(x.weights).some((v) => v > cap || v < 100)) {
    check(false, `allocate: random case n=${n} cap=${cap}`)
    break
  }
  if (i === 1999) check(true, 'allocate: 2000 random baskets all sum to 100% within cap and floor')
}

// overlap and violations.
check(overlapBps({ A: 6000, B: 4000 }, { A: 3000, B: 5000, C: 2000 }) === 7000, 'overlap: sum of the smaller weights')
const space: Basket = { address: '0x0', symbol: 'SPACE', name: 'Space', weights: { SPCXc: 4000, TSLAc: 2000, NVDAc: 2000, GOOGLc: 2000 } }
check(violations(space, DEFAULT_MANDATE).length === 2, 'violations: SPACE breaks the default rules twice (holds TSLA, 40% in SPCX)')

// Sample stories against the live indexes.
const list = await bankrApi.listIndexes({ kind: 'stocks' })
const baskets: Basket[] = await Promise.all(list.filter((i) => i.kind === 'stocks').map(async (i) => {
  const d = await bankrApi.getIndex(i.address)
  return { address: d.address, symbol: d.symbol, name: d.name, weights: Object.fromEntries(d.components.map((c) => [c.symbol, c.targetBps])) }
}))
console.log(`\nLive stock indexes: ${baskets.map((b) => b.symbol).join(', ')}`)

const show = (m: Mandate, label: string) => {
  console.log(`\n${label}`)
  for (const s of SAMPLE_NEWS) {
    const p = propose(s.signal, m, baskets)
    const line = p.kind === 'buy' ? `buy ${p.index.symbol} (overlap ${p.overlapBps / 100}%)`
      : p.kind === 'create' ? `create ${Object.entries(p.weights).map(([k, v]) => `${k} ${v / 100}%`).join(' / ')}`
      : p.kind === 'blocked' ? `REFUSE: ${p.reason} Fixes: ${p.fixes.map((f) => f.label).join('; ') || 'none'}`
      : p.kind
    console.log(`  ${s.id.padEnd(24)} ${line}`)
    if ('skipped' in p) for (const k of p.skipped) console.log(`  ${''.padEnd(24)} not offered: ${k.index.symbol} (${k.overlapBps / 100}%) ${k.reasons.join('; ')}`)
    if (p.kind === 'create') {
      check(sum(p.weights) === 10_000 && Object.values(p.weights).every((v) => v <= m.maxWeightBps), `  ${s.id}: proposal sums to 100% within the cap`)
      check(Object.keys(p.weights).every((k) => !m.exclude.includes(k)), `  ${s.id}: proposal holds no excluded stock`)
    }
    if (p.kind === 'buy') check(violations(p.index, m).length === 0, `  ${s.id}: offered index ${p.index.symbol} complies with the rules`)
  }
}
show(DEFAULT_MANDATE, 'Default rules (memory, AI software, robotics; never TSLA; max 30% each):')
show({ ...DEFAULT_MANDATE, interests: [...DEFAULT_MANDATE.interests, 'space'], maxWeightBps: 3400 }, 'After "Raise the cap to 34%" and following Space:')
show({ ...DEFAULT_MANDATE, exclude: [] }, 'After "Allow TSLA":')

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
