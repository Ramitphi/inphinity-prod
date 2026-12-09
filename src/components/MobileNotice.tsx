import { useEffect, useRef, useState } from 'react'

/** Remembered per browser once dismissed, so the notice is shown once, not on every visit. */
const KEY = 'inphinity.mobile-notice.v1'
/** Phone-sized: the same breakpoint as the phone layout in index.css. */
const PHONE = '(max-width: 760px)'

const seen = () => { try { return localStorage.getItem(KEY) !== null } catch { return false } }
const remember = () => { try { localStorage.setItem(KEY, new Date().toISOString()) } catch { /* private mode: show again next time */ } }

/**
 * A small notice on phone-sized screens: the app is built for desktop for now, with a way to carry on. Shown once
 * per browser. A dialog at the bottom of the screen over a light scrim; Continue, the scrim and Escape all close it.
 */
export function MobileNotice() {
  const [open, setOpen] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches && !seen())
  const button = useRef<HTMLButtonElement>(null)
  const close = () => { remember(); setOpen(false) }
  useEffect(() => {
    if (!open) return
    // After the app shell has focused the page area (App.tsx does that on mount), so the button keeps focus.
    const t = window.setTimeout(() => button.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey) }
  }, [open])
  if (!open) return null
  return (
    <div className="mnotice" onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="mnotice-card" role="dialog" aria-modal="true" aria-labelledby="mnotice-t" aria-describedby="mnotice-d" data-testid="mobile-notice">
        <div className="mnotice-t" id="mnotice-t">Best on desktop, for now<i aria-hidden="true" /></div>
        <p id="mnotice-d">Inphinity works best on desktop right now. Mobile app is on the way.</p>
        <button ref={button} type="button" className="btn solid" data-testid="mobile-notice-continue" onClick={close}>Continue anyway</button>
      </div>
    </div>
  )
}
