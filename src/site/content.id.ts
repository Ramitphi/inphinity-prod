/**
 * The marketing site in Bahasa Indonesia (DECISIONS §52), addressing the reader as "Anda". Same facts, structure,
 * ids and data-cta names as content.ts; links point at the Indonesian paths. Terms follow Indonesian crypto media:
 * "saham tokenisasi", "token indeks", "dompet", and English words such as onchain, swap, redeem and rebalancing.
 */

import { basketBar, learnHubBody, MAG7_PARTS, type SitePage } from './content.js'
import { pathOf, UI } from './i18n.js'

const UPDATED = '2026-12-10'

// ── Shared pieces ───────────────────────────────────────────────────────────────────────────────────────────────

const MAG7_BAR = basketBar(MAG7_PARTS, 'Contoh keranjang Mag 7')

const NOTICE = `<p class="s-notice">Inphinity tidak tersedia untuk US person (warga atau penduduk AS), maupun di Inggris dan wilayah yang terkena sanksi. Tidak ada isi halaman ini yang merupakan penawaran atau nasihat investasi. Token indeks tidak memberi hak apa pun atas perusahaan yang tercantum, dan nilainya dapat turun.</p>`

const APP_NOTE = `<p class="s-note">${UI.id.appNote}</p>`

// ── Landing ────────────────────────────────────────────────────────────────────────────────────────────────────

const LANDING_FAQ: NonNullable<SitePage['faq']> = [
  {
    q: 'Apa itu token indeks?',
    a: `<p>Satu token yang memuat sekeranjang saham. Di Inphinity, setiap indeks adalah token ERC-20 di Base yang vault-nya menyimpan 2 hingga 20 saham tokenisasi dengan bobot yang telah ditetapkan. Beli tokennya, dan Anda memegang bagian Anda dari seluruh keranjang; tukarkan (redeem), dan Anda menerima kembali bagian tersebut dari setiap saham. <a href="${pathOf('id', 'what-is')}">Selengkapnya tentang token indeks</a>.</p>`,
  },
  {
    q: 'Siapa yang bisa menggunakan Inphinity?',
    a: `<p>Siapa pun yang berusia 18 tahun ke atas dan berada di luar Amerika Serikat, Inggris, serta negara dan wilayah yang terkena sanksi. Aplikasi memeriksa lokasi Anda sebelum Anda membeli atau membuat indeks, dan meminta Anda mengonfirmasi bahwa Anda memenuhi syarat. Menjual dan menukarkan tetap terbuka di mana pun.</p>`,
  },
  {
    q: 'Apakah saya memiliki sahamnya?',
    a: `<p>Anda memiliki token indeks, yaitu klaim atas keranjang saham tokenisasi di dalam vault. Anda dapat menukarkannya kapan saja dengan bagian Anda dari saham tokenisasi tersebut. Token indeks tidak memberi Anda hak pemegang saham apa pun di perusahaan-perusahaan itu, seperti hak suara.</p>`,
  },
  {
    q: 'Berapa biayanya?',
    a: `<p>Setiap indeks memiliki biaya yang ditetapkan oleh kreatornya, dari 0,25% hingga 1,00%, yang dibayar saat Anda membeli atau menjual, ditambah dampak harga (price impact) di pool dan biaya gas jaringan Base (biasanya hanya beberapa sen dolar AS). Menukarkan token menjadi saham tidak dikenai biaya. Inphinity tidak menambahkan biaya sendiri.</p>`,
  },
  {
    q: 'Kapan saya bisa trading?',
    a: `<p>Pembelian dan penjualan berjalan selama harga saham masih terkini, yang mengikuti sesi pasar AS. Pada akhir pekan dan di luar sesi, trading dijeda agar tidak ada yang bertransaksi dengan harga yang sudah usang. Penukaran (redeem) bisa dilakukan kapan saja. <a href="${pathOf('id', 'redeem')}">Cara kerja penukaran</a>.</p>`,
  },
  {
    q: 'Dompet apa saja yang bisa dipakai?',
    a: `<p>Dompet apa pun di Base: MetaMask, Rainbow, Coinbase Wallet, aplikasi Base, dan dompet apa pun melalui WalletConnect. Anda memerlukan USDC di Base untuk membeli dan sedikit ETH di Base untuk biaya gas.</p>`,
  },
  {
    q: 'Apakah Inphinity menyimpan dana saya?',
    a: `<p>Tidak. Inphinity menyiapkan setiap transaksi, memeriksanya lewat simulasi, lalu dompet Anda yang menandatanganinya. Token indeks langsung masuk ke dompet Anda. Aplikasi ini tidak memegang kunci apa pun dan tidak men-deploy kontrak.</p>`,
  },
]

