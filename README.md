# Inphinity on Base

**Index funds from any tokenized stock: US today, Indian next.**

Anyone creates an index fund from tokenized stocks (2–10 stocks, fixed weights, a creator fee of up to 2% a year)
and anyone invests in it with USDC. Each fund is an ERC-20 share token, minted and redeemed at NAV. The fund
contract holds its stocks itself, and nobody can withdraw them.

This repo is the **Base** version of Inphinity, built for Base's
[Stocks Maxxing Season](https://www.base.org/stocksmaxxing) (5 Nov – 5 Dec 2026, track: Programmable Stock
Markets). It starts from the core of the ETHGlobal Mumbai build ([Ramitphi/inphinity](https://github.com/Ramitphi/inphinity),
5–7 Nov 2026, on Arc Testnet) and drops the Arc-only plumbing. What changed, and why, is in
[`docs/DECISIONS.md`](docs/DECISIONS.md); the dated timeline is in [`docs/BUILD_LOG.md`](docs/BUILD_LOG.md).

> Status: **boilerplate.** Base Sepolia is the default chain. Contracts are not deployed yet, so the app shows a
> "not deployed" notice until `VITE_EXCHANGE` and `VITE_FACTORY` are set.

## How it works

| Piece | What it does | Code |
|---|---|---|
| `IndexFactory` | Anyone creates a fund: 2–10 listed stocks, weights summing to 100%, fee ≤ 2%/yr. Has an optional naming hook (off for now). | `contracts/IndexFactory.sol` |
| `IndexFund` | One ERC-20 per fund. `invest` buys every stock at its weight from the venue and mints shares at NAV; `redeem` sells the holder's slice back. The investor pays the spread; the fee is paid as new shares to the creator. | `contracts/IndexFund.sol` |
| `IStockVenue` | The boundary between a fund and the market it trades with (`buy`, `sell`, `price`, quotes). Funds only see this interface, so the venue can change per chain. | `contracts/interfaces/IStockVenue.sol` |
| `StockExchange` | The **testnet venue**: an oracle-priced inventory exchange (mid ± 0.5%, 5% max move per price update, 96 h stale-price freeze). Lists 18-decimal tokens only. | `contracts/StockExchange.sol` |
| Web app | React + wagmi + viem. Indices (home), Create, Portfolio, a read-only Prices board. | `src/` |

NAV maths: [`docs/NAV.md`](docs/NAV.md).

**Stocks on Base Sepolia.** The 16 mock stocks from the hackathon (tAAPL … tORCL, 18 decimals) already exist on
Base Sepolia, minted by the team wallet; addresses are in [`src/lib/stocks.ts`](src/lib/stocks.ts). Coinbase's
real tokenized stocks (B20, 8 decimals) exist on **Base mainnet only**; see
[`docs/research/BASE_DOCS_MAP.md`](docs/research/BASE_DOCS_MAP.md) for what that means for a fund.

## Run locally

Requires [bun](https://bun.sh) (npm fails on a peer-range conflict) and [Foundry](https://getfoundry.sh).

```bash
bun install
```

```bash
bun run dev
```

```bash
bun run contracts:test
```

`bun run build` builds the app; `bun run typecheck` runs `tsc`.

## Deploy (Base Sepolia)

1. Simulate first. The script deploys the `StockExchange` and `IndexFactory`, wires them together and lists the
   16 mock stocks at their catalog prices. Nothing is sent without `--broadcast`.

   ```bash
   forge script contracts/script/DeployBaseSepolia.s.sol --rpc-url base_sepolia --account <keystore>
   ```

2. Broadcast it with the same command plus `--broadcast`. Use a Foundry keystore (`cast wallet import`), never a key on
   the command line or in a committed file.
3. Stock the venue: transfer stock tokens to the exchange (its inventory) and some Base Sepolia USDC (its reserve
   for redemptions). The issuer wallet can mint the mock stocks.
4. Refresh prices with `setPrices` as the owner (Admin price mode; each update moves a price at most 5%).
5. Copy `.env.example` to `.env.local`, set `VITE_EXCHANGE` and `VITE_FACTORY`, and run the app.

## Repo map

| Path | What's there |
|---|---|
| `contracts/` | Solidity (0.8.28) and Foundry tests (134) |
| `contracts/script/` | Base Sepolia deploy script |
| `contracts/contract-metadata/` | Contract ABIs; `src/lib/abis.ts` holds the same ABIs for the app (constructors omitted). Update both after an ABI change |
| `src/` | Web app |
| `docs/` | Decisions, build log, NAV maths, the Base handoff and Base docs research |

## Limits

- **Mock tokens, not securities.** The Base Sepolia stocks are testnet tokens that track US share prices. They
  carry no ownership or rights in the companies, and Inphinity is not affiliated with or endorsed by them, by
  Coinbase or by Base.
- **Not for US persons.** Coinbase tokenized stocks are only offered in eligible jurisdictions outside the US.
- **Prices are admin-set on testnet** until the price source is chosen (see `docs/DECISIONS.md`).
- **Exchange `buy`/`sell` are public onchain.** The app is index-only, but the contract does not restrict callers
  to registered funds.
- **No rebalancing.** Weights are exact at purchase time only.
