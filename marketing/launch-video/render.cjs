// Renders launch.html frame by frame (deterministic seek) and pipes PNGs into ffmpeg.
//   node render.cjs [fps] [outfile]       e.g. node render.cjs 30 inphinity-launch.mp4
//   PREVIEW=1 node render.cjs            -> only writes contact-sheet stills (poster_*.png), no video
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fps = Number(process.argv[2] || 30);
const out = process.argv[3] || 'inphinity-launch.mp4';
(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.resolve(__dirname, 'launch.html'), { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1500); // fonts + images settle
  await p.evaluate(() => { if (window.seek) window.seek(0) });
  const dur = await p.evaluate(() => window.DURATION);
  if (process.env.PREVIEW) {
    for (const t of (process.env.TIMES || '2,4.5,8,13.5,16.5,20,26,32,36,41,46.5,53').split(',').map(Number)) {
      await p.evaluate((t) => window.seek(t), t);
      await p.screenshot({ path: `poster_${String(t).replace('.', '_')}.png` });
    }
    await b.close(); return;
  }
  const ff = spawn('ffmpeg', ['-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const n = Math.round(dur * fps);
  for (let i = 0; i < n; i++) {
    await p.evaluate((t) => window.seek(t), i / fps);
    const png = await p.screenshot({ type: 'png' });
    if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % (fps * 5) === 0) process.stderr.write(`frame ${i}/${n}\n`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  await b.close();
  console.log('done', out);
})();
