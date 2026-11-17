/**
 * Tags the sample stories with a Bankr LLM Gateway decision model and compares the result with the hand-written
 * signals the Feed mock-up uses.
 *   bun scripts/news-tag.ts            dry run: prints the request for the first story, sends nothing
 *   BANKR_LLM_KEY=bk_… bun scripts/news-tag.ts   calls https://llm.bankr.bot/v1/systemone (spends LLM credits)
 *
 * Use a key with only the LLM Gateway permission (bankr.bot/api-keys) and a daily spend budget. Never commit it,
 * and never expose it as a VITE_ variable.
 */
import { DECISION_URL, SAMPLE_NEWS, decisionRequest, tagStory } from '../src/lib/news'

const key = process.env.BANKR_LLM_KEY
if (!key) {
  console.log('Dry run (set BANKR_LLM_KEY to send). Request for the first story:\n')
  console.log(`POST ${DECISION_URL}`)
  console.log(JSON.stringify(decisionRequest(SAMPLE_NEWS[0]), null, 2))
  console.log(`\n${SAMPLE_NEWS.length} stories × ${Object.keys(decisionRequest(SAMPLE_NEWS[0]).questions).length} questions each`)
  process.exit(0)
}

const fmt = (r: Record<string, number | undefined>) =>
  Object.entries(r).filter(([, v]) => (v ?? 0) >= 0.5).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([k, v]) => `${k} ${v!.toFixed(2)}`).join(', ') || '—'

for (const story of SAMPLE_NEWS) {
  let signal
  try { signal = await tagStory(story, key) } catch (e) { console.error(`${story.id}: ${e instanceof Error ? e.message : String(e)}`); process.exit(1) }
  console.log(`\n${story.id}`)
  console.log(`  model   themes: ${fmt(signal.themes)} | stocks: ${fmt(signal.stocks)}`)
  console.log(`  sample  themes: ${fmt(story.signal.themes)} | stocks: ${fmt(story.signal.stocks)}`)
}
