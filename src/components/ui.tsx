import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ConnectKitButton } from 'connectkit'
import { bps, pct, ticker } from '../lib/format'
import type { TxPhase } from '../lib/txlock'
import { EmailLoginButton } from './EmailLogin'

/** Opens the wallet picker. Shown where the next action needs a wallet, in place of a disabled submit button. */
export function ConnectButton({ className = 'block signal', testId }: { className?: string; testId?: string }) {
  return (
    <>
      <ConnectKitButton.Custom>
        {({ show }) => <button type="button" className={`btn ${className}`} data-testid={testId} onClick={show}>Connect wallet</button>}
      </ConnectKitButton.Custom>
      <EmailLoginButton className={`btn ${className.includes('block') ? 'block' : ''}`} style={{ marginTop: 8 }} testId={testId ? `${testId}-email` : undefined} />
    </>
  )
}

/**
 * A basket drawn as one bar: a segment per stock, as wide as its weight, largest first, in greys that lighten to
 * white (never ink, which is kept for actions and selected states). A segment shows its ticker and its weight where
 * it is wide enough. With `parts` undefined (weights not loaded) it shows `tickers` as equal dashed segments,
 * which reads as "these stocks, not to scale".
 */
/** A fill for segment `i` of `n` in a distribution bar: greys from mid (the largest) to white (the smallest). */
export const tone = (i: number, n: number) => `hsl(0 0% ${n <= 1 ? 100 : Math.round(66 + (i / (n - 1)) * 34)}%)`
const pct0 = (share: number) => `${(share * 100).toFixed(share * 100 % 1 < 0.05 || share * 100 % 1 > 0.95 ? 0 : 1)}%`

export function BasketBar({ parts, tickers = [], more = 0 }: { parts?: { symbol: string; bps: number }[]; tickers?: string[]; more?: number }) {
  if (!parts || parts.length === 0) {
    return (
      <div className="bbar pending" role="img" aria-label={`Basket: ${tickers.map(ticker).join(', ')}${more > 0 ? ` and ${more} more` : ''}`}>
        {tickers.map((t) => <span key={t}>{ticker(t)}</span>)}
        {more > 0 && <span>+{more}</span>}
      </div>
    )
  }
  const sorted = [...parts].sort((a, b) => b.bps - a.bps)
  const total = sorted.reduce((a, p) => a + p.bps, 0) || 1
  return (
    <div className="bbar" role="img" aria-label={`Basket: ${sorted.map((p) => `${ticker(p.symbol)} ${bps(p.bps)}`).join(', ')}`}>
      {sorted.map((p, i) => (
        <span key={p.symbol} style={{ flexGrow: p.bps, background: tone(i, sorted.length) }} title={`${ticker(p.symbol)} ${bps(p.bps)}`}>
          {p.bps / total >= 0.09 && <b>{ticker(p.symbol)}</b>}
          {p.bps / total >= 0.12 && <i>{pct0(p.bps / total)}</i>}
        </span>
      ))}
    </div>
  )
}

/** A figure in the app's one number style (mono, tabular). `big` is the one dot-matrix hero number on a screen. */
export function Num({ value, big, className = '' }: { value: string; big?: boolean; className?: string }) {
  return <span className={`num ${big ? 'big' : ''} ${className}`}>{value}</span>
}

/** Flashes ink briefly when `value` moves; the direction is not coloured (design/DESIGN.md rule 4). */
export function Flash({ value, children, as: Tag = 'span', className = '' }: { value: number | undefined; children: ReactNode; as?: 'span' | 'td' | 'div'; className?: string }) {
  const prev = useRef(value)
  const [state, setState] = useState<{ dir: '' | 'flash-up' | 'flash-down'; n: number }>({ dir: '', n: 0 })
  useEffect(() => {
    const p = prev.current
    prev.current = value
    if (p === undefined || value === undefined || p === value) return
    setState((s) => ({ dir: value > p ? 'flash-up' : 'flash-down', n: s.n + 1 }))
  }, [value])
  return <Tag key={state.n} className={`${className} ${state.dir}`}>{children}</Tag>
}

export function Change({ v }: { v: number | undefined }) {
  if (v === undefined || !Number.isFinite(v)) return <span className="chg flat">—</span>
  // A rise is green with ▲, a fall red with ▼ (the arrow and the sign say it too, so colour is never the only cue).
  // A change that rounds to 0.00% is neither: it is a plain ink chip.
  if (Math.abs(v) < 0.005) return <span className="chg zero">0.00%</span>
  const up = v > 0
  return <span className={`chg ${up ? 'up' : 'down'}`}>{up ? '▲' : '▼'} {pct(up ? Math.abs(v) : v)}</span>
}

/** Amount input in the app's number style; accepts digits and a single dot, limited to `decimals`. */
export function AmountInput({ value, onChange, unit, decimals = 6, bad, id }: { value: string; onChange: (v: string) => void; unit: string; decimals?: number; bad?: boolean; id?: string }) {
  return (
    <div className={`field ${bad ? 'bad' : ''}`}>
      <div className="num-wrap">
        <input
          id={id}
          className="num-input"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={value}
          onChange={(e) => {
            const v = e.target.value.replace(',', '.')
            if (v === '' || new RegExp(`^\\d*\\.?\\d{0,${decimals}}$`).test(v)) onChange(v)
          }}
        />
      </div>
      <span className="unit">{unit}</span>
    </div>
  )
}

export function KV({ k, children }: { k: ReactNode; children: ReactNode }) {
  return <div className="kv"><span>{k}</span><b>{children}</b></div>
}

export function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

/**
 * The submit button for an onchain action. Pass `useTx().phase`: while a flow runs the button is disabled, shows the
 * current step ("Confirm in your wallet… (1 of 3)") and a thin progress line along its bottom edge; on success it
 * flashes green, then resets. The step is announced in a polite live region. `disabled` is the action's own checks.
 */
export function TxButton({ phase, label, disabled, onClick, className = 'block solid', testId }: {
  phase: TxPhase; label: ReactNode; disabled?: boolean; onClick: () => void; className?: string; testId?: string
}) {
  const busy = phase.state === 'busy'
  const done = phase.state === 'done'
  const off = !!disabled || busy || done
  return (
    <>
      <button
        type="button"
        className={`btn txbtn ${className} ${busy ? 'busy' : ''} ${done ? 'ok' : ''}`}
        data-testid={testId}
        data-phase={phase.state}
        disabled={off}
        aria-disabled={off}
        aria-busy={busy}
        onClick={() => { if (!off) onClick() }}
      >
        <span className="txbtn-label">{phase.state === 'idle' ? label : phase.text}</span>
        {busy && <span className="txbtn-line" aria-hidden="true" data-testid={testId && `${testId}-line`} />}
      </button>
      <span className="sr-only" aria-live="polite">{phase.state === 'idle' ? '' : phase.text}</span>
    </>
  )
}

/**
 * A fill for item `i` of `n` in a ranked set: evenly spaced greys from ink (the largest) to paper (the smallest), so
 * no two blocks of one basket share a colour. Text is white on the dark half and ink on the light half.
 */
export function shade(i: number, n: number): { background: string; color: string; borderColor: string } {
  const l = n <= 1 ? 4 : Math.round(4 + (i / (n - 1)) * 96)
  const dark = l < 45
  return { background: `hsl(0 0% ${l}%)`, color: dark ? '#fff' : 'var(--ink)', borderColor: dark ? '#fff' : 'var(--ink)' }
}
