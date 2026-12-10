/**
 * The marketing site's languages (DECISIONS §52): English at the root, Spanish under /es, Brazilian Portuguese
 * under /pt-br and Indonesian under /id, each with its own URLs (translated slugs) so each ranks in its own language's search. Every page has a
 * `key` shared by its translations; `<link rel="alternate" hreflang>` ties them together. The app itself stays in
 * English for now.
 */

export type Lang = 'en' | 'es' | 'pt-BR' | 'id'
export const LANGS: Lang[] = ['en', 'es', 'pt-BR', 'id']

/** Pages that exist in every language. */
export type PageKey = 'landing' | 'learn' | 'what-is' | 'tokenized' | 'buy' | 'create' | 'redeem' | 'vs-etfs' | 'mag7'

/**
 * Per language: where its pages live, and its codes. `stocks` and `indexes` are the server-rendered pages for each
 * tokenized stock and each stock index (DECISIONS §53), kept apart from the app's own /stocks, /indexes and /index/0x….
 */
export const LOCALE: Record<Lang, { home: string; learn: string; stocks: string; indexes: string; htmlLang: string; og: string; name: string; dates: string }> = {
  en: { home: '/', learn: '/learn', stocks: '/tokenized-stocks', indexes: '/stock-indexes', htmlLang: 'en', og: 'en_US', name: 'English', dates: 'en-GB' },
  es: { home: '/es', learn: '/es/aprende', stocks: '/es/acciones-tokenizadas', indexes: '/es/indices-bursatiles', htmlLang: 'es', og: 'es_LA', name: 'Español', dates: 'es' },
  'pt-BR': { home: '/pt-br', learn: '/pt-br/aprenda', stocks: '/pt-br/acoes-tokenizadas', indexes: '/pt-br/indices-de-acoes', htmlLang: 'pt-BR', og: 'pt_BR', name: 'Português', dates: 'pt-BR' },
  id: { home: '/id', learn: '/id/belajar', stocks: '/id/saham-tokenisasi', indexes: '/id/indeks-saham', htmlLang: 'id', og: 'id_ID', name: 'Bahasa Indonesia', dates: 'id' },
}

/**
 * The hreflang codes each language's pages answer for (DECISIONS §52). Brazilian Portuguese also stands for Portuguese
 * in general (`pt`), so speakers in Portugal, Angola and Mozambique are matched to it rather than to English.
 */
export const HREFLANGS: Record<Lang, string[]> = { en: ['en'], es: ['es'], 'pt-BR': ['pt-BR', 'pt'], id: ['id'] }

/** Each guide's slug, per language: lowercase ASCII words joined by hyphens. */
const SLUGS: Record<Exclude<PageKey, 'landing' | 'learn'>, Record<Lang, string>> = {
  'what-is': { en: 'what-is-a-stock-index-token', es: 'que-es-un-token-de-indice-bursatil', 'pt-BR': 'o-que-e-um-token-de-indice-de-acoes', id: 'apa-itu-token-indeks-saham' },
  tokenized: { en: 'tokenized-stocks-on-base', es: 'acciones-tokenizadas-en-base', 'pt-BR': 'acoes-tokenizadas-na-base', id: 'saham-tokenisasi-di-base' },
  buy: { en: 'how-to-buy-a-stock-index-onchain', es: 'como-comprar-un-indice-bursatil-onchain', 'pt-BR': 'como-comprar-um-indice-de-acoes-onchain', id: 'cara-membeli-indeks-saham-onchain' },
  create: { en: 'how-to-create-a-stock-index', es: 'como-crear-un-indice-bursatil', 'pt-BR': 'como-criar-um-indice-de-acoes', id: 'cara-membuat-indeks-saham' },
  redeem: { en: 'redeem-index-tokens', es: 'canjear-tokens-de-indice', 'pt-BR': 'resgatar-tokens-de-indice', id: 'menukarkan-token-indeks' },
  'vs-etfs': { en: 'index-tokens-vs-etfs', es: 'tokens-de-indice-vs-etf', 'pt-BR': 'tokens-de-indice-vs-etfs', id: 'token-indeks-vs-etf' },
  mag7: { en: 'magnificent-7-index-onchain', es: 'indice-siete-magnificas-onchain', 'pt-BR': 'indice-sete-magnificas-onchain', id: 'indeks-magnificent-7-onchain' },
}

/** The URL path of a page in a language: `pathOf('es', 'redeem')` → `/es/aprende/canjear-tokens-de-indice`. */
export function pathOf(lang: Lang, key: PageKey): string {
  if (key === 'landing') return LOCALE[lang].home
  if (key === 'learn') return LOCALE[lang].learn
  return `${LOCALE[lang].learn}/${SLUGS[key][lang]}`
}

