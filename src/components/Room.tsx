import { useState } from 'react'
import { toast } from 'sonner'
import { useAccount } from 'wagmi'
import type { Address } from 'viem'
import type { IndexDetail } from '../lib/bankr'
import { EligibilityBox, useEligibility } from '../lib/compliance'
import { EXPLORER, ago, short } from '../lib/format'
import { charCount, normalizeText, textProblem, MAX_CHARS, PAGE_SIZE, type PublicPost } from '../lib/rooms'
import { RoomApiError, useHidePost, usePostToRoom, useRoom } from '../hooks/rooms'
import { friendlyError } from '../lib/errors'
import { useShareBalance } from '../hooks/bankr'
import { useNow } from './ui'
import { CoinSection } from './CommunityCoin'

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
/** One plain line: the server's own message, "Cancelled in your wallet." for a rejected signature, else the short reason. */
const errMsg = (e: unknown) => (e instanceof RoomApiError ? e.message : friendlyError(e)).split('\n')[0].slice(0, 200)

/**
 * The index's community room (DECISIONS §12): run by the index's creator, holders post, anyone reads. Lives only in
 * Inphinity. Posts are plain text (React escapes them; links are not made clickable).
 */
export function CommunityBox({ detail: d }: { detail: IndexDetail }) {
  const room = useRoom(d.address)
  const { address } = useAccount()
  const shares = useShareBalance(d.address)
  const elig = useEligibility()
  const now = useNow(30_000)
  const hide = useHidePost(d.address)

  const owner = room.data?.room.owner ?? d.creator
  const minUsd = room.data?.rules.minUsd ?? 1
  const isOwner = same(address, owner)
  const isMod = !!address && (room.data?.moderators ?? [owner]).some((m) => same(m, address))
  const heldUsd = shares.data !== undefined ? (Number(shares.data) / 1e18) * d.navPerShareUsd : undefined
  const isHolder = heldUsd !== undefined && heldUsd > 0 && heldUsd >= minUsd
  const posts = room.data?.posts ?? []

  const onHide = (p: PublicPost) => {
    if (!window.confirm('Hide this post for everyone? This cannot be undone from the app.')) return
    toast.promise(hide.mutateAsync(p.id), { loading: 'Hide: confirm in your wallet…', success: 'Post hidden.', error: (e) => `Could not hide: ${errMsg(e)}` })
  }

  return (
    <div className="box room" style={{ marginTop: 24 }} data-testid="community">
      <h3>
        <span>Community · run by <a href={`${EXPLORER}/address/${owner}`} target="_blank" rel="noopener noreferrer">{short(owner)}</a>, not Inphinity</span>
        {room.data && <span className="muted">{posts.length === 1 ? '1 post' : posts.length >= PAGE_SIZE ? `latest ${PAGE_SIZE} posts` : `${posts.length} posts`}</span>}
      </h3>
      <div className="in">
        <div className="note" style={{ marginTop: 0 }} data-testid="room-note">Holders' discussion. Not advice. Not available to US persons.</div>
        <CoinSection detail={d} room={room.data?.room} isOwner={isOwner} />
        <Composer
          detail={d} address={address} isOwner={isOwner} isHolder={isHolder} checking={!!address && shares.isLoading}
          minUsd={minUsd} elig={elig} postingOff={room.data?.note} ready={!!room.data}
        />
        {room.isLoading && <div className="room-post"><span className="skel" style={{ width: '70%' }} /></div>}
        {room.error && !room.data && <div className="note" data-testid="room-error">The room could not be loaded: {room.error.message}</div>}
        <ol className="room-posts" data-testid="room-posts">
          {posts.map((p) => (
            <li key={p.id} className={`room-post ${p.kind}`} data-testid="room-post">
              <div className="room-meta">
                {p.kind === 'system' ? <span className="room-badge sys">Inphinity</span> : (
                  <a href={`${EXPLORER}/address/${p.author}`} target="_blank" rel="noopener noreferrer" className="mono">{short(p.author ?? '')}</a>
                )}
                {same(p.author, owner) && <span className="room-badge" data-testid="owner-badge">owner</span>}
                <span className="muted">· {p.kind === 'system' ? `room opened ${ago(p.time, now)}` : ago(p.createdAt, now)}</span>
                {isMod && p.kind === 'user' && (
                  <button className="btn sm room-hide" disabled={hide.isPending} onClick={() => onHide(p)} data-testid="hide">Hide</button>
                )}
              </div>
              <p className="room-text">{p.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

type ComposerProps = {
  detail: IndexDetail; address?: Address; isOwner: boolean; isHolder: boolean; checking: boolean; minUsd: number
  elig: ReturnType<typeof useEligibility>; postingOff?: string; ready: boolean
}

function Composer({ detail: d, address, isOwner, isHolder, checking, minUsd, elig, postingOff, ready }: ComposerProps) {
  const [text, setText] = useState('')
  const [checkElig, setCheckElig] = useState(false)
  // The server's location check wins over the browser's: a 451 turns posting off. (No storage shows up as the GET's note;
  // a 503 from a failed balance read is transient, so it stays a toast.)
  const [serverOff, setServerOff] = useState<string | null>(null)
  const post = usePostToRoom(d.address)
  const readOnly = (msg: string) => <div className="room-readonly" data-testid="room-readonly">{msg}</div>

  if (!ready) return null
  if (postingOff) return readOnly('Posting is off for now; the room is read-only.')
  if (elig.blocked) return readOnly(`Posting is not available where you are (${elig.blocked}). You can still read.`)
  if (serverOff) return readOnly(serverOff)
  if (!address) return readOnly(`Connect a wallet that holds ${d.symbol} to post.`)
  if (!isOwner && !isHolder) return readOnly(checking ? `Checking your ${d.symbol} balance…` : `Hold ${d.symbol} to post (at least $${minUsd} at NAV).`)
  if (!elig.ok) {
    return checkElig
      ? <EligibilityBox blocked={elig.blocked} onConfirm={elig.confirm} />
      : (
        <div className="room-readonly" data-testid="room-readonly">
          Confirm you're eligible to post. <button className="btn sm" onClick={() => setCheckElig(true)}>Check eligibility</button>
        </div>
      )
  }

  const clean = normalizeText(text)
  const n = charCount(clean)
  const problem = text ? textProblem(clean) : null
  const submit = () => {
    if (textProblem(clean)) return
    toast.promise(post.mutateAsync(clean), {
      loading: 'Post: sign in your wallet…',
      success: () => { setText(''); return 'Posted.' },
      error: (e) => {
        if (e instanceof RoomApiError && e.status === 451) setServerOff(e.message)
        return `Could not post: ${errMsg(e)}`
      },
    })
  }
  return (
    <div className="room-composer" data-testid="room-composer">
      <label className="lbl" htmlFor="room-text">
        <span>{isOwner ? 'Post as the owner' : `Post as a ${d.symbol} holder`}</span>
        <span className={n > MAX_CHARS ? 'down' : ''}>{n}/{MAX_CHARS}</span>
      </label>
      <textarea
        id="room-text" className="txt" rows={3} value={text} placeholder={`Say something to ${d.symbol} holders`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit() }}
      />
      {problem && n > 0 && <div className="note down" style={{ marginTop: 4 }}>{problem}</div>}
      <div className="room-actions">
        <button className="btn solid" disabled={!clean || !!textProblem(clean) || post.isPending} onClick={submit} data-testid="room-submit">
          {post.isPending ? 'Signing…' : 'Sign and post'}
        </button>
        <span className="note" style={{ margin: 0 }}>Signing is free and sends no transaction. Posts are public.</span>
      </div>
    </div>
  )
}