const landingBody = `<main id="main">
<section class="s-hero">
<div class="s-wrap">
<div class="s-k">Token indeks saham di Base</div>
<h1>Buat indeks saham tokenisasi Anda sendiri</h1>
<p class="s-lead">Satu token memuat seluruh keranjang saham. Pilih sahamnya dan bobotnya, luncurkan dalam satu transaksi, lalu beli, jual, atau tukarkan kembali menjadi saham, semuanya dari dompet Anda sendiri di Base.</p>
<div class="s-ctas"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="hero-open-app">Buka aplikasi</a><a class="s-btn s-btn-lg" href="/create" data-cta="hero-create">Buat indeks</a></div>
${APP_NOTE}
<div class="s-hero-bar">${MAG7_BAR}<div class="s-bar-foot"><span>Satu token · tujuh saham</span><span>Bobot sesuai kapitalisasi pasar</span></div></div>
</div>
</section>

<section class="s-sec" id="how" aria-labelledby="how-h">
<div class="s-wrap">
<div class="s-k">Cara kerja</div>
<h2 id="how-h">Dari keranjang saham menjadi satu token dalam tiga langkah</h2>
<ol class="s-steps">
<li><span class="s-n">01</span><h3>Pilih sahamnya</h3><p>Pilih 2 hingga 20 saham tokenisasi dan tentukan bobot masing-masing, mulai dari 1%. Atau mulai dari Mag 7 dengan bobot kapitalisasi pasar terkini.</p></li>
<li><span class="s-n">02</span><h3>Luncurkan dalam satu transaksi</h3><p>Beri nama, pilih cara rebalancing dan besar biayanya, lalu lakukan pembelian pertama. Dompet Anda yang menandatangani; indeks langsung aktif di Base.</p></li>
<li><span class="s-n">03</span><h3>Beli, jual, atau tukarkan</h3><p>Siapa pun yang memenuhi syarat dapat membeli indeks dengan USDC, menjualnya, atau menukarkannya dengan bagiannya dari setiap saham di dalam keranjang.</p></li>
</ol>
</div>
</section>

<section class="s-sec s-sec-wash" aria-labelledby="feat-h">
<div class="s-wrap">
<div class="s-k">Yang Anda dapatkan</div>
<h2 id="feat-h">Indeks yang Anda pegang sendiri</h2>
<div class="s-grid">
<article class="s-card"><h3>Satu token, seluruh keranjang</h3><p>Setiap indeks adalah token ERC-20 yang vault-nya menyimpan saham-saham tersebut. Sekali beli, Anda mendapatkan semuanya sesuai bobotnya.</p></article>
<article class="s-card"><h3>Mag 7 berbobot kapitalisasi pasar</h3><p>Preset sekali ketuk membobot tujuh perusahaan teknologi terbesar AS berdasarkan kapitalisasi pasar terkini: harga onchain dikali jumlah saham beredar.</p></article>
<article class="s-card"><h3>Tukarkan menjadi saham, kapan saja</h3><p>Tukarkan kembali token indeks dengan bagian Anda dari setiap saham tokenisasi di dalam vault. Gratis, dan tetap bisa dilakukan saat trading dijeda.</p></article>
<article class="s-card"><h3>Dompet Anda, kunci Anda</h3><p>Setiap transaksi disiapkan oleh aplikasi, diperiksa dulu lewat simulasi, lalu Anda tandatangani sendiri. Tidak ada aset yang disimpan atas nama Anda.</p></article>
<article class="s-card"><h3>Dapatkan bagian biaya sebagai kreator</h3><p>Tetapkan biaya indeks Anda dari 0,25% hingga 1%. Bankr mengambil 40% darinya; sisanya Anda bagi dengan para pemegang indeks Anda.</p></article>
<article class="s-card"><h3>Untung dan rugi langsung dari chain</h3><p>Halaman Portfolio menampilkan setiap posisi pada nilai terkininya, lengkap dengan harga perolehan (cost basis) serta untung atau rugi yang dihitung dari transaksi Anda sendiri di Base.</p></article>
</div>
</div>
</section>

<section class="s-sec" id="building" aria-labelledby="build-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">Apa yang kami bangun</div>
<h2 id="build-h">Investasi indeks di atas infrastruktur terbuka</h2>
<p>Indeks adalah cara kebanyakan orang memiliki pasar saham, tetapi aksesnya terhalang broker, batas negara, dan jam bursa. Saham tokenisasi di Base membuat komponen dasarnya dapat diprogram. Inphinity mengubahnya menjadi indeks yang dapat dibuat, dipegang, dipindahkan, dan ditukarkan oleh siapa pun yang memenuhi syarat, langsung dari dompet mereka sendiri.</p>
<p>Kami memulai di ETHGlobal Mumbai, lalu beralih ke token indeks Bankr di Base mainnet, sehingga setiap indeks memakai desain vault, likuiditas, dan mekanisme rebalancing yang sama, alih-alih kontrak tersendiri yang dibuat khusus.</p>
</div>
<div>
<ul class="s-list">
<li><b>Sudah aktif</b> Buat, beli, jual, dan tukarkan indeks saham di Base, dengan Mag 7 berbobot kapitalisasi pasar dan perhitungan untung-rugi onchain.</li>
<li><b>Tahap pengujian</b> Aplikasi iPhone native dengan widget di layar utama dan pembaruan harga live di layar kunci.</li>
<li><b>Dalam pengembangan</b> Pembelian berulang, harian, mingguan, atau bulanan, yang bisa Anda batalkan kapan saja.</li>
</ul>
</div>
</div>
</section>

<section class="s-sec s-sec-ink" aria-labelledby="rails-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">Di balik layar</div>
<h2 id="rails-h">Dibangun di atas token indeks Bankr dan saham tokenisasi di Base</h2>
<p>Setiap indeks adalah <a href="${pathOf('id', 'what-is')}">token indeks Bankr</a>: sebuah vault di Base yang menyimpan keranjang saham, diperdagangkan di pool Uniswap v4 melalui hook milik Bankr, menghitung harga sahamnya dengan feed Chainlink, dan melakukan rebalancing lewat lelang publik. Saham-sahamnya sendiri adalah <a href="${pathOf('id', 'tokenized')}">saham tokenisasi di Base</a>.</p>
</div>
<ul class="s-facts">
<li><span>Jaringan</span><b>Base mainnet</b></li>
<li><span>Keranjang</span><b>2 hingga 20 saham, masing-masing minimal 1%</b></li>
<li><span>Bayar dengan</span><b>USDC</b></li>
<li><span>Biaya indeks</span><b>0,25% hingga 1,00%, ditetapkan oleh kreator</b></li>
<li><span>Redeem</span><b>Gratis, kapan saja</b></li>
<li><span>Kustodi</span><b>Tidak ada: semua transaksi ditandatangani dompet Anda</b></li>
</ul>
</div>
</section>

<section class="s-sec" id="faq" aria-labelledby="faq-h">
<div class="s-wrap s-narrow">
<div class="s-k">Pertanyaan</div>
<h2 id="faq-h">Pertanyaan yang sering diajukan</h2>
FAQ_PLACEHOLDER
<p class="s-more">Baru mengenal semua ini? Mulailah dari <a href="${pathOf('id', 'learn')}">panduan Belajar</a>.</p>
</div>
</section>

<section class="s-sec s-final">
<div class="s-wrap s-narrow s-center">
<h2>Miliki keranjangnya, bukan sekadar satu ticker</h2>
<p class="s-lead">Jelajahi indeks saham yang aktif di Base, atau buat indeks Anda sendiri dalam satu transaksi.</p>
<div class="s-ctas s-ctas-center"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="final-open-app">Buka aplikasi</a><a class="s-btn s-btn-lg" href="/create" data-cta="final-create">Buat indeks</a></div>
${APP_NOTE}
${NOTICE}
</div>
</section>
</main>`

