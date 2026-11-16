# Launch video

A 58-second, 1920×1080 teaser in the product's own design: the Inphinity sheet (the real stylesheet, `app.css`, copied
from `src/index.css`) comes alive with live data. The tape prints, the masthead stamps in, the Indexes board fills row
by row, a cursor taps seven stock tiles and the sliders glide to live market-cap weights, the MAG7 page quotes a real
250 USDC buy and a 25-token redeem, then "the stack" and the closer. A camera moves through the page.

Every scene is a pure function of time (`window.seek(t)` in `launch.html`), so the render is deterministic.

## Regenerate

1. Bake live data (Bankr indexes, MAG7 detail and holdings, eligible stocks, live Mag 7 cap weights from the Chainlink
   feeds, and a real 250 USDC quote from Uniswap's V4Quoter). Read-only, sends nothing:

   ```bash
   bun marketing/launch-video/data.ts
   ```

2. If the product stylesheet changed, refresh the copy:

   ```bash
   cp src/index.css marketing/launch-video/app.css
   ```

3. Preview stills, then render:

   ```bash
   cd marketing/launch-video && PREVIEW=1 node render.cjs
   ```

   `TIMES=2,13.5,35` picks the seconds. Then:

   ```bash
   cd marketing/launch-video && node render.cjs 30 inphinity-launch.mp4
   ```

   About 3 minutes: it pipes PNG frames into ffmpeg (H.264, CRF 18).

Requires Playwright's Chromium and ffmpeg. In cloud sessions Chromium needs the proxy
(`proxy: { server: process.env.HTTPS_PROXY }`, already set in the scripts) to load the Google fonts.

`capture.cjs` screenshots the real app pages (used by an earlier, screenshot-based cut; kept for stills). Outputs
(`screens/`, `*.mp4`, `poster_*.png`, `check*.png`, `contact*.png`, the poster) are git-ignored; the MP4 is published
separately.

## Scenes

| Seconds | What happens |
|---|---|
| 0–5 | The tape prints across the top; "INDEX TOKENS FROM ANY TOKENIZED STOCK" types; INPHINITY stamps in letter by letter; dateline and nav appear |
| 5–15 | Indexes: headline and lede type; the board fills with the live stock-only indexes; "LIVE ON BASE" stamp; zoom onto the MAG7 row |
| 15–30 | Create: steps bar and tiles; a cursor taps AAPL, NVDA, MSFT, GOOGL, AMZN, META, TSLA; weight rows appear at an equal split, then glide to live market-cap weights; TOTAL 100.00% ✓; the preview fills; "100% · READY" stamp |
| 30–44 | MAG7: NAV per token counts up, holdings print, the weight bar fills; the trade box quotes a real 250 USDC buy; the cursor clicks REDEEM and 25 MAG7 lists the stocks it returns; "REDEEMABLE · NO FEE" stamp |
| 44–50 | "Real stocks. Real prices. Your keys." and the stack: Coinbase tokenized stocks, Chainlink, Bankr index tokens, Base, your keys, exit any time |
| 50–58 | Closer: "Index tokens from any tokenized stock. US today. Indian next.", inphinity.trade, Built on Base · Stocks Maxxing Season, and the compliance line |

## Compliance

No return claims. Numbers are live and real, including red 24h changes. The closer carries the non-US, not-an-offer,
no-rights and no-affiliation lines.