/** Every site path, for routing: the dev server and the tests use it. */
export const SITE_PATHS: string[] = LANGS.flatMap((l) => (['landing', 'learn', ...Object.keys(SLUGS)] as PageKey[]).map((k) => pathOf(l, k)))

/** The language of a site path, from its prefix. */
export const langOfPath = (path: string): Lang =>
  LANGS.find((l) => l !== 'en' && (path === LOCALE[l].home || path.startsWith(`${LOCALE[l].home}/`))) ?? 'en'

/** The words around the content: header, footer, breadcrumbs, the closing call to action. */
export type UiText = {
  skip: string
  homeAria: string
  how: string
  learn: string
  openApp: string
  about: string
  product: string
  productLinks: [indexes: string, create: string, portfolio: string, stocks: string, analytics: string]
  allGuides: string
  company: string
  building: string
  faq: string
  disclosures: string
  /** The compliance line on every page (AGENTS.md): non-US, not an offer, no rights, no endorsement, can lose value. */
  legal: string
  languages: string
  keepReading: string
  tryIt: string
  tryText: string
  browse: string
  build: string
  /** Footer links to the stock and index lists (DECISIONS §53). */
  allStocks: string
  allIndexes: string
  /** Under calls to action that open the app, on pages not in English. */
  appNote?: string
  updated: string
  minRead: string
  ogAlt: string
  guide: string
}

export const UI: Record<Lang, UiText> = {
  en: {
    skip: 'Skip to content', homeAria: 'Inphinity, home', how: 'How it works', learn: 'Learn', openApp: 'Open app',
    about: 'Build, buy and redeem index tokens of tokenized stocks on Base, from your own wallet.',
    product: 'Product', productLinks: ['Indexes', 'Create an index', 'Portfolio', 'Stocks', 'Analytics'],
    allGuides: 'All guides', allStocks: 'Tokenized stocks', allIndexes: 'Stock indexes', company: 'Inphinity', building: 'What we are building', faq: 'FAQ', disclosures: 'Disclosures',
    legal: 'Not available to US persons · Not an offer or advice · Index tokens give no rights in the listed companies · Not affiliated with or endorsed by Coinbase, Base, Bankr or the companies · Tokenized stocks and index tokens can lose value.',
    languages: 'Language', keepReading: 'Keep reading', tryIt: 'Try it',
    tryText: 'Browse live stock indexes on Base, or build your own in one transaction.',
    browse: 'Browse indexes', build: 'Build an index', updated: 'Updated', minRead: 'min read',
    ogAlt: 'Inphinity: build your own index of tokenized stocks on Base', guide: 'Guide',
  },
  es: {
    skip: 'Ir al contenido', homeAria: 'Inphinity, inicio', how: 'Cómo funciona', learn: 'Aprende', openApp: 'Abrir app',
    about: 'Crea, compra y canjea tokens de índice de acciones tokenizadas en Base, desde tu propia billetera.',
    product: 'Producto', productLinks: ['Índices', 'Crear un índice', 'Portafolio', 'Acciones', 'Analítica'],
    allGuides: 'Todas las guías', allStocks: 'Acciones tokenizadas', allIndexes: 'Índices bursátiles', company: 'Inphinity', building: 'Qué estamos construyendo', faq: 'Preguntas frecuentes', disclosures: 'Avisos legales',
    legal: 'No disponible para personas estadounidenses · No es una oferta ni asesoramiento · Los tokens de índice no otorgan derechos sobre las empresas listadas · Sin afiliación ni respaldo de Coinbase, Base, Bankr ni las empresas · Las acciones tokenizadas y los tokens de índice pueden perder valor.',
    languages: 'Idioma', keepReading: 'Sigue leyendo', tryIt: 'Pruébalo',
    tryText: 'Explora índices bursátiles en vivo en Base, o crea el tuyo en una sola transacción.',
    browse: 'Ver índices', build: 'Crear un índice', appNote: 'La app está en inglés por ahora.',
    updated: 'Actualizado', minRead: 'min de lectura',
    ogAlt: 'Inphinity: crea tu propio índice de acciones tokenizadas en Base', guide: 'Guía',
  },
  'pt-BR': {
    skip: 'Pular para o conteúdo', homeAria: 'Inphinity, início', how: 'Como funciona', learn: 'Aprenda', openApp: 'Abrir app',
    about: 'Crie, compre e resgate tokens de índice de ações tokenizadas na Base, direto da sua carteira.',
    product: 'Produto', productLinks: ['Índices', 'Criar um índice', 'Portfólio', 'Ações', 'Análises'],
    allGuides: 'Todos os guias', allStocks: 'Ações tokenizadas', allIndexes: 'Índices de ações', company: 'Inphinity', building: 'O que estamos construindo', faq: 'Perguntas frequentes', disclosures: 'Avisos legais',
    legal: 'Não disponível para pessoas dos EUA · Não é oferta nem recomendação · Tokens de índice não dão direitos sobre as empresas listadas · Sem afiliação nem endosso da Coinbase, Base, Bankr ou das empresas · Ações tokenizadas e tokens de índice podem perder valor.',
    languages: 'Idioma', keepReading: 'Continue lendo', tryIt: 'Experimente',
    tryText: 'Veja índices de ações ao vivo na Base, ou crie o seu em uma única transação.',
    browse: 'Ver índices', build: 'Criar um índice', appNote: 'O app está em inglês por enquanto.',
    updated: 'Atualizado em', minRead: 'min de leitura',
    ogAlt: 'Inphinity: crie seu próprio índice de ações tokenizadas na Base', guide: 'Guia',
  },
  id: {
    skip: 'Langsung ke konten', homeAria: 'Inphinity, beranda', how: 'Cara kerja', learn: 'Belajar', openApp: 'Buka aplikasi',
    about: 'Buat, beli, dan tukarkan token indeks dari saham tokenisasi di Base, langsung dari dompet Anda sendiri.',
    product: 'Produk', productLinks: ['Indeks', 'Buat indeks', 'Portofolio', 'Saham', 'Analitik'],
    allGuides: 'Semua panduan', allStocks: 'Saham tokenisasi', allIndexes: 'Indeks saham', company: 'Inphinity', building: 'Apa yang kami bangun', faq: 'Tanya jawab', disclosures: 'Pengungkapan',
    legal: 'Tidak tersedia untuk US person (warga atau penduduk AS) · Bukan penawaran atau nasihat · Token indeks tidak memberi hak apa pun atas perusahaan yang tercantum · Tidak berafiliasi dengan atau didukung oleh Coinbase, Base, Bankr, maupun perusahaan-perusahaan tersebut · Saham tokenisasi dan token indeks dapat kehilangan nilai.',
    languages: 'Bahasa', keepReading: 'Baca juga', tryIt: 'Coba sekarang',
    tryText: 'Jelajahi indeks saham yang aktif di Base, atau buat indeks Anda sendiri dalam satu transaksi.',
    browse: 'Lihat indeks', build: 'Buat indeks', appNote: 'Untuk saat ini aplikasinya masih berbahasa Inggris.',
    updated: 'Diperbarui', minRead: 'menit baca',
    ogAlt: 'Inphinity: buat indeks saham tokenisasi Anda sendiri di Base', guide: 'Panduan',
  },
}