// ── Learn articles ─────────────────────────────────────────────────────────────────────────────────────────────

const whatIsIndexToken: SitePage = {
  key: 'what-is', lang: 'id',
  path: pathOf('id', 'what-is'),
  title: 'Apa itu token indeks saham? | Inphinity',
  description: 'Token indeks saham adalah satu token ERC-20 berisi sekeranjang saham tokenisasi. Cara kerjanya, biayanya, dan bedanya dengan membeli saham satu per satu.',
  h1: 'Apa itu token indeks saham?',
  short: 'Apa itu token indeks',
  kind: 'article', eyebrow: 'Dasar', published: '2026-12-10', updated: UPDATED,
  lead: 'Token indeks saham adalah satu token yang memuat sekeranjang saham tokenisasi dengan bobot yang telah ditetapkan. Memegangnya berarti memegang bagian Anda dari seluruh keranjang tersebut.',
  body: `<h2>Satu token, banyak saham</h2>
<p>Reksa dana indeks menggabungkan banyak perusahaan menjadi satu produk yang bisa Anda beli. Token indeks saham melakukan hal yang sama secara onchain. Di Inphinity, setiap indeks adalah token ERC-20 di Base yang ditopang oleh sebuah vault. Vault tersebut menyimpan 2 hingga 20 saham tokenisasi, masing-masing dengan bobot target minimal 1%.</p>
${MAG7_BAR}
<p>Saat Anda membeli token indeks, USDC Anda di-swap menjadi saham-saham dalam keranjang sesuai bobotnya, dan Anda menerima token indeks. Token Anda adalah bagian Anda atas seluruh isi vault.</p>

<h2>Cara harga ditentukan</h2>
<p>Nilai sebuah token indeks, yaitu nilai aset bersih (NAV), adalah nilai saham di dalam vault dibagi jumlah token indeks. Harga saham berasal dari price feed Chainlink di Base, atau dari harga yang ditandatangani Bankr untuk saham yang belum memiliki feed. Transaksi berjalan melalui pool Uniswap v4 dengan hook milik Bankr, yang menghitung harga setiap transaksi terhadap NAV tersebut, lalu menambahkan biaya indeks dan dampak harga (price impact) dari transaksi itu.</p>

<h2>Apa yang bisa Anda lakukan dengannya</h2>
<ul>
<li><b>Beli</b> dengan USDC dari dompet Anda sendiri.</li>
<li><b>Jual</b> kembali ke USDC selama trading dibuka.</li>
<li><b>Tukarkan (redeem)</b> dengan bagian Anda dari setiap saham di vault, kapan saja dan gratis. Lihat <a href="${pathOf('id', 'redeem')}">cara kerja penukaran</a>.</li>
<li><b>Pindahkan</b> seperti token lainnya: kirim ke dompet Anda yang lain atau gunakan di aplikasi lain di Base.</li>
</ul>

<h2>Bobot dan rebalancing</h2>
<p>Harga bergerak, sehingga bobot pun bergeser. Setiap indeks menentukan cara kembali ke bobot targetnya: otomatis setiap bulan, otomatis ketika suatu bobot bergeser melewati ambang batas, manual ketika kreator mengusulkan bobot baru, atau tidak sama sekali. Rebalancing berjalan melalui lelang publik di Base.</p>

<h2>Berapa biayanya</h2>
<p>Setiap indeks memiliki biaya yang ditetapkan oleh kreatornya, antara 0,25% dan 1,00%, yang dibayar pada setiap pembelian dan penjualan. Bankr mengambil 40% darinya, dan kreator membagi sisanya dengan para pemegang indeks. Selain itu, Anda membayar dampak harga di pool dan biaya gas Base, biasanya hanya beberapa sen dolar AS. Penukaran (redeem) gratis.</p>

<h2>Apa yang bukan token indeks</h2>
<p>Token indeks bukan saham di perusahaan yang dimuatnya dan tidak memberikan hak pemegang saham apa pun atas perusahaan tersebut. Token indeks bukan reksa dana yang diatur oleh regulator. Token ini tidak tersedia untuk US person (warga atau penduduk AS). Nilainya dapat turun, dan trading dijeda ketika harga saham tidak terkini. Baca <a href="/disclosures">dokumen pengungkapan (disclosures)</a> sebelum Anda bertransaksi.</p>`,
  related: [pathOf('id', 'tokenized'), pathOf('id', 'buy'), pathOf('id', 'vs-etfs')],
  faq: [
    { q: 'Apakah token indeks sama dengan ETF?', a: `<p>Tidak. Cara kerjanya mirip, yaitu satu produk yang memuat sekeranjang saham, tetapi ini adalah token di Base, bukan reksa dana yang tercatat di bursa. <a href="${pathOf('id', 'vs-etfs')}">Lihat perbedaannya</a>.</p>` },
    { q: 'Berapa banyak saham yang bisa dimuat satu indeks?', a: '<p>Antara 2 dan 20, masing-masing dengan bobot minimal 1%.</p>' },
  ],
}

