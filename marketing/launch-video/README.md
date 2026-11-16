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

   Needs numpy. Target: about -13 to -14 LUFS integrated, peak under -1 dBFS (check with `ffmpeg -af ebur128`).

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
| 0–5 | The tape prints across the top; "INDEX TOKENS FROM ANY TOKENIZED STOCK" types; INPHINITY stamps in letter by letter; dateline and nav appear |
| 5–15 | Indexes: headline and lede type; the board fills with the live stock-only indexes; "LIVE ON BASE" stamp; zoom onto the MAG7 row |
| 15–30 | Create: steps bar and tiles; a cursor taps AAPL, NVDA, MSFT, GOOGL, AMZN, META, TSLA; weight rows appear at an equal split, then glide to live market-cap weights; TOTAL 100.00% ✓; the preview fills; "100% · READY" stamp |
| 30–44 | MAG7: NAV per token counts up, holdings print, the weight bar fills; the trade box quotes a real 250 USDC buy; the cursor clicks REDEEM and 25 MAG7 lists the stocks it returns; "REDEEMABLE · NO FEE" stamp |
| 44–50 | "Real stocks. Real prices. Your keys." and the stack: Coinbase tokenized stocks, Chainlink, Bankr index tokens, Base, your keys, exit any time |
| 50–58 | Closer: "Index tokens from any tokenized stock. US today. Indian next.", inphinity.trade, Built on Base · Stocks Maxxing Season, and the compliance line |

## Score

`score.py` composes the audio from scratch: a lofi track, a little upbeat, on the same four chords as the first score
(Dmaj9 → Bm11 → Gmaj7(9) → Asus2, two bars each), at 88 bpm with swung 8ths.

- **Layers:** a warm pad; Rhodes-style chord comping with tremolo and tape wow; a round bass that ducks under the kick;
  a soft boom-bap kit (kick, snare, swung hats with ghost notes, an open hat every fourth bar); a swung arpeggio from
  Create (15 s); a bell hook from the MAG7 scene (30 s) and again in the closer; vinyl crackle and hiss; a 7.5 kHz
  roll-off and tape saturation on the master.
- **Arrangement (bars of 2.73 s):** intro 0–5.5 s (pad, keys, crackle; hats and a filtered kick creep in from 2.7 s);
  groove 5.5–43.6 s; breakdown 43.6–49.1 s under "the stack" (kick and snare drop out, a riser builds); closer
  49.1–54.5 s (full groove, hook doubled, shimmer); drums stop at 54.5 s and the last chord rings out.
- **On-cue sounds:** tape ticks (0.2–1.6 s), masthead letter stamps (1.0 s + 0.13 s each), typing, board rows (8 s),
  the three rubber stamps (9.6, 24.4, 43.0 s), tile taps (18.2 s + 0.5 s each), amount typing (38.2, 41.6 s) and the
  redeem click (41.2 s).

If a scene time changes in `launch.html`, move the matching cue or section in `score.py`.

## Compliance

No return claims. Numbers are live and real, including red 24h changes. The closer carries the non-US, not-an-offer,
no-rights and no-affiliation lines.
