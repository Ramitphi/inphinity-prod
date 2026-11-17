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

3. Synthesise the score (original, no samples; synced to the scene times) and check its loudness:

   ```bash
   python3 marketing/launch-video/score.py marketing/launch-video/score.wav
   ```

   Needs numpy. Target: about -14 to -15 LUFS integrated, peak under -1 dBFS (check with `ffmpeg -af ebur128`).

4. Preview stills, then render:

   ```bash
   cd marketing/launch-video && PREVIEW=1 node render.cjs
   ```

   `TIMES=2,13.5,35` picks the seconds. Then:

   ```bash
   cd marketing/launch-video && node render.cjs 30 inphinity-launch.mp4
   ```

   About 3 minutes: it pipes PNG frames into ffmpeg (H.264, CRF 18). Then mux the score in:

   ```bash
   cd marketing/launch-video && ffmpeg -i inphinity-launch.mp4 -i score.wav -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart out.mp4
   ```

Requires Playwright's Chromium and ffmpeg. In cloud sessions Chromium needs the proxy
(`proxy: { server: process.env.HTTPS_PROXY }`, already set in the scripts) to load the Google fonts.

`capture.cjs` screenshots the real app pages (used by an earlier, screenshot-based cut; kept for stills). Outputs
(`screens/`, `*.mp4`, `poster_*.png`, `check*.png`, `contact*.png`, the poster) are git-ignored; the MP4 is published
separately.

## Scenes

| Seconds | What happens |
|---|---|
| 0–5 | The tape prints across the top; "BUILD YOUR OWN INDEX OF TOKENIZED STOCKS" types; INPHINITY stamps in letter by letter; dateline and nav appear |
| 5–15 | Indexes: headline and lede type; the board fills with the live stock-only indexes; "LIVE ON BASE" stamp; zoom onto the MAG7 row |
| 15–30 | Create: steps bar and tiles; a cursor taps AAPL, NVDA, MSFT, GOOGL, AMZN, META, TSLA; weight rows appear at an equal split, then glide to live market-cap weights; TOTAL 100.00% ✓; the preview fills; "100% · READY" stamp |
| 30–44 | MAG7: NAV per token counts up, holdings print, the weight bar fills; the trade box quotes a real 250 USDC buy; the cursor clicks REDEEM and 25 MAG7 lists the stocks it returns; "REDEEMABLE · NO FEE" stamp |
| 44–50 | "Tokenized stocks. Live prices. Your keys." and the stack: Coinbase tokenized stocks, Chainlink, Bankr index tokens, Base, your keys, exit any time |
| 50–58 | Closer: "Build your own index of tokenized stocks. US stocks today. More markets as they come onchain.", inphinity.trade, "Built on Base · An entry in Base's Stocks Maxxing Season", and the compliance line |

## Score

`score.py` composes the audio from scratch: aspirational and a bit upbeat, bright and open. 96 bpm, so one bar is
exactly 2.5 s and every section change lands on a scene cut. D major, the uplifting I–V–vi–IV (D → A/C# → Bm → G),
one bar each.

- **Layers:** bright detuned-saw pads that pump gently with the kick; a 16th-note pluck arpeggio, ping-ponged; a
  pulsing octave bass; piano chords and off-beat stabs; a clean four-on-the-floor kick, claps on 2 and 4 (from 10 s),
  off-beat hats and a 16th shaker; crashes at 5, 15, 30 and 50 s; snare-roll builds and risers into Create and the
  closer; a soaring lead melody from the MAG7 scene, doubled an octave up in the closer.
- **Arrangement (bars of 2.5 s):** intro 0–5 s (pads swell, the arpeggio rises through an opening filter); Indexes
  5–15 s (groove, claps join at 10 s, roll into 15 s); Create 15–30 s (full groove); MAG7 30–45 s (the lead enters);
  breakdown 45–50 s under "the stack" (drums out, riser and roll build); closer 50–55 s (everything, lead doubled);
  55–58 s the final D chord rings out with a shimmer.
- **On-cue sounds:** tape ticks (0.2–1.6 s), masthead letter stamps (1.0 s + 0.13 s each), typing, board rows (8 s),
  the three rubber stamps (9.6, 24.4, 43.0 s), tile taps (18.2 s + 0.5 s each), amount typing (38.2, 41.6 s) and the
  redeem click (41.2 s).

If a scene time changes in `launch.html`, move the matching cue or section in `score.py`.

## Compliance

No return claims. Numbers are live and real, including red 24h changes. The closer carries the non-US, not-an-offer,
no-rights and no-affiliation lines.
