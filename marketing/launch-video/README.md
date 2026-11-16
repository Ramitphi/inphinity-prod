# Launch video

A 52-second, 1920×1080 teaser: Wall Street ticker tape and charts, seven stock tickets clipped into one index token,
then the real product screens. Every scene is a pure function of time (`window.seek(t)` in `launch.html`), so the
render is deterministic and can be re-run after any UI change.

## Regenerate

1. Capture fresh product screens from the production build (needs live Base and Bankr data):

   ```bash
   bun run build && bunx vite preview --port 4173 --strictPort &
   node marketing/launch-video/capture.cjs      # writes screens/*.png next to the script
   ```

2. Check the scenes with stills, then render:

   ```bash
   cd marketing/launch-video
   PREVIEW=1 node render.cjs                      # poster_*.png, one per scene
   node render.cjs 30 inphinity-launch.mp4        # about 5 minutes; pipes PNG frames into ffmpeg (H.264, CRF 18)
   ```

Requires Playwright's Chromium and ffmpeg. In cloud sessions Chromium needs the proxy
(`proxy: { server: process.env.HTTPS_PROXY }`, already set in the scripts) to load the Google fonts.

Outputs (`screens/`, `*.mp4`, `poster_*.png`) are git-ignored; the MP4 is published separately.

## Copy and compliance

Scenes, in order: "Wall Street meets onchain" → illustrative NAV chart + paper clip → Indexes → Create (tiles, live
market-cap weights) → Buy / Redeem → the stack (Coinbase tokenized stocks, Chainlink, Bankr, Base) → closer with
inphinity.trade. The chart is labelled illustrative, there are no return claims, and the closer carries the non-US,
not-an-offer, no-rights and no-affiliation lines.
