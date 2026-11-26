/**
 * News cards: the story format, sample stories for the Feed mock-up, and the request and response shapes for
 * tagging a story with a Bankr LLM Gateway decision model (POST https://llm.bankr.bot/v1/systemone).
 * Docs: https://docs.bankr.bot/docs/llm-gateway/decision-models.md
 *
 * The gateway key (`bk_…`, LLM Gateway permission only) is read from the server's environment as `BANKR_LLM_KEY`
 * (api/feed.ts on Vercel, scripts/news-tag.ts locally). It must never be a VITE_ variable: those ship in the browser
 * bundle.
 *
 * No browser-only code here, so scripts can import it too.
 */
import { THEMES, THEME_IDS, UNIVERSE, type Signal, type ThemeId } from './mandate.js'
import { LLM_BASE, type CallMetric } from './gateway.js'

export type NewsItem = {
  id: string
  /** True for the made-up stories below; the Feed stamps them SAMPLE. */
  sample: boolean
  headline: string
  /** 2–4 words naming what the story is about ("Gemini Voice Features"); names a proposed index. Real stories only. */
  topic?: string
  /** At most 60 words. */
  summary: string
  source: { name: string; url?: string; kind?: 'sec' | 'newsroom' | 'sample' }
  publishedAt: string
  /** When the ingest job stored the story (real stories only). */
  ingestedAt?: string
  /** Bankr symbol of the filer or newsroom owner (real stories only). */
  symbol?: string
  /** Statements supported by the source: `quote` is the source's own words, `cite` its URL. */
  facts: { text: string; cite?: string; quote?: string }[]
  /** Interpretation: Inphinity's, labelled as opinion, never the issuer's. */
  opinions: string[]
  signal: Signal
  /** Who produced `signal`: hand-written for the samples, or the decision model. */
  taggedBy?: 'sample' | 'model'
  /** TAG_VERSION of the questions that produced `signal` (real stories; missing means 1). */
  tagVersion?: number
}

const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const SAMPLE_SOURCE = { name: 'not real news', kind: 'sample' as const }

/**
 * Illustrative stories for the mock-up. They are not real news: the headlines, figures and quotes are invented to
 * show each kind of card. Their signals are what a decision model would return for them.
 */
export const SAMPLE_NEWS: NewsItem[] = [
  {
    id: 'sample-memory', sample: true, source: SAMPLE_SOURCE, publishedAt: minsAgo(14),
    headline: 'Memory makers say AI-server demand is running ahead of supply',
    summary: 'In this sample story, two memory makers tell investors that orders for high-bandwidth memory used in AI servers exceed what their factories can produce next year, and that they are shifting capacity away from phone and PC chips. Server makers are said to be signing longer supply contracts to secure parts.',
    facts: [{ text: 'Orders for AI-server memory exceed planned output for next year (sample statement).' }],
    opinions: ['Supports memory makers’ pricing; NVIDIA is affected through its supply chain, not its own demand.'],
    signal: { themes: { memory: 0.96, 'ai-chips': 0.88 }, stocks: { MUc: 0.95, SNDKc: 0.82, NVDAc: 0.56 } },
  },
  {
    id: 'sample-ai-software', sample: true, source: SAMPLE_SOURCE, publishedAt: minsAgo(41),
    headline: 'Governments widen contracts for AI data-analysis software',
    summary: 'In this sample story, several governments extend contracts for AI software that analyses large data sets, with cloud providers hosting the work. The awards favour vendors whose tools already run inside government clouds, and buyers say they plan to add AI assistants for analysts next year.',
    facts: [{ text: 'Several governments extended AI data-analysis contracts (sample statement).' }],
    opinions: ['Most direct for Palantir; Microsoft and Alphabet gain through cloud hosting; Meta only through open models.'],
    signal: { themes: { 'ai-software': 0.93, 'big-tech': 0.41 }, stocks: { PLTRc: 0.91, MSFTc: 0.62, GOOGLc: 0.56, METAc: 0.52 } },
  },
  {
    id: 'sample-robotics', sample: true, source: SAMPLE_SOURCE, publishedAt: minsAgo(78),
    headline: 'Humanoid-robot programmes move from demos to factory pilot lines',
    summary: 'In this sample story, a carmaker says its humanoid robots have started work on a pilot line, a chipmaker reports more robotics developers using its simulation platform, and an online retailer adds more robots to its warehouses. None gives revenue figures for robots yet.',
    facts: [{ text: 'Humanoid robots started work on a pilot line (sample statement).' }],
    opinions: ['Tesla is the most direct link; NVIDIA, Amazon and Alphabet are indirect. No listed pure play is available on Base.'],
    signal: { themes: { robotics: 0.94, 'ai-chips': 0.4 }, stocks: { TSLAc: 0.9, NVDAc: 0.71, AMZNc: 0.55, GOOGLc: 0.52 } },
  },
  {
    id: 'sample-private-robotics', sample: true, source: SAMPLE_SOURCE, publishedAt: minsAgo(122),
    headline: 'A private humanoid-robot start-up raises a large funding round',
    summary: 'In this sample story, a privately held robotics start-up raises new funding to build humanoid robots for logistics. Its investors are venture funds; none of the listed companies whose tokenized stocks trade on Base is named as an investor, customer or supplier.',
    facts: [{ text: 'A private robotics start-up raised a funding round (sample statement).' }],
    opinions: ['Interesting for the theme, but there is no listed stock on Base to act on.'],
    signal: { themes: { robotics: 0.9 }, stocks: {} },
  },
  {
    id: 'sample-space', sample: true, source: SAMPLE_SOURCE, publishedAt: minsAgo(185),
    headline: 'Reusable-rocket launch cadence reaches a new monthly high',
    summary: 'In this sample story, a rocket company completes more launches in one month than ever before, most of them for its own satellite network. A cloud provider that partners on satellite ground stations is mentioned as a customer.',
    facts: [{ text: 'A launch company set a monthly launch record (sample statement).' }],
    opinions: ['SpaceX is the direct link; Alphabet only through a cloud partnership.'],
    signal: { themes: { space: 0.97 }, stocks: { SPCXc: 0.95, GOOGLc: 0.5 } },
  },
]

