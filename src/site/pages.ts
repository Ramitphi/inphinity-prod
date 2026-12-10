/**
 * Every page of the marketing site, in every language (DECISIONS §51, §52). The build, the dev server, the sitemap,
 * llms.txt and the tests all read from here.
 */
import * as en from './content.js'
import * as es from './content.es.js'
import * as id from './content.id.js'
import * as ptBR from './content.pt-br.js'
import { LANGS, type Lang, type PageKey } from './i18n.js'
import type { SitePage } from './content.js'

type LangPages = { LANDING: SitePage; LEARN_HUB: SitePage; LEARN_PAGES: SitePage[]; PAGES: SitePage[] }

export const BY_LANG: Record<Lang, LangPages> = { en, es, 'pt-BR': ptBR, id }

/** All pages: English first, then each translation. */
export const ALL_PAGES: SitePage[] = LANGS.flatMap((l) => BY_LANG[l].PAGES)

/** The guides of one language, in order: the footer and the hub list them. */
export const guidesOf = (lang: Lang) => BY_LANG[lang].LEARN_PAGES

/** One page in a language, if it exists. */
export const pageOf = (lang: Lang, key: PageKey | 'market') => BY_LANG[lang].PAGES.find((p) => p.key === key)

/** The same page in every language that has it, for hreflang links and the language switcher. */
export const alternatesOf = (p: SitePage) => LANGS.map((l) => pageOf(l, p.key)).filter((x): x is SitePage => !!x)

export const pageAt = (path: string) => ALL_PAGES.find((p) => p.path === path)
