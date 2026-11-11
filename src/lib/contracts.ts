// Contract addresses per chain. Fill in `exchange` and `factory` after running
// contracts/script/DeployBaseSepolia.s.sol (see README "Deploy").
import { erc20Abi, zeroAddress, type Address } from 'viem'
import { base, baseSepolia } from 'viem/chains'
import { appChain } from '../config'
import { STOCK_CATALOG } from './stocks'

type Deployment = { exchange: Address; factory: Address; usdc: Address; explorer: string; explorerName: string }

const DEPLOYMENTS: Record<number, Deployment> = {
  [baseSepolia.id]: {
    exchange: (import.meta.env.VITE_EXCHANGE as Address) || zeroAddress,
    factory: (import.meta.env.VITE_FACTORY as Address) || zeroAddress,
    usdc: '0x036CbD53842c5426634e7929541eC2318f3dCF7e', // Circle USDC on Base Sepolia, 6 decimals
    explorer: 'https://sepolia.basescan.org',
    explorerName: 'Basescan',
  },
  [base.id]: {
    exchange: zeroAddress, // not deployed: mainnet needs a real venue (see docs/HANDOFF_BASE.md §3)
    factory: zeroAddress,
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', // Circle USDC on Base, 6 decimals
    explorer: 'https://basescan.org',
    explorerName: 'Basescan',
  },
}

const d = DEPLOYMENTS[appChain.id]

export const EXCHANGE = d.exchange
export const FACTORY = d.factory
export const USDC = d.usdc
export const EXPLORER = d.explorer
export const EXPLORER_NAME = d.explorerName
/** False until the exchange and factory addresses are set for `appChain`; reads stay disabled until then. */
export const DEPLOYED = EXCHANGE !== zeroAddress && FACTORY !== zeroAddress
export const USDC_DECIMALS = 6
export const TOKEN_DECIMALS = 18

export { erc20Abi }
export * from './abis'

// Baseline for the change column and display names, from the stock catalog.
export const LISTING_PRICE: Record<string, number> = Object.fromEntries(STOCK_CATALOG.map((s) => [s.symbol, s.listing]))
export const COMPANY: Record<string, string> = Object.fromEntries(STOCK_CATALOG.map((s) => [s.symbol, s.company]))
