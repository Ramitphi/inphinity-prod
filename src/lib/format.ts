import { formatUnits, parseUnits } from 'viem'

const fmt = (n: number, min: number, max: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max })

/** USD from a float (API values): $1,234.56. Values under $1 keep four decimals. */
export const usdN = (n: number | undefined | null) =>
  n === undefined || n === null || !Number.isFinite(n) ? '—' : `$${fmt(n, 2, n !== 0 && Math.abs(n) < 1 ? 4 : 2)}`

/** Compact USD for large figures: $17.5K, $1.2M. */
export const usdK = (n: number | undefined | null) => {
  if (n === undefined || n === null || !Number.isFinite(n)) return '—'
  const a = Math.abs(n)
  if (a >= 1e12) return `$${fmt(n / 1e12, 2, 2)}T`
  if (a >= 1e9) return `$${fmt(n / 1e9, 1, 1)}B`
  if (a >= 1e6) return `$${fmt(n / 1e6, 1, 1)}M`
  if (a >= 1e4) return `$${fmt(n / 1e3, 1, 1)}K`
  return usdN(n)
}

/** Token units from base units, with enough decimals that small amounts don't round to zero. */
export const units = (v: bigint | undefined, decimals: number) => {
  if (v === undefined) return '—'
  const n = Number(formatUnits(v, decimals))
  return fmt(n, 0, n === 0 ? 0 : n < 1 ? 6 : n < 100 ? 4 : 2)
}

export const toNum = (v: bigint, decimals: number) => Number(formatUnits(v, decimals))

/** Parses a decimal input into base units; 0n for empty, zero or invalid input. */
export const parse = (v: string, d: number) => {
  try { return v && Number(v) > 0 ? parseUnits(v, d) : 0n } catch { return 0n }
}

export const pct = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%`
export const bps = (b: number) => `${(b / 100).toFixed(b % 100 === 0 ? 0 : 2)}%`

export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '')

/** Coinbase B20 tokens are c-suffixed (AAPLc); show the plain ticker. */
export const ticker = (symbol: string) => symbol.replace(/c$/, '')

export const EXPLORER = 'https://basescan.org'

/** "5m ago", "3h ago", "2d ago" for an ISO date. */
export const ago = (iso: string, now = Date.now()) => {
  const s = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}