const tokenizedStocks: SitePage = {
  key: 'tokenized', lang: 'id',
  path: pathOf('id', 'tokenized'),
  title: 'Saham tokenisasi di Base: cara kerjanya | Inphinity',
  description: 'Saham tokenisasi: token di Base yang mengikuti harga saham suatu perusahaan. Penentuan harga, jam trading, siapa yang boleh memegang, dan perannya di indeks.',
  h1: 'Saham tokenisasi di Base: cara kerjanya',
  short: 'Saham tokenisasi di Base',
  kind: 'article', eyebrow: 'Dasar', published: '2026-12-10', updated: UPDATED,
  lead: 'Saham tokenisasi (tokenized stock) adalah token di jaringan Base yang mengikuti harga saham perusahaan yang tercatat di bursa. Token inilah yang menjadi komponen dasar setiap indeks Inphinity.',
  body: `<h2>Apa itu saham tokenisasi</h2>
<p>Saham tokenisasi adalah token yang nilainya mengikuti harga saham satu perusahaan. Di Base, token ini bisa dipindahkan seperti token lainnya: Anda dapat menyimpannya di dompet, mengirimnya, dan menggunakannya di berbagai aplikasi. Indeks Inphinity memuat saham tokenisasi yang diterbitkan oleh Coinbase di Base.</p>

<h2>Cara penetapan harganya</h2>
<p>Setiap saham tokenisasi yang bisa dimuat sebuah indeks diberi harga oleh feed Chainlink di Base, atau oleh harga yang ditandatangani Bankr, yang mengikuti harga pasarnya selama sesi perdagangan. Indeks memakai feed ini untuk menilai keranjangnya dan menentukan harga transaksi. Jika sebuah feed belum diperbarui dalam beberapa waktu, misalnya saat akhir pekan, trading pada indeks yang memuat saham tersebut dijeda sampai feed itu diperbarui.</p>

<h2>Kapan diperdagangkan</h2>
<p>Token ini berada di jaringan yang tidak pernah tutup, tetapi harga acuannya berasal dari pasar AS. Karena itu, pembelian dan penjualan indeks mengikuti sesi pasar AS: dibuka saat harga masih terkini, dijeda saat tidak. Menukarkan indeks menjadi saham-sahamnya tidak memerlukan harga dan bisa dilakukan kapan saja.</p>

<h2>Siapa yang boleh memilikinya</h2>
<p>Saham tokenisasi dan indeks yang dibangun darinya tidak tersedia untuk US person (warga atau penduduk AS), dan Inphinity juga memblokir Inggris serta negara dan wilayah yang terkena sanksi. Memegang saham tokenisasi tidak sama dengan memegang saham perusahaannya; ketentuan dari penerbitnya menjelaskan apa yang diberikan dan tidak diberikan kepada Anda. Token indeks tidak memberi hak apa pun atas perusahaan-perusahaan tersebut.</p>

<h2>Mengapa dimasukkan ke dalam indeks</h2>
<p>Membeli sepuluh saham tokenisasi berarti sepuluh transaksi, sepuluh kali biaya, dan bobot yang harus Anda jaga sendiri. Indeks melakukannya dalam satu token: sekali beli, satu saldo, dan rebalancing diurus oleh indeks. Lihat <a href="${pathOf('id', 'what-is')}">apa itu token indeks</a>, atau <a href="${pathOf('id', 'create')}">buat indeks sendiri</a>.</p>

<h2>Saham apa saja yang tersedia</h2>
<p>Daftarnya bertambah seiring peluncuran saham tokenisasi baru di Base. Setiap saham memerlukan price feed yang berfungsi dan kedalaman pool yang cukup sebelum bisa dimuat dalam indeks. <a href="/stocks">Halaman Stocks</a> menampilkan saham yang bisa dipakai indeks saat ini, sumber harganya, dan seberapa besar transaksi yang bisa ditampung setiap pool.</p>`,
  related: [pathOf('id', 'what-is'), pathOf('id', 'mag7'), pathOf('id', 'buy')],
}

