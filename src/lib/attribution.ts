/**
 * Whether a landed transaction carries our Builder Code (ERC-8021) where Base reads it (DECISIONS §57, §60):
 * at the end of the calldata for a plain transaction, or at the end of the user operation's `callData` when the
 * transaction is an ERC-4337 bundle (Privy's sponsored sends arrive as `EntryPoint.handleOps`, sent by a bundler).
 */
import { decodeFunctionData, type Address, type Hex } from 'viem'
import { entryPoint07Abi, entryPoint07Address } from 'viem/account-abstraction'

export function carriesBuilderCode(tx: { to: Address | null; input: Hex }, sender: Address, suffix: Hex): boolean {
  const s = suffix.slice(2).toLowerCase()
  if (tx.input.toLowerCase().endsWith(s)) return true
  if (tx.to?.toLowerCase() !== entryPoint07Address.toLowerCase()) return false
  try {
    const d = decodeFunctionData({ abi: entryPoint07Abi, data: tx.input })
    if (d.functionName !== 'handleOps') return false
    return d.args[0].some((op) => op.sender.toLowerCase() === sender.toLowerCase() && op.callData.toLowerCase().endsWith(s))
  } catch {
    return false
  }
}
