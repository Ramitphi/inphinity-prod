/**
 * The JSON-RPC methods `/api/rpc` forwards to the private Base RPC (DECISIONS §18). Read methods only: wallets send
 * transactions themselves, so there is no `eth_sendRawTransaction`, and no `debug_`, `trace_`, `admin_` or `eth_getLogs`
 * (the app reads no logs). Shared by the proxy (`rpc-proxy.ts`) and the browser transport (`src/config.ts`), which
 * sends anything else straight to the public RPC.
 *
 * Who calls what: `readContract`, `useReadContract(s)`, `simulateContract` and Trade/tx previews → `eth_call`;
 * balance hooks → `eth_call`; `waitForTransactionReceipt` → `eth_blockNumber`, `eth_getTransactionReceipt`,
 * `eth_getTransactionByHash`, `eth_getBlockByNumber`; viem's chain checks → `eth_chainId`; the rest are viem's own
 * fee, nonce and gas reads, listed so a future `estimateGas` or `prepareTransactionRequest` keeps working.
 */
export const RPC_READ_METHODS = [
  'eth_chainId',
  'net_version',
  'eth_blockNumber',
  'eth_call',
  'eth_getBalance',
  'eth_getCode',
  'eth_getTransactionCount',
  'eth_getTransactionReceipt',
  'eth_getTransactionByHash',
  'eth_getBlockByNumber',
  'eth_estimateGas',
  'eth_gasPrice',
  'eth_maxPriorityFeePerGas',
  'eth_feeHistory',
] as const

/** Most calls in one JSON-RPC batch; the browser transport batches at this size too. */
export const RPC_MAX_BATCH = 50
