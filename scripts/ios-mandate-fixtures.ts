/**
 * Writes the fixture the iOS app's Feed rule engine (ios/InphinityKit/Sources/InphinityKit/Mandate.swift) is tested
 * against: `allocate`, `propose`, `indexName` and `firstBuyFor` from src/lib/mandate.ts, run on fixed baskets, rules
 * and tagged stories. No network, no wallet.
 *   bun scripts/ios-mandate-fixtures.ts
 */
import { writeFileSync } from 'node:fs'
import { allocate, DEFAULT_MANDATE, firstBuyFor, indexName, propose, type Basket, type Mandate, type Signal } from '../src/lib/mandate'

const OUT = new URL('../ios/InphinityKit/Tests/InphinityKitTests/Fixtures/mandate-web.json', import.meta.url)

const baskets: Basket[] = [
  { address: '0x0bf9b1d2de9215d8777aa87fc4071079f0f87129', symbol: 'COMPUTE', name: 'Compute Buildout', weights: { NVDAc: 3000, MUc: 2000, SNDKc: 2000, MSFTc: 1500, GOOGLc: 1500 } },
  { address: '0x4a2f6e708868d503fd6401c24dd13bb44136591f', symbol: 'MAG7', name: 'MAG7', weights: { AAPLc: 1429, MSFTc: 1429, GOOGLc: 1429, AMZNc: 1429, NVDAc: 1428, METAc: 1428, TSLAc: 1428 } },
  { address: '0xfb6c6bad1ab0c4a14ac7b86593c3f099b615df41', symbol: 'SPACE', name: 'Space & AI', weights: { SPCXc: 4000, TSLAc: 2000, NVDAc: 2000, GOOGLc: 2000 } },
  { address: '0x290eea2815a04e991a6e4b6da0f46ef847701fa9', symbol: '3M', name: 'MMM', weights: { METAc: 3334, MSTRc: 3333, MUc: 3333 } },
  { address: '0x1111111111111111111111111111111111111111', symbol: 'MEMX', name: 'Memory Max', weights: { MUc: 6000, SNDKc: 4000 } },
]
const rules: Record<string, Mandate> = {
  default: DEFAULT_MANDATE,
  wide: { interests: ['ai-chips', 'memory', 'ai-software', 'robotics', 'space', 'bitcoin', 'big-tech'], exclude: [], maxWeightBps: 5000, amountUsd: 100 },
  tight: { interests: ['memory', 'ai-software', 'big-tech'], exclude: ['TSLAc', 'NVDAc'], maxWeightBps: 2000, amountUsd: 25 },
}
const stories: Record<string, { signal: Signal; topic?: string }> = {
  memory: { signal: { themes: { memory: 0.92, 'ai-chips': 0.71 }, stocks: { MUc: 0.95, SNDKc: 0.81 } }, topic: 'AI Memory Demand' },
  memoryNoTopic: { signal: { themes: { memory: 0.9 }, stocks: { MUc: 0.93, SNDKc: 0.77, NVDAc: 0.31 } } },
  googleOnly: { signal: { themes: { 'ai-software': 0.88, 'big-tech': 0.65 }, stocks: { GOOGLc: 0.97 } } },
  googleApple: { signal: { themes: { 'ai-software': 0.83 }, stocks: { GOOGLc: 0.94, AAPLc: 0.72 } }, topic: 'Gemini on Mac' },
  teslaOnly: { signal: { themes: { robotics: 0.9 }, stocks: { TSLAc: 0.96 } } },
  teslaNvda: { signal: { themes: { robotics: 0.86 }, stocks: { TSLAc: 0.91, NVDAc: 0.74 } } },
  noStock: { signal: { themes: { robotics: 0.77 }, stocks: { TSLAc: 0.2 } } },
  offInterest: { signal: { themes: { bitcoin: 0.95, space: 0.4 }, stocks: { MSTRc: 0.99 } } },
  broad: { signal: { themes: { 'big-tech': 0.9, 'ai-software': 0.7 }, stocks: { AAPLc: 0.9, MSFTc: 0.85, GOOGLc: 0.8, AMZNc: 0.75, METAc: 0.7, PLTRc: 0.6 } }, topic: 'Cloud spending!!' },
}

const out = (p: ReturnType<typeof propose>) => {
  switch (p.kind) {
    case 'buy': return { kind: p.kind, theme: p.theme, index: p.index.symbol, overlapBps: p.overlapBps, skipped: p.skipped.map((s) => s.index.symbol) }
    case 'create': return { kind: p.kind, theme: p.theme, weights: p.weights, name: p.name, symbol: p.symbol }
    case 'blocked': return { kind: p.kind, theme: p.theme, title: p.title, reason: p.reason, fixes: p.fixes.map((f) => ({ label: f.label, maxWeightBps: f.patch.maxWeightBps ?? null, exclude: f.patch.exclude ?? null })) }
    case 'no-exposure': return { kind: p.kind, theme: p.theme, related: p.related }
    case 'off-interest': return { kind: p.kind, best: p.best?.theme ?? null }
    default: return { kind: p.kind }
  }
}

const proposals = []
for (const [r, m] of Object.entries(rules)) for (const [s, st] of Object.entries(stories)) {
  proposals.push({ rules: r, story: s, result: out(propose(st.signal, m, baskets, { topic: st.topic })) })
}
const allocations = [
  [{ MUc: 0.95, SNDKc: 0.81 }, 3000], [{ MUc: 0.95, SNDKc: 0.81, NVDAc: 0.6 }, 4000], [{ AAPLc: 0.9, MSFTc: 0.85, GOOGLc: 0.8, AMZNc: 0.75 }, 3000],
  [{ AAPLc: 0.9, MSFTc: 0.85, GOOGLc: 0.8, AMZNc: 0.75, METAc: 0.7, PLTRc: 0.6 }, 2000], [{ GOOGLc: 0.94 }, 5000], [{ GOOGLc: 0.94, AAPLc: 0.72 }, 3000],
  [{ A: 0.99, B: 0.5, C: 0.3, D: 0.2, E: 0.1 }, 2500],
].map(([scores, cap]) => ({ scores, cap, result: allocate(scores as Record<string, number>, cap as number) }))
const names = [
  [{ NVDAc: 4000, MUc: 3000, SNDKc: 3000 }, 'ai-chips', undefined], [{ GOOGLc: 5000, AAPLc: 5000 }, 'ai-software', 'Gemini on Mac'],
  [{ PLTRc: 6000, MSFTc: 4000 }, 'ai-software', '  !! '], [{ MSTRc: 10000 }, 'bitcoin', undefined],
].map(([w, t, topic]) => ({ weights: w, theme: t, topic: topic ?? null, result: indexName(w as Record<string, number>, t as never, topic as string | undefined) }))
const firstBuys = [[50, 100], [100, 100], [250, 100], [25, 100]].map(([a, s]) => ({ amount: a, seed: s, result: firstBuyFor(a, s) }))

writeFileSync(OUT, JSON.stringify({ baskets, rules, stories, proposals, allocations, names, firstBuys }, null, 2) + '\n')
console.log(`wrote ${proposals.length} proposals, ${allocations.length} allocations`)