const howToBuy: SitePage = {
  key: 'buy', lang: 'id',
  path: pathOf('id', 'buy'),
  title: 'Cara beli indeks saham AS dengan kripto di Base | Inphinity',
  description: 'Langkah demi langkah: siapkan USDC dan sedikit ETH di Base, hubungkan dompet, pilih indeks, lalu beli dalam satu transaksi. Biaya dan hal yang perlu dicek dulu.',
  h1: 'Cara membeli indeks saham AS onchain dengan kripto',
  short: 'Cara membeli indeks',
  kind: 'article', eyebrow: 'Panduan', published: '2026-12-10', updated: UPDATED,
  lead: 'Anda memerlukan dompet di Base, sejumlah USDC, dan sedikit ETH untuk biaya gas. Setelah itu, membeli indeks hanya butuh satu atau dua konfirmasi di dompet Anda.',
  body: `<h2>Sebelum mulai</h2>
<ul>
<li><b>Dompet di Base.</b> MetaMask, Rainbow, Coinbase Wallet, aplikasi Base, atau dompet apa pun yang terhubung melalui WalletConnect.</li>
<li><b>USDC di Base</b> untuk pembeliannya.</li>
<li><b>Sedikit ETH di Base</b> untuk biaya gas. Satu pembelian biasanya hanya memakan beberapa sen dolar AS.</li>
<li><b>Syarat.</b> Anda harus berusia minimal 18 tahun, bukan US person (warga atau penduduk AS), dan tidak berada di Inggris atau wilayah yang terkena sanksi.</li>
</ul>
<p>Jika dompet Anda belum memiliki USDC atau ETH di Base, aplikasi akan menunjukkan cara mendapatkannya: membeli di exchange lalu mengirimnya ke Base, atau melakukan bridge dari jaringan lain.</p>

<h2>Langkah demi langkah</h2>
<ol>
<li><b>Buka aplikasi</b> di <a href="/indexes">inphinity.trade/indexes</a> dan hubungkan dompet Anda.</li>
<li><b>Pilih indeks.</b> Setiap kartu menampilkan isi keranjang, harga per token, dan pergerakan 24 jam terakhir. Buka salah satunya untuk melihat bobot, biaya, dan mode rebalancing-nya.</li>
<li><b>Masukkan jumlah dalam USDC.</b> Aplikasi menampilkan perkiraan jumlah token indeks yang Anda terima, biayanya, dan dampak harganya sebelum apa pun dikirim ke dompet Anda.</li>
<li><b>Konfirmasi langkah-langkahnya di dompet Anda.</b> Pada pembelian pertama, Anda menyetujui (approve) jumlah USDC yang persis dan mengizinkan router trading menggunakannya; lalu Anda mengonfirmasi pembelian. Pembelian berikutnya mungkin hanya memerlukan langkah terakhir.</li>
<li><b>Selesai.</b> Token indeks masuk ke dompet Anda. Halaman Portfolio menampilkan posisi tersebut pada nilai terkininya, lengkap dengan untung atau rugi dari transaksi Anda sendiri.</li>
</ol>

<h2>Yang Anda bayar</h2>
<p>Biaya indeks antara 0,25% dan 1,00%, dampak harga di pool, dan biaya gas. Aplikasi menolak transaksi yang total biayanya melebihi biaya indeks ditambah 1,5%, dan menetapkan batas slippage 1% agar harga yang bergerak tidak membuat transaksi Anda tereksekusi di harga yang buruk.</p>

<h2>Yang perlu dicek dulu</h2>
<ul>
<li><b>Apakah trading sedang dibuka?</b> Pembelian dan penjualan dijeda saat harga saham sudah usang, misalnya di akhir pekan. Penukaran (redeem) tetap bisa dilakukan.</li>
<li><b>Biaya dan isi keranjang.</b> Setiap indeks menampilkan bobot dan biayanya sebelum Anda membeli.</li>
<li><b>Kedalaman pool.</b> Pembelian besar menggerakkan harga lebih jauh. Kuotasi menampilkan dampak harganya sebelum Anda mengonfirmasi.</li>
</ul>

<h2>Setelah membeli</h2>
<p>Anda bisa menjual kembali ke USDC selama trading dibuka, atau <a href="${pathOf('id', 'redeem')}">menukarkannya menjadi saham</a> kapan saja. Jika Anda lebih suka memilih keranjang sendiri, <a href="${pathOf('id', 'create')}">buat indeks</a>.</p>`,
  related: [pathOf('id', 'redeem'), pathOf('id', 'create'), pathOf('id', 'what-is')],
  faq: [
    { q: 'Berapa nilai pembelian terkecil?', a: '<p>Tergantung indeksnya: setiap saham di keranjang memerlukan nilai transaksi minimum, sehingga indeks dengan lebih banyak saham memerlukan pembelian yang sedikit lebih besar. Aplikasi menampilkan jumlah minimumnya sebelum Anda mengetik.</p>' },
    { q: 'Mengapa dompet saya meminta lebih dari satu konfirmasi?', a: '<p>Pembelian pertama sebuah token menyetujui (approve) jumlah USDC yang persis dan mengizinkan router trading menggunakannya. Setiap langkah adalah transaksi terpisah yang ditandatangani dompet Anda.</p>' },
  ],
}

