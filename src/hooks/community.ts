/**
 * Community coins in the browser (DECISIONS §13): the launchpad id from the build's env, a Launch SDK client for the
 * connected wallet, readable errors, and attaching a launched coin to its room. The SDK is loaded on demand, so the
 * index page doesn't download it unless a launch panel or a coin card needs it.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useReadContract } from 'wagmi'
import { BaseError, type Address, type PublicClient, type WalletClient } from 'viem'
import type { LaunchClient } from '@bankr/launch-sdk'
import { appChain } from '../config'
import { BANKR, lensAbi } from '../lib/bankr'
import { parseLaunchpadId } from '../lib/community'
import { friendlyError } from '../lib/errors'
import type { Room, RoomCoinResponse, RoomResponse } from '../lib/rooms'
import { RoomApiError } from './rooms'

/** Inphinity's launchpad. Null (VITE_COMMUNITY_LAUNCHPAD_ID unset) keeps community coins off: owners see "being set up". */
export const COMMUNITY_LAUNCHPAD_ID = parseLaunchpadId(import.meta.env.VITE_COMMUNITY_LAUNCHPAD_ID)
export const AUTHORIZE_URL = '/api/community/authorize'

/** A refusal from Inphinity's approval route, with the server's own reason. */
export class LaunchRefused extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

/**
 * fetch for `remoteAuthorizer`: the SDK turns any failed reply into a bare API_ERROR, so a refusal is thrown here with
 * the server's `{ error }` and found again on the SDK error's `cause` (see `launchErrorText`).
 */
async function readableFetch(url: string, init?: RequestInit): Promise<Response> {
  let res: Response
  try { res = await fetch(url, init) } catch {
    throw new LaunchRefused("Could not reach Inphinity's server to approve the launch. Check your connection and try again.", 0)
  }
  if (res.ok) return res
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  throw new LaunchRefused(
    body?.error || (res.status === 404 ? 'Launch approvals need the server (they do not run under `bun run dev`).' : `Inphinity's server answered HTTP ${res.status}.`),
    res.status,
  )
}

/** A Launch SDK client for the connected wallet, approved by Inphinity's route. */
export async function launchClient(walletClient: WalletClient, publicClient: PublicClient): Promise<LaunchClient<'base'>> {
  const { createLaunchClient, remoteAuthorizer } = await import('@bankr/launch-sdk')
  const code = import.meta.env.VITE_BUILDER_CODE?.trim()
  return createLaunchClient({
    chain: 'base',
    walletClient,
    publicClient,
    authorizer: remoteAuthorizer(AUTHORIZE_URL, undefined, { fetch: readableFetch }),
    ...(code ? { builderCodes: [code] } : {}),
  })
}

/** One plain line for a failed plan or launch: Inphinity's refusal, the SDK's `detail`, or the wallet's reason. */
export function launchErrorText(e: unknown): string {
  for (let x: unknown = e, i = 0; x && i < 6; x = (x as { cause?: unknown }).cause, i++) {
    if (x instanceof LaunchRefused) return x.message
  }
  const sdk = e as { code?: string; detail?: string; message?: string; name?: string }
  if (e instanceof Error && typeof sdk.code === 'string' && /^Launch(Config|Refused|Execution|Api)Error$/.test(sdk.name ?? '')) {
    if (sdk.code === 'AUTHORIZATION_INVALID') return 'The approval expired before the launch landed. Launch again.'
    const cause = (e as { cause?: unknown }).cause
    if (cause instanceof BaseError) return friendlyError(cause)
    return (sdk.detail || sdk.message || sdk.code).split('\n')[0]
  }
  return friendlyError(e).split('\n')[0]
}

/** The index's onchain NAV per share (USD, 18 decimals); 0 while incomplete. */
export function useNavPerShare(index: Address) {
  return useReadContract({
    chainId: appChain.id, address: BANKR.lens, abi: lensAbi, functionName: 'navUsdE18', args: [index],
    query: { refetchInterval: 30_000, select: (r) => (r[3] ? r[2] : 0n) },
  })
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Attaches a launched coin to the room (POST {action: 'coin'}). The server reads the coin from Base, so a node that
 * hasn't seen the launch block yet answers 404: retry a few times before giving up.
 */
export function useAttachCoin(index: Address) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (token: Address): Promise<Room> => {
      let last: unknown
      for (let i = 0; i < 6; i++) {
        if (i) await wait(2500)
        let res: Response
        try {
          res = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'coin', index, token }) })
        } catch (e) { last = e; continue }
        const body = (await res.json().catch(() => null)) as RoomCoinResponse | null
        if (res.ok && body && 'room' in body) return body.room
        last = new RoomApiError(body && 'error' in body ? body.error : `The room server answered HTTP ${res.status}.`, res.status)
        if (res.status !== 404 && res.status < 500) break
      }
      throw last instanceof Error ? last : new Error(String(last))
    },
    onSuccess: (room) => {
      qc.setQueryData<RoomResponse>(['room', index.toLowerCase()], (d) => (d ? { ...d, room } : d))
      void qc.invalidateQueries({ queryKey: ['room', index.toLowerCase()] })
    },
  })
}
