/**
 * The stock and index pages in Bahasa Indonesia (DECISIONS §53), addressing the reader as "Anda". Same facts and
 * candidate counts as MARKET_EN; terms follow content.id.ts: "saham tokenisasi", "token indeks", "indeks saham",
 * "dompet", "biaya", "dampak harga", "kreator", "menukarkan (redeem)" and "US person (warga atau penduduk AS)".
 */

import type { MarketText } from './market-text.js'

export const MARKET_ID: MarketText = {
  stockTitle: ({ short, ticker }) => [
    `Saham tokenisasi ${short} (${ticker}) di Base | Inphinity`,
    // Indonesian runs a little longer than English, so the middle candidate keeps the company name (what people
    // search for) and drops "di Base" before falling back to the ticker alone.
    `Saham tokenisasi ${short} (${ticker}) | Inphinity`,
    `Saham tokenisasi ${ticker} | Inphinity`,
  ],
  stockDesc: ({ short, ticker, n }) => [
    n > 0
      ? `Saham tokenisasi ${short} (${ticker}) di Base: sumber harga, kedalaman pool, dan ${n === 1 ? 'indeks yang memuatnya' : `${n} indeks yang memuatnya`}. Beli lewat token indeks.`
      : `Saham tokenisasi ${short} (${ticker}) di Base: sumber harga, kedalaman pool, dan cara memegangnya di dalam token indeks dari dompet Anda sendiri.`,
    `Saham tokenisasi ${ticker} di Base: sumber harga, kedalaman pool, dan token indeks yang memuatnya, langsung dari dompet Anda sendiri.`,
    `Saham tokenisasi ${ticker} di Base, beserta daftar token indeks yang memuat saham ini.`,
  ],
  stockH1: ({ short, ticker }) => `Saham tokenisasi ${short} (${ticker}) di Base`,
  stockEyebrow: 'Saham tokenisasi',
  stockLead: ({ name, symbol }) => `${symbol} adalah token di Base yang nilainya mengikuti harga saham ${name}. Di Inphinity, Anda memegangnya di dalam token indeks, bersama saham lain, dari dompet Anda sendiri.`,
  stockFacts: { token: 'Token', network: 'Jaringan', priceSource: 'Sumber harga', price: 'Harga terakhir', depth: 'Kedalaman pool', trading: 'Trading', contract: 'Kontrak' },
  sourceChainlink: 'Price feed Chainlink di Base',
  sourceSigned: 'Harga yang ditandatangani Bankr',
  sourceOther: 'Bankr',
  depthValue: (usd) => `${usd} pada dampak harga 2%`,
  tradingValue: 'Mengikuti sesi pasar AS; dijeda saat harga tidak terkini',
  heldByH: (short) => `Indeks yang memuat ${short}`,
  heldByNone: (ticker) => `Belum ada indeks aktif yang memuat ${ticker}. Anda bisa membuat indeks yang memuatnya dalam satu transaksi.`,
  stockHowH: (short) => `Cara mendapatkan ${short} di dompet Anda lewat Inphinity`,
  stockHowHtml: ({ ticker, symbol }, l) => `<ul>
<li><b>Beli indeks yang memuat ${ticker}.</b> Satu token memberi Anda bagiannya dari setiap saham di keranjang. Lihat <a href="${l.buy}">cara membeli indeks</a>.</li>
<li><b>Buat indeks sendiri dengan ${ticker}</b>, dengan bobot pilihan Anda, dalam satu transaksi. Lihat <a href="${l.create}">cara membuat indeks</a>.</li>
<li><b>Tukarkan (redeem) indeks</b> untuk menerima saham-sahamnya, termasuk ${symbol}, langsung ke dompet Anda. Lihat <a href="${l.redeem}">cara kerja penukaran</a>.</li>
</ul>`,
  otherStocksH: 'Saham tokenisasi lain di Base',
  stockNotice: ({ name, symbol }) => `${name} tidak berafiliasi dengan Inphinity dan tidak mendukungnya. Baik ${symbol} maupun token indeks tidak memberi hak apa pun atas ${name}. Tidak tersedia untuk US person (warga atau penduduk AS). Tidak ada isi halaman ini yang merupakan penawaran atau nasihat investasi.`,
  buildWith: (ticker) => `Buat indeks dengan ${ticker}`,

  indexTitle: ({ name, symbol }) => [
    ...(name !== symbol ? [`Indeks saham ${name} (${symbol}) di Base | Inphinity`] : []),
    `Token indeks saham ${symbol} di Base | Inphinity`,
    `Token indeks ${symbol} | Inphinity`,
  ],
  indexDesc: ({ symbol, n, tickers }) => [
    `Token indeks saham ${symbol} di Base memuat ${n} saham tokenisasi: ${tickers}. Lihat bobot, biaya, rebalancing, dan harganya, lalu beli atau tukarkan.`,
    `Token indeks saham ${symbol} di Base memuat ${n} saham tokenisasi. Lihat bobot, biaya, rebalancing, dan harganya, lalu beli dengan USDC atau tukarkan.`,
    `Token indeks di Base yang memuat ${n} saham tokenisasi: bobot, biaya, rebalancing, dan harga.`,
  ],
  indexH1: ({ name, n }) => `${name}: indeks berisi ${n} saham tokenisasi`,
  indexEyebrow: 'Token indeks saham',
  indexLead: ({ symbol, tickers }) => `${symbol} adalah token indeks di Base yang vault-nya menyimpan ${tickers}. Satu token memuat seluruh keranjang; beli, jual, atau tukarkan dari dompet Anda sendiri.`,
  openInApp: (symbol) => `Buka ${symbol} di aplikasi`,
  buildOwn: 'Buat indeks sendiri',
  basketH: 'Isi keranjang',
  barLabel: (symbol) => `Bobot target ${symbol}`,
  factsH: 'Informasi utama',
  indexFacts: { price: 'Harga per token', change: 'Perubahan 24 jam', strength: 'Ukuran transaksi pada dampak harga 2%', volume: 'Volume 24 jam', fee: 'Biaya', rebalancing: 'Rebalancing', created: 'Dibuat', creator: 'Kreator', contract: 'Kontrak', trading: 'Trading' },
  feeValue: ({ fee, bankr, creator, holders }) => `${fee} per pembelian atau penjualan (Bankr ${bankr}, kreator ${creator}, pemegang ${holders})`,
  rebalanceOff: 'Nonaktif: bobot bergeser mengikuti harga',
  rebalanceManual: 'Manual: saat kreator mengusulkan bobot baru',
  rebalanceMonthly: 'Otomatis, setiap bulan',
  rebalanceDrift: (drift) => `Otomatis, saat suatu bobot bergeser ${drift}`,
  tradingOpen: 'Dibuka',
  tradingPaused: 'Dijeda sampai harga saham kembali terkini; penukaran (redeem) tetap bisa dilakukan',
  notAvailable: 'Tidak tersedia',
  indexHowH: (symbol) => `Cara membeli, menjual, atau menukarkan ${symbol}`,
  indexHowHtml: ({ symbol }, l) => `<p>Buka ${symbol} di aplikasi, hubungkan dompet di Base, lalu bayar dengan USDC: aplikasi menampilkan biaya dan dampak harganya sebelum dompet Anda menandatangani. Jual kembali ke USDC selama trading dibuka, atau tukarkan menjadi saham kapan saja. Langkah demi langkah: <a href="${l.buy}">cara membeli indeks</a> dan <a href="${l.redeem}">cara kerja penukaran</a>. Baru mengenal semua ini? Mulailah dari <a href="${l.whatIs}">apa itu token indeks</a>.</p>`,
  otherIndexesH: 'Indeks saham lain di Base',
  indexNotice: 'Indeks ini dibuat oleh kreator independen; Inphinity tidak meninjau atau merekomendasikan indeks. Perusahaan yang tercantum tidak berafiliasi dengan indeks ini dan tidak mendukungnya, dan token indeks tidak memberi hak apa pun atas perusahaan-perusahaan tersebut. Tidak tersedia untuk US person (warga atau penduduk AS). Tidak ada isi halaman ini yang merupakan penawaran atau nasihat investasi.',

  th: { stock: 'Saham', ticker: 'Ticker', source: 'Sumber harga', heldBy: 'Dimuat di', index: 'Indeks', stocks: 'Saham', weight: 'Bobot', target: 'Target', current: 'Saat ini', price: 'Harga', change: '24 jam' },
  indexCount: (n) => (n === 1 ? '1 indeks' : `${n} indeks`),

  stocksHubTitle: 'Saham tokenisasi di Base: daftar lengkap | Inphinity',
  stocksHubDesc: 'Semua saham tokenisasi di Base yang bisa dimuat indeks Inphinity, lengkap dengan sumber harga, kedalaman pool, dan token indeks yang memuatnya.',
  stocksHubH1: 'Saham tokenisasi di Base',
  stocksHubLeadHtml: (l) => `Semua saham tokenisasi yang bisa dimuat sebuah indeks di Inphinity, beserta asal harganya dan indeks mana yang memuatnya. Baru di sini? Baca <a href="${l.tokenized}">cara kerja saham tokenisasi di Base</a>.`,
  indexesHubTitle: 'Indeks saham di Base: daftar token indeks aktif | Inphinity',
  indexesHubDesc: 'Semua token indeks saham aktif di Base yang bisa Anda beli dengan USDC di Inphinity: isi keranjang, harga per token, dan perubahan 24 jam, plus tautan detail.',
  indexesHubH1: 'Token indeks saham di Base',
  indexesHubLeadHtml: (l) => `Semua indeks saham tokenisasi yang aktif di Base, dibuat oleh kreatornya dan dipegang di dompet Anda sendiri. Bandingkan isi keranjang dan biayanya, atau <a href="${l.create}">buat indeks sendiri</a>.`,
  noIndexes: 'Saat ini belum ada indeks saham yang aktif.',

  dataNote: (asOf) => `Data dari API Bankr dan price feed onchain, per ${asOf} UTC. Harga bisa tertunda.`,
}