const howToCreate: SitePage = {
  key: 'create', lang: 'id',
  path: pathOf('id', 'create'),
  title: 'Cara membuat indeks saham sendiri di Base | Inphinity',
  description: 'Buat token indeks saham dalam satu transaksi: pilih 2–20 saham tokenisasi, atur bobot, rebalancing, dan biaya, lalu beli pertama kali. Arti setiap pilihan.',
  h1: 'Cara membuat indeks saham Anda sendiri',
  short: 'Cara membuat indeks',
  kind: 'article', eyebrow: 'Panduan', published: '2026-12-10', updated: UPDATED,
  lead: 'Membuat indeks hanya butuh beberapa menit dan satu rangkaian konfirmasi di dompet. Anda yang memilih isi keranjang dan aturannya; setelah itu indeks berada di Base dan bisa dibeli oleh siapa pun yang memenuhi syarat.',
  body: `<h2>1. Pilih keranjangnya</h2>
<p>Buka <a href="/create">Create</a> dan pilih 2 hingga 20 saham tokenisasi. Setiap kotak menampilkan kedalaman pool saham tersebut, yaitu transaksi terbesar yang bisa ditampung pool-nya pada dampak harga 2%, sehingga Anda bisa melihat saham mana yang mudah diperdagangkan.</p>
<p>Atur bobot setiap saham, mulai dari 1%, hingga totalnya 100%. Atau mulai dari preset: <b>Mag 7, live market cap</b> (Mag 7 menurut kapitalisasi pasar terkini), <b>Mag 7, equal</b> (Mag 7 berbobot sama), atau bobot sama untuk saham pilihan Anda. Lihat <a href="${pathOf('id', 'mag7')}">cara menghitung bobot Mag 7</a>.</p>

<h2>2. Beri nama dan tetapkan aturannya</h2>
<ul>
<li><b>Nama dan ticker.</b> Ticker harus belum dipakai; aplikasi memeriksanya saat Anda mengetik.</li>
<li><b>Rebalancing.</b> Otomatis setiap bulan; otomatis ketika suatu bobot bergeser melewati ambang batas yang Anda tetapkan; manual, ketika Anda mengusulkan bobot baru; atau nonaktif, sehingga bobot bergeser mengikuti harga.</li>
<li><b>Biaya indeks.</b> 0,25%, 0,50%, 0,75%, atau 1,00% pada setiap pembelian dan penjualan. Bankr mengambil 40% darinya.</li>
<li><b>Bagian pemegang.</b> Berapa banyak dari sisa biaya yang diberikan kepada para pemegang indeks. Sisanya menjadi milik Anda sebagai kreator.</li>
</ul>

<h2>3. Lakukan pembelian pertama</h2>
<p>Setiap indeks baru dimulai dengan pembelian pertama dari kreatornya, saat ini minimal US$100 dalam USDC. Token indeks dari pembelian itu dicetak (mint) untuk Anda dan dikunci selama 24 jam. Bankr juga mengambil biaya penyiapan kecil, sekitar US$1,20.</p>

<h2>4. Tinjau dan tandatangani</h2>
<p>Langkah peninjauan menampilkan isi keranjang, aturan, pembagian biaya, dan kuotasi dari Bankr. Sebelum dompet Anda terbuka, aplikasi mencocokkan setiap transaksi yang disiapkan Bankr dengan permintaan Anda dan berhenti jika ada yang berbeda. Dompet Anda lalu meminta Anda menyetujui jumlah USDC yang persis dan membuat indeks.</p>
<p>Sebagian dompet menampilkan peringatan "high-risk approval" (persetujuan berisiko tinggi) untuk kontrak factory indeks, karena kontrak itulah yang membuat setiap indeks. Aplikasi menjelaskan hal ini sebelum dompet terbuka.</p>

<h2>Setelah indeks aktif</h2>
<p>Indeks Anda memiliki halamannya sendiri dengan isi keranjang, harga, dan grafiknya. Bagikan tautannya; siapa pun yang memenuhi syarat bisa membeli, menjual, atau menukarkannya. Bagian biaya Anda terkumpul seiring orang bertransaksi, dan Anda bisa mengklaimnya dari Portfolio.</p>`,
  related: [pathOf('id', 'mag7'), pathOf('id', 'what-is'), pathOf('id', 'buy')],
  faq: [
    { q: 'Berapa biaya untuk membuat indeks?', a: '<p>Pembelian pertama, saat ini minimal US$100, yang menjadi token indeks di dompet Anda, ditambah biaya penyiapan Bankr sekitar US$1,20 dan biaya gas.</p>' },
    { q: 'Bisakah saya mengubah bobotnya nanti?', a: '<p>Dengan rebalancing manual, Anda mengusulkan bobot baru. Dengan mode otomatis, indeks kembali ke bobot targetnya dengan sendirinya.</p>' },
  ],
}

