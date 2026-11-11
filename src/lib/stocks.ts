// The mock tokenized stocks on Base Sepolia (18 decimals, issued by the team wallet during the
// ETHGlobal build). `listing` is the price it was first listed at (the baseline
// for the change column). A future stock can be added without `token` until it is deployed.
export type StockInfo = {
  symbol: string
  company: string
  listing: number
  token?: `0x${string}`
}

export const STOCK_CATALOG: StockInfo[] = [
  { symbol: 'tAAPL', company: 'Apple Inc.', listing: 344.17, token: '0x4572E4D21199deA83a5E069361871512c31a3bBd' },
  { symbol: 'tMSFT', company: 'Microsoft Corp.', listing: 535.93, token: '0xeFde44E09DDDc17d169760FC3922b55BEda7a53B' },
  { symbol: 'tNVDA', company: 'NVIDIA Corp.', listing: 181.6, token: '0x5263E1f5A05e6b3F733fA401042c6F9f4a09464f' },
  { symbol: 'tTSLA', company: 'Tesla Inc.', listing: 343.69, token: '0xA6128ee533f73a1CF116a752a2cf65e20134F1D0' },
  { symbol: 'tAMZN', company: 'Amazon.com Inc.', listing: 260.21, token: '0x4e297D91F5622c129fE926b197795B5d3124316C' },
  { symbol: 'tGOOGL', company: 'Alphabet Inc. Cl A', listing: 282.57, token: '0xc9e364b45DEb73de694c7d97eF189A99013029dB' },
  { symbol: 'tMETA', company: 'Meta Platforms Inc.', listing: 605.08, token: '0xC382598902b4bfBE61aC085EF3c7334EDb6917BB' },
  { symbol: 'tSPY', company: 'SPDR S&P 500 ETF', listing: 733.0, token: '0x6a915806B8CE8545C4701CC041B1077Db5274f48' },
  // Second batch, issued 6 Nov 2026 (listing prices from Yahoo).
  { symbol: 'tNFLX', company: 'Netflix Inc.', listing: 65.56, token: '0xadBdd7e70f38048bEE1Ca1FBa5a1A73f6DD36AEC' },
  { symbol: 'tAMD', company: 'Advanced Micro Devices', listing: 404.4, token: '0x95154926e13D5585874483ee7b25Cbe6D226D30F' },
  { symbol: 'tJPM', company: 'JPMorgan Chase & Co.', listing: 337.34, token: '0x5F17C5090dE9A5A2FeB5270ac3F9078D3530C744' },
  { symbol: 'tV', company: 'Visa Inc.', listing: 422.59, token: '0x70076eDE3b4994ABB85ffD36322d563aCdEEEc74' },
  { symbol: 'tWMT', company: 'Walmart Inc.', listing: 127.72, token: '0x56aAccF719d3648dCA20b41809663dB8ce9cE868' },
  { symbol: 'tKO', company: 'The Coca-Cola Co.', listing: 95.73, token: '0xEf9E358F2B415a5b4D13cfe64fc1936dF0f0275b' },
  { symbol: 'tDIS', company: 'The Walt Disney Co.', listing: 117.22, token: '0x6C2e16e5e0E309fB0c0E3468E4613454e92c22dF' },
  { symbol: 'tORCL', company: 'Oracle Corp.', listing: 115.16, token: '0xd0C2d2f5288F1BD2527207122Df0696B2B6CFe5B' },
]