/** "10 December 2026", "10 de diciembre de 2026", "10 de dezembro de 2026", "10 Desember 2026". */
export const fmtDate = (iso: string, lang: Lang = 'en') =>
  new Intl.DateTimeFormat(LOCALE[lang].dates, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))

// ── Choosing a visitor's language (DECISIONS §54) ────────────────────────────────────────────────────────────────

/** The cookie that remembers a language the visitor picked in the footer. It wins over everything else. */
export const LANG_COOKIE = 'inphinity_lang'

/** Countries whose visitors are offered their language's pages (Vercel's IP country, the same as the geo gate). */
export const COUNTRY_LANG: Record<string, Lang> = {
  ID: 'id',
  BR: 'pt-BR', PT: 'pt-BR', AO: 'pt-BR', MZ: 'pt-BR',
  ES: 'es', MX: 'es', AR: 'es', CO: 'es', CL: 'es', PE: 'es', VE: 'es', EC: 'es', GT: 'es', BO: 'es', DO: 'es',
  HN: 'es', PY: 'es', SV: 'es', NI: 'es', CR: 'es', PA: 'es', UY: 'es',
}

export const isLang = (s: string | null | undefined): s is Lang => !!s && (LANGS as string[]).includes(s)

/** The browser's first language, when the site has it: `id-ID,id;q=0.9,en;q=0.8` → `id`; `de-DE,en` → null. */
export function browserLang(acceptLanguage: string | null | undefined): Lang | null {
  const first = acceptLanguage?.split(',')[0]?.split(';')[0]?.trim().toLowerCase()
  if (!first || first === '*') return null
  const base = first.split('-')[0]
  if (base === 'en') return 'en'
  if (base === 'es') return 'es'
  if (base === 'pt') return 'pt-BR'
  if (base === 'id' || base === 'in') return 'id'
  return null
}

/**
 * The language a visitor should read: the one they picked (cookie), else their browser's if the site has it, else
 * their country's, else English.
 */
export function preferredLang(o: { cookie?: string | null; acceptLanguage?: string | null; country?: string | null }): Lang {
  if (isLang(o.cookie)) return o.cookie
  return browserLang(o.acceptLanguage) ?? COUNTRY_LANG[o.country?.trim().toUpperCase() ?? ''] ?? 'en'
}