const redeem: SitePage = {
  key: 'redeem', lang: 'id',
  path: pathOf('id', 'redeem'),
  title: 'Menukarkan (redeem) token indeks menjadi saham | Inphinity',
  description: 'Redeem menukar token indeks Anda dengan bagian Anda dari setiap saham tokenisasi di keranjang. Gratis, tetap bisa saat trading dijeda, cukup dengan dompet Anda.',
  h1: 'Menukarkan (redeem) token indeks menjadi saham',
  short: 'Menukarkan (redeem)',
  kind: 'article', eyebrow: 'Panduan', published: '2026-12-10', updated: UPDATED,
  lead: 'Redeem membakar (burn) token indeks Anda dan mengirimkan bagian Anda dari setiap saham di dalam vault. Inilah jalan keluar Anda yang tidak bergantung pada buka-tutupnya pasar.',
  body: `<h2>Apa yang terjadi saat redeem</h2>
<p>Vault sebuah indeks menyimpan saham tokenisasi sungguhan. Saat Anda menukarkan (redeem), vault membakar token indeks Anda dan mentransfer bagian proporsional Anda dari setiap saham langsung ke dompet Anda. Pegang 1% dari token indeks, dapatkan 1% dari setiap saham di vault.</p>

<h2>Mengapa ini penting</h2>
<ul>
<li><b>Gratis.</b> Tanpa biaya indeks dan tanpa dampak harga; Anda hanya membayar gas.</li>
<li><b>Tetap bisa saat trading dijeda.</b> Pembelian dan penjualan berhenti saat harga saham sudah usang, misalnya di akhir pekan. Redeem tidak memerlukan harga, jadi tetap terbuka.</li>
<li><b>Tidak bergantung pada situs web mana pun.</b> Redeem memanggil kontrak indeks secara langsung. Inphinity dapat membaca dan menukarkan indeks langsung dari kontraknya meskipun API Bankr sedang tidak tersedia.</li>
</ul>

<h2>Cara redeem di Inphinity</h2>
<ol>
<li>Buka halaman indeks dari <a href="/indexes">Indexes</a> atau dari Portfolio.</li>
<li>Pilih <b>Redeem</b> dan masukkan jumlah token indeks yang ingin ditukarkan. Aplikasi menampilkan pratinjau saham apa saja yang akan Anda terima, secara persis.</li>
<li>Konfirmasi di dompet Anda. Saham-sahamnya masuk dalam transaksi yang sama.</li>
</ol>

<h2>Setelah redeem</h2>
<p>Anda memegang masing-masing saham tokenisasi di dompet Anda. Anda bisa menyimpannya, mengirimnya, atau menjualnya di tempat lain di Base. Redeem tersedia dari semua lokasi, termasuk di tempat pembelian diblokir.</p>

<h2>Redeem atau jual?</h2>
<p>Menjual mengubah token indeks menjadi USDC dalam satu langkah, tetapi dikenai biaya indeks dan dampak harga, dan hanya bisa dilakukan selama trading dibuka. Redeem gratis dan selalu terbuka, tetapi Anda menerima saham, bukan USDC.</p>`,
  related: [pathOf('id', 'what-is'), pathOf('id', 'tokenized'), pathOf('id', 'buy')],
}

const vsEtfs: SitePage = {
  key: 'vs-etfs', lang: 'id',
  path: pathOf('id', 'vs-etfs'),
  title: 'Token indeks vs ETF: apa bedanya? | Inphinity',
  description: 'Token indeks dan ETF sama-sama menggabungkan banyak saham dalam satu produk. Bedanya: kustodi, jam trading, akses, biaya, hak, dan siapa yang bisa membuatnya.',
  h1: 'Token indeks vs ETF: apa bedanya?',
  short: 'Token indeks vs ETF',
  kind: 'article', eyebrow: 'Perbandingan', published: '2026-12-10', updated: UPDATED,
  lead: 'Keduanya memberi Anda sekeranjang saham dalam satu produk. Bedanya ada pada tempat keranjang itu berada, siapa yang memegangnya, kapan diperdagangkan, dan siapa yang bisa membuatnya.',
  body: `<h2>Sekilas perbandingan</h2>
<div class="s-table-wrap"><table class="s-table">
<thead><tr><th scope="col"></th><th scope="col">Token indeks di Inphinity</th><th scope="col">ETF</th></tr></thead>
<tbody>
<tr><th scope="row">Yang Anda pegang</th><td>Token di dompet Anda sendiri, ditopang oleh vault berisi saham tokenisasi</td><td>Unit ETF yang disimpan melalui broker</td></tr>
<tr><th scope="row">Siapa yang bisa membuatnya</th><td>Siapa pun yang memenuhi syarat, dalam satu transaksi</td><td>Manajer investasi, setelah mendapat persetujuan regulator</td></tr>
<tr><th scope="row">Jam trading</th><td>Selama harga saham masih terkini, mengikuti sesi pasar AS; redeem kapan saja</td><td>Jam bursa</td></tr>
<tr><th scope="row">Biaya</th><td>0,25% hingga 1,00% per pembelian atau penjualan, ditetapkan oleh kreator; redeem gratis</td><td>Biaya tahunan (expense ratio) ditambah biaya broker</td></tr>
<tr><th scope="row">Cara keluar</th><td>Jual ke USDC, atau redeem sendiri menjadi saham</td><td>Jual melalui broker</td></tr>
<tr><th scope="row">Hak pemegang saham</th><td>Tidak ada atas perusahaan-perusahaannya</td><td>ETF yang memegang sahamnya; Anda memegang unit ETF</td></tr>
<tr><th scope="row">Regulasi</th><td>Bukan reksa dana yang diatur regulator; tidak untuk US person</td><td>Reksa dana yang diatur regulator</td></tr>
</tbody></table></div>

<h2>Kustodi</h2>
<p>Unit ETF tersimpan di rekening efek di broker. Token indeks tersimpan di dompet Anda sendiri, dan Anda bisa menukarkannya (redeem) menjadi saham di dalam vault tanpa perlu izin siapa pun. Ini memberi Anda kendali, sekaligus membuat Anda bertanggung jawab atas keamanan dompet Anda sendiri.</p>

<h2>Membuat sendiri</h2>
<p>Meluncurkan ETF membutuhkan manajer investasi, proses hukum, dan persetujuan. Token indeks di Inphinity cukup membutuhkan sekeranjang saham, beberapa pengaturan, dan pembelian pertama. Lihat <a href="${pathOf('id', 'create')}">cara membuatnya</a>.</p>

<h2>Cara kerja biayanya berbeda</h2>
<p>ETF memungut persentase tahunan selama Anda memegangnya. Token indeks memungut biayanya saat Anda membeli atau menjual, dan tidak ada biaya selama Anda memegang atau menukarkannya. Mana yang lebih murah bergantung pada seberapa sering Anda bertransaksi.</p>

<h2>Yang perlu diingat</h2>
<p>Token indeks masih baru. Token ini bergantung pada smart contract, price feed, dan likuiditas pool, dan tidak memberi hak apa pun atas perusahaan yang mendasarinya. Token indeks tidak tersedia untuk US person (warga atau penduduk AS). Baca <a href="/disclosures">dokumen pengungkapan (disclosures)</a> dan mulailah dengan jumlah kecil.</p>`,
  related: [pathOf('id', 'what-is'), pathOf('id', 'redeem'), pathOf('id', 'create')],
}