// ── Tagging with a Bankr decision model ──────────────────────────────────────────────────────────────────────────
export const DECISION_URL = `${LLM_BASE}/v1/systemone`
export const DECISION_MODEL = 'gemini-decision-1'

type Question = { type: 'noul'; instructions: string }

/**
 * Version of the tagging questions. Bump it when they change: the ingest job re-tags stored stories from older
 * versions. v2 (17 Nov): every company is named with its ticker, and Strategy is spelled out, after v1 gave MSTRc
 * 0.74–0.97 on nearly every story (the model read "Strategy" as an ordinary word).
 */
export const TAG_VERSION = 2

/** Companies whose plain name is also an ordinary word, spelled out so the model can't read them as one. */
export const STOCK_HINTS: Record<string, string> = {
  MSTRc: 'Strategy Inc. (ticker MSTR, formerly MicroStrategy: the software company that holds bitcoin as a treasury asset), not the word "strategy"',
}

/** How the stock question names a company: its hint, or its name and ticker. */
export const stockLabel = (s: { symbol: string; name: string }) => STOCK_HINTS[s.symbol] ?? `${s.name} (ticker ${s.symbol.replace(/c$/, '')})`

/**
 * One SystemOne request per story: a yes/no question for every theme and for every stock in the universe (the live
 * Bankr list when the caller has it, else UNIVERSE).
 */
export function decisionRequest(story: Pick<NewsItem, 'headline' | 'summary'>, universe: { symbol: string; name: string }[] = UNIVERSE) {
  const questions: Record<string, Question> = {}
  for (const t of THEME_IDS) {
    questions[`theme_${t}`] = { type: 'noul', instructions: `Is this news story mainly about ${THEMES[t].label}?` }
  }
  for (const s of universe) {
    questions[`stock_${s.symbol}`] = {
      type: 'noul',
      instructions: `Does this story directly concern the company ${stockLabel(s)}: its products, customers, suppliers or results? Answer yes only if the story names this company or its products; answer no otherwise.`,
    }
  }
  return { model: DECISION_MODEL, state: `Headline: ${story.headline}\n\n${story.summary}`, questions }
}

export type DecisionResponse = { answers: Record<string, { type: string; noul?: number }>; usage?: { input_tokens?: number; output_tokens?: number } }

/** Maps the decision model's answers back to a Signal (probabilities by theme and by Bankr symbol). */
export function toSignal(res: DecisionResponse): Signal {
  const themes: Partial<Record<ThemeId, number>> = {}
  const stocks: Record<string, number> = {}
  for (const [k, a] of Object.entries(res.answers)) {
    if (typeof a.noul !== 'number') continue
    if (k.startsWith('theme_')) themes[k.slice(6) as ThemeId] = a.noul
    else if (k.startsWith('stock_')) stocks[k.slice(6)] = a.noul
  }
  return { themes, stocks }
}

/** Tags one story with the decision model. Throws on any HTTP or network error; the caller decides the fallback. */
export async function tagStory(story: Pick<NewsItem, 'headline' | 'summary'>, key: string, signal?: AbortSignal): Promise<Signal> {
  return (await tagStoryMetered(story, key, { signal })).signal
}

/** Like tagStory, plus the call's latency and token usage for evals. */
export async function tagStoryMetered(
  story: Pick<NewsItem, 'headline' | 'summary'>, key: string,
  opts: { signal?: AbortSignal; universe?: { symbol: string; name: string }[]; fetcher?: typeof fetch } = {},
): Promise<{ signal: Signal; metric: CallMetric }> {
  const t0 = Date.now()
  const res = await (opts.fetcher ?? fetch)(DECISION_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key },
    body: JSON.stringify(decisionRequest(story, opts.universe)),
    signal: opts.signal,
  })
  if (!res.ok) throw new Error(`Bankr LLM Gateway HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const json = (await res.json()) as DecisionResponse
  return {
    signal: toSignal(json),
    metric: { model: DECISION_MODEL, endpoint: '/v1/systemone', latencyMs: Date.now() - t0, inputTokens: json.usage?.input_tokens, outputTokens: json.usage?.output_tokens, ok: true },
  }
}
