/**
 * Dry run of the Feed's ingest job against the real sources (SEC EDGAR, company newsrooms, the Bankr API) with the
 * Bankr LLM Gateway mocked, and an in-memory store. Nothing is written anywhere and no model is called.
 *
 *   SEC_CONTACT="Your Name you@example.com" bun scripts/feed-ingest-dry.ts
 *
 * The mock tagger marks a theme or stock likely when its words appear in the text; the mock summariser quotes the
 * source's first sentence, so the quote check passes. Use it to see what the parsers and dedupe do with live data.
 */
import { runIngest, type MetricsDoc, type StoriesDoc } from '../src/lib/ingest.ts'
import { aggregate } from '../src/lib/metrics.ts'
import { memoryStore, KEYS } from '../src/lib/store.ts'
import { THEMES } from '../src/lib/mandate.ts'

if (!process.env.SEC_CONTACT) {
  console.error('Set SEC_CONTACT (a name and email for SEC’s User-Agent rule).')
  process.exit(1)
}

const THEME_WORDS: Record<string, RegExp> = {
  'ai-chips': /\b(gpu|chip|semiconductor|accelerat|data center|blackwell|rubin)/i,
  memory: /\b(memory|dram|hbm|nand|flash|storage)\b/i,
  'ai-software': /\b(ai|artificial intelligence|copilot|gemini|llama|model|agent|software)\b/i,
  robotics: /\b(robot|humanoid|autonomous|optimus)/i,
  space: /\b(launch|rocket|satellite|starship|starlink|orbit)/i,
  bitcoin: /\b(bitcoin|btc)\b/i,
  'big-tech': /\b(apple|amazon|alphabet|google|meta|microsoft|nvidia|tesla)\b/i,
}

const realFetch = globalThis.fetch
let llmCalls = 0
const mocked = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (!url.startsWith('https://llm.bankr.bot/')) return realFetch(input, init)
  llmCalls++
  if (url.endsWith('/v1/models')) {
    return Response.json({ data: [
      { id: 'gemini-decision-1', pricing: { input: 0.1, output: 0, unit: 'million_tokens' } },
      { id: 'claude-haiku-5.5', pricing: { input: 1, output: 5, unit: 'million_tokens' } },
    ] })
  }
  const body = JSON.parse(init?.body as string) as Record<string, unknown>
  if (url.endsWith('/v1/systemone')) {
    const state = String(body.state)
    const answers: Record<string, { type: string; noul: number }> = {}
    for (const k of Object.keys(body.questions as object)) {
      if (k.startsWith('theme_')) answers[k] = { type: 'noul', noul: THEME_WORDS[k.slice(6)]?.test(state) ? 0.8 : 0.1 }
      else {
        const q = (body.questions as Record<string, { instructions: string }>)[k].instructions
        const name = q.match(/the company (.+?) \(/)?.[1] ?? '@@'
        answers[k] = { type: 'noul', noul: state.toLowerCase().includes(name.toLowerCase()) ? 0.9 : 0.05 }
      }
    }
    return Response.json({ answers, usage: { input_tokens: Math.ceil(state.length / 4) + 600, output_tokens: 0 } })
  }
  const content = (body.messages as { content: string }[])[0].content
  if (String(body.system).startsWith('Reply with only')) return Response.json({ content: [{ type: 'text', text: 'Mock Topic' }], usage: { input_tokens: 150, output_tokens: 4 } })
  const src = content.split('<source>\n')[1]?.split('\n</source>')[0] ?? ''
  const first = src.split(/(?<=[.!?])\s/)[0]?.split(/\s+/).slice(0, 25).join(' ') ?? ''
  const title = content.match(/^Title: (.*)$/m)?.[1] ?? ''
  const reply = { headline: title.slice(0, 100), summary: `Mock summary: ${first}`, facts: [{ text: 'Mock fact.', quote: first }], opinions: ['Mock opinion.'] }
  return Response.json({ content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: Math.ceil(content.length / 4), output_tokens: 150 } })
}) as typeof fetch

const store = memoryStore()
const env = { BANKR_LLM_KEY: 'bk_dry_run_not_a_key', SEC_CONTACT: process.env.SEC_CONTACT }
const t0 = Date.now()
const run = await runIngest({ store, env, fetch: mocked })
console.log(`run 1: ${((Date.now() - t0) / 1000).toFixed(1)} s, ${llmCalls} mocked gateway calls`)
console.log(JSON.stringify(run, null, 2))
const stories = (store.data[KEYS.stories] as StoriesDoc).items
// FEED_OUT=path writes an /api/feed response with these stories (for a Playwright check of the cards).
if (process.env.FEED_OUT) {
  await Bun.write(process.env.FEED_OUT, JSON.stringify({ items: stories, tagger: 'model', source: 'ingest', updatedAt: run.at, lastRunAt: run.at, lastRunErrors: run.errors.length, failingSince: run.errors.length ? run.at : null, generatedAt: new Date().toISOString() }))
  console.log(`wrote ${process.env.FEED_OUT}`)
}
for (const s of stories) {
  const top = Object.entries(s.signal.themes).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0]
  console.log(`- [${s.source.name}] ${s.publishedAt.slice(0, 16)} ${s.headline}\n    ${s.source.url}\n    top theme ${top ? `${THEMES[top[0] as keyof typeof THEMES].label} ${top[1]}` : '—'} · facts ${s.facts.length}`)
}

// A second run right after must find nothing new (everything is already seen).
const run2 = await runIngest({ store, env, fetch: mocked })
console.log(`run 2: candidates ${run2.candidates}, already seen ${run2.alreadySeen}, outcomes ${JSON.stringify(run2.outcomes)}`)
console.log(JSON.stringify(aggregate(store.data[KEYS.metrics] as MetricsDoc, new Date()), null, 2))