const mag7: SitePage = {
  key: 'mag7', lang: 'id',
  path: pathOf('id', 'mag7'),
  title: 'Indeks saham Magnificent 7 onchain di Base | Inphinity',
  description: 'Cara Inphinity membobot indeks Mag 7 dari saham tokenisasi sesuai kapitalisasi pasar terkini: harga onchain × saham beredar dari laporan SEC, dalam satu token.',
  h1: 'Indeks Magnificent 7 onchain, berbobot kapitalisasi pasar',
  short: 'Indeks Mag 7 onchain',
  kind: 'article', eyebrow: 'Indeks', published: '2026-12-10', updated: UPDATED,
  lead: '"Magnificent 7" adalah tujuh perusahaan teknologi terbesar AS berdasarkan nilai pasar. Inphinity dapat membangun indeks dari saham tokenisasi mereka dengan bobot kapitalisasi pasar terkini.',
  body: `<h2>Ketujuh perusahaan</h2>
<p>Apple, Microsoft, Nvidia, Alphabet, Amazon, Meta, dan Tesla. Bersama-sama, mereka mencakup porsi besar dari nilai pasar saham AS, itulah sebabnya banyak investor memantau mereka sebagai satu kelompok.</p>
${MAG7_BAR}
<p class="s-caption">Contoh bobot untuk ilustrasi. Bobot sebenarnya berubah mengikuti harga.</p>

<h2>Cara menghitung bobot kapitalisasi pasar</h2>
<ol>
<li><b>Harga:</b> harga terkini setiap perusahaan dari feed Chainlink-nya di Base.</li>
<li><b>Jumlah saham beredar:</b> dari laporan terbaru setiap perusahaan ke SEC.</li>
<li><b>Kapitalisasi pasar</b> = harga × jumlah saham. Bobot setiap perusahaan adalah porsinya dari total ketujuh perusahaan.</li>
<li><b>Pembulatan:</b> bobot dibulatkan ke basis poin utuh agar totalnya tepat 100%.</li>
</ol>
<p>Karena bobotnya mengikuti harga, indeks berbasis kapitalisasi pasar memakai rebalancing manual: Anda mengusulkan bobot terkini yang baru saat ingin memperbaruinya. Versi berbobot sama (<b>Mag 7, equal</b>) dapat melakukan rebalancing otomatis setiap bulan sebagai gantinya.</p>

<h2>Buat dalam satu transaksi</h2>
<p>Di <a href="/create">Create</a>, ketuk <b>Mag 7, live market cap</b>. Bobotnya terisi otomatis dari data terkini, Anda mengatur nama, biaya, dan pembelian pertama, lalu dompet Anda menandatanganinya. Lihat <a href="${pathOf('id', 'create')}">panduan lengkap membuat indeks</a>.</p>

<h2>Atau beli yang sudah ada</h2>
<p>Beberapa indeks Mag 7 sudah aktif di Base. <a href="/indexes">Jelajahi indeks</a> dan bandingkan bobot serta biayanya sebelum membeli.</p>

<p class="s-notice">Dicantumkannya sebuah perusahaan tidak berarti perusahaan tersebut mendukung atau berafiliasi dengan Inphinity, dan token indeks tidak memberi hak apa pun atas perusahaan-perusahaan ini.</p>`,
  related: [pathOf('id', 'create'), pathOf('id', 'tokenized'), pathOf('id', 'vs-etfs')],
}

export const LEARN_PAGES: SitePage[] = [whatIsIndexToken, tokenizedStocks, howToBuy, howToCreate, redeem, vsEtfs, mag7]

export const LEARN_HUB: SitePage = {
  key: 'learn', lang: 'id',
  path: pathOf('id', 'learn'),
  title: 'Panduan saham tokenisasi dan token indeks | Inphinity',
  description: 'Panduan singkat tentang token indeks saham dan saham tokenisasi di Base: apa itu, cara membeli, membuat, dan menukarkannya, serta bedanya dengan ETF.',
  h1: 'Belajar saham tokenisasi dan token indeks',
  kind: 'hub', eyebrow: 'Panduan', published: '2026-12-10', updated: UPDATED,
  lead: 'Panduan singkat dan mudah dipahami tentang token indeks dan saham tokenisasi di Base, serta cara melakukan berbagai hal di Inphinity.',
  body: learnHubBody(LEARN_PAGES, 'Panduan'),
}

export const LANDING: SitePage = {
  key: 'landing', lang: 'id',
  path: pathOf('id', 'landing'),
  title: 'Inphinity · Buat indeks saham tokenisasi Anda sendiri',
  description: 'Buat, beli, dan tukarkan token indeks berisi saham tokenisasi di Base, langsung dari dompet Anda. Satu token memuat seluruh keranjang. Tidak untuk US person.',
  h1: 'Buat indeks saham tokenisasi Anda sendiri',
  kind: 'landing', published: '2026-12-10', updated: UPDATED,
  body: landingBody,
  faq: LANDING_FAQ,
}

/** The Indonesian pages. Every language's pages: pages.ts. */
export const PAGES: SitePage[] = [LANDING, LEARN_HUB, ...LEARN_PAGES]
