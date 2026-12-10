/**
 * The marketing site in neutral Latin American Spanish, addressing the reader as "tú" (DECISIONS §52). Same pages,
 * facts and structure as content.ts; only the words and the internal links change. Facts must match the English
 * pages exactly, and the compliance lines (AGENTS.md) are kept: not for US persons, the UK or sanctioned regions; not
 * an offer or advice; no rights in the companies; no endorsement by Coinbase, Base, Bankr or any company; value can fall.
 */

import { basketBar, learnHubBody, MAG7_PARTS, type SitePage } from './content.js'
import { pathOf, UI } from './i18n.js'

const UPDATED = '2026-12-10'

// ── Shared pieces ───────────────────────────────────────────────────────────────────────────────────────────────

const MAG7_BAR = basketBar(MAG7_PARTS, 'Ejemplo de canasta de las 7 Magníficas')

const APP_NOTE = `<p class="s-note">${UI.es.appNote}</p>`

const NOTICE = `<p class="s-notice">Inphinity no está disponible para personas estadounidenses (US persons) ni en el Reino Unido ni en regiones sancionadas. Nada de lo que aparece aquí es una oferta ni asesoramiento. Los tokens de índice no otorgan derechos sobre las empresas listadas, y su valor puede caer.</p>`

// ── Landing ────────────────────────────────────────────────────────────────────────────────────────────────────

const LANDING_FAQ: NonNullable<SitePage['faq']> = [
  {
    q: '¿Qué es un token de índice?',
    a: `<p>Un solo token que contiene una canasta. En Inphinity, cada índice es un token ERC-20 en Base cuya bóveda (vault) contiene de 2 a 20 acciones tokenizadas con ponderaciones definidas. Si compras el token, tienes tu parte de toda la canasta; si lo canjeas, recibes esa parte de cada acción. <a href="${pathOf('es', 'what-is')}">Más sobre los tokens de índice</a>.</p>`,
  },
  {
    q: '¿Quién puede usar Inphinity?',
    a: `<p>Cualquier persona de 18 años o más que esté fuera de Estados Unidos, el Reino Unido y los países y regiones sancionados. La app verifica tu ubicación antes de una compra o de la creación de un índice, y te pide confirmar que cumples los requisitos. Vender y canjear siguen disponibles en todas partes.</p>`,
  },
  {
    q: '¿Las acciones son mías?',
    a: `<p>Lo que tienes son tokens de índice, que corresponden a una parte de la canasta de acciones tokenizadas de la bóveda. Puedes canjearlos en cualquier momento por tu porción de esas acciones tokenizadas. Los tokens de índice no te dan derechos de accionista en las empresas, como el derecho a voto.</p>`,
  },
  {
    q: '¿Cuánto cuesta?',
    a: `<p>Cada índice tiene una comisión que fija su creador, de 0,25% a 1,00%, y que se paga al comprar o vender. A eso se suman el impacto en el precio del pool y el gas de la red Base (normalmente unos centavos). Canjear por las acciones es gratis. Inphinity no cobra ninguna comisión propia.</p>`,
  },
  {
    q: '¿Cuándo puedo operar?',
    a: `<p>La compra y la venta funcionan mientras los precios de las acciones están actualizados, lo que sigue las sesiones del mercado de EE. UU. Los fines de semana y fuera de esas sesiones, el trading se pausa para que nadie opere a un precio desactualizado. Canjear funciona en cualquier momento. <a href="${pathOf('es', 'redeem')}">Cómo funciona el canje</a>.</p>`,
  },
  {
    q: '¿Qué billeteras funcionan?',
    a: `<p>Cualquier billetera en Base: MetaMask, Rainbow, Coinbase Wallet, la app de Base y cualquier billetera mediante WalletConnect. Necesitas USDC en Base para comprar y un poco de ETH en Base para el gas.</p>`,
  },
  {
    q: '¿Inphinity custodia mis fondos?',
    a: `<p>No. Inphinity prepara cada transacción, la verifica en una simulación y tu billetera la firma. Los tokens de índice van directo a tu billetera. La app no tiene claves privadas y no despliega contratos.</p>`,
  },
]

const landingBody = `<main id="main">
<section class="s-hero">
<div class="s-wrap">
<div class="s-k">Tokens de índice bursátil en Base</div>
<h1>Crea tu propio índice de acciones tokenizadas</h1>
<p class="s-lead">Un solo token contiene toda la canasta. Elige las acciones y sus ponderaciones, lánzalo en una sola transacción y luego cómpralo, véndelo o canjéalo por las acciones, todo desde tu propia billetera en Base.</p>
<div class="s-ctas"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="hero-open-app">Abrir la app</a><a class="s-btn s-btn-lg" href="/create" data-cta="hero-create">Crear un índice</a></div>
${APP_NOTE}
<div class="s-hero-bar">${MAG7_BAR}<div class="s-bar-foot"><span>Un token · siete acciones</span><span>Ponderado por capitalización de mercado</span></div></div>
</div>
</section>

<section class="s-sec" id="how" aria-labelledby="how-h">
<div class="s-wrap">
<div class="s-k">Cómo funciona</div>
<h2 id="how-h">De una canasta a un solo token en tres pasos</h2>
<ol class="s-steps">
<li><span class="s-n">01</span><h3>Elige las acciones</h3><p>Elige de 2 a 20 acciones tokenizadas y define la ponderación de cada una, desde 1%. O empieza con las 7 Magníficas, ponderadas por su capitalización de mercado en vivo.</p></li>
<li><span class="s-n">02</span><h3>Lánzalo en una sola transacción</h3><p>Ponle nombre, elige cómo se rebalancea y su comisión, y haz la primera compra. Tu billetera firma y el índice queda activo en Base.</p></li>
<li><span class="s-n">03</span><h3>Compra, vende o canjea</h3><p>Cualquier persona que cumpla los requisitos puede comprar el índice con USDC, venderlo o canjearlo por su porción de cada acción de la canasta.</p></li>
</ol>
</div>
</section>

<section class="s-sec s-sec-wash" aria-labelledby="feat-h">
<div class="s-wrap">
<div class="s-k">Qué obtienes</div>
<h2 id="feat-h">Un índice bajo tu propia custodia</h2>
<div class="s-grid">
<article class="s-card"><h3>Un token, toda la canasta</h3><p>Cada índice es un token ERC-20 cuya bóveda contiene las acciones. Con una sola compra obtienes todas, cada una con su ponderación.</p></article>
<article class="s-card"><h3>Las 7 Magníficas por capitalización</h3><p>Una opción predefinida pondera, con un solo toque, las siete mayores empresas tecnológicas de EE. UU. por su capitalización de mercado en vivo: precio onchain por acciones en circulación.</p></article>
<article class="s-card"><h3>Canjea por las acciones cuando quieras</h3><p>Cambia tus tokens de índice por tu porción de cada acción tokenizada de la bóveda. Es gratis y funciona incluso cuando el trading está en pausa.</p></article>
<article class="s-card"><h3>Tu billetera, tus claves</h3><p>La app prepara cada transacción, primero la verifica en una simulación y luego tú la firmas. Nadie guarda nada por ti.</p></article>
<article class="s-card"><h3>Gana como creador de índices</h3><p>Fija la comisión de tu índice entre 0,25% y 1%. Bankr se queda con el 40%; el resto lo repartes con los tenedores de tu índice.</p></article>
<article class="s-card"><h3>Ganancias y pérdidas desde la cadena</h3><p>La página Portfolio muestra cada posición a su valor actual, con el costo base y la ganancia o pérdida calculados a partir de tus propias operaciones en Base.</p></article>
</div>
</div>
</section>

<section class="s-sec" id="building" aria-labelledby="build-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">Qué estamos construyendo</div>
<h2 id="build-h">Inversión en índices sobre infraestructura abierta</h2>
<p>Los índices son la forma en que la mayoría de la gente invierte en la bolsa, pero dependen de brókers, fronteras y horarios de mercado. Las acciones tokenizadas en Base vuelven programables esas piezas básicas. Inphinity las convierte en índices que cualquier persona que cumpla los requisitos puede crear, tener, mover y canjear desde su propia billetera.</p>
<p>Empezamos en ETHGlobal Mumbai y pasamos a los tokens de índice de Bankr en Base mainnet, así que todos los índices comparten el mismo diseño de bóveda, la misma liquidez y el mismo rebalanceo, en lugar de depender de un contrato hecho a medida.</p>
</div>
<div>
<ul class="s-list">
<li><b>Disponible</b> Crea, compra, vende y canjea índices bursátiles en Base, con las 7 Magníficas por capitalización de mercado y ganancias y pérdidas onchain.</li>
<li><b>En pruebas</b> Una app nativa para iPhone con widgets en la pantalla de inicio y precios actualizados en vivo en la pantalla de bloqueo.</li>
<li><b>En desarrollo</b> Compras recurrentes, diarias, semanales o mensuales, que puedes cancelar cuando quieras.</li>
</ul>
</div>
</div>
</section>

<section class="s-sec s-sec-ink" aria-labelledby="rails-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">Por dentro</div>
<h2 id="rails-h">Hecho con tokens de índice de Bankr y acciones tokenizadas en Base</h2>
<p>Cada índice es un <a href="${pathOf('es', 'what-is')}">token de índice de Bankr</a>: una bóveda en Base que contiene la canasta, se negocia en un pool de Uniswap v4 a través del hook de Bankr, toma los precios de sus acciones de feeds de Chainlink y se rebalancea mediante subastas públicas. Las acciones en sí son <a href="${pathOf('es', 'tokenized')}">acciones tokenizadas en Base</a>.</p>
</div>
<ul class="s-facts">
<li><span>Red</span><b>Base mainnet</b></li>
<li><span>Canasta</span><b>De 2 a 20 acciones, 1% o más cada una</b></li>
<li><span>Pagas con</span><b>USDC</b></li>
<li><span>Comisión del índice</span><b>De 0,25% a 1,00%, la fija el creador</b></li>
<li><span>Canje</span><b>Gratis, en cualquier momento</b></li>
<li><span>Custodia</span><b>Ninguna: tu billetera firma todo</b></li>
</ul>
</div>
</section>

<section class="s-sec" id="faq" aria-labelledby="faq-h">
<div class="s-wrap s-narrow">
<div class="s-k">Preguntas</div>
<h2 id="faq-h">Preguntas frecuentes</h2>
FAQ_PLACEHOLDER
<p class="s-more">¿Primera vez aquí? Empieza por <a href="${pathOf('es', 'learn')}">las guías de Aprende</a>.</p>
</div>
</section>

<section class="s-sec s-final">
<div class="s-wrap s-narrow s-center">
<h2>Toda la canasta, no solo un ticker</h2>
<p class="s-lead">Explora índices bursátiles en vivo en Base, o crea el tuyo en una sola transacción.</p>
<div class="s-ctas s-ctas-center"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="final-open-app">Abrir la app</a><a class="s-btn s-btn-lg" href="/create" data-cta="final-create">Crear un índice</a></div>
${APP_NOTE}
${NOTICE}
</div>
</section>
</main>`

// ── Learn articles ─────────────────────────────────────────────────────────────────────────────────────────────

const whatIsIndexToken: SitePage = {
  key: 'what-is', lang: 'es',
  path: pathOf('es', 'what-is'),
  title: '¿Qué es un token de índice bursátil? | Inphinity',
  description: 'Un token de índice bursátil es un token ERC-20 con una canasta de acciones tokenizadas. Cómo funciona, su costo y en qué difiere de comprar acciones sueltas.',
  h1: '¿Qué es un token de índice bursátil?',
  short: 'Qué es un token de índice',
  kind: 'article', eyebrow: 'Conceptos básicos', published: '2026-12-10', updated: UPDATED,
  lead: 'Un token de índice bursátil es un solo token que contiene una canasta de acciones tokenizadas con ponderaciones definidas. Tenerlo significa tener tu parte de toda la canasta.',
  body: `<h2>Un token, muchas acciones</h2>
<p>Un fondo indexado agrupa muchas empresas en un solo producto que puedes comprar. Un token de índice bursátil hace lo mismo onchain. En Inphinity, cada índice es un token ERC-20 en Base respaldado por una bóveda (vault). La bóveda contiene entre 2 y 20 acciones tokenizadas, cada una con una ponderación objetivo de al menos 1%.</p>
${MAG7_BAR}
<p>Cuando compras el token de índice, tus USDC se intercambian por la canasta según esas ponderaciones y recibes tokens de índice. Tus tokens son tu parte de todo lo que hay en la bóveda.</p>

<h2>Cómo se fija el precio</h2>
<p>El valor de un token de índice, su valor liquidativo (NAV), es el valor de las acciones de su bóveda dividido entre la cantidad de tokens de índice. Los precios de las acciones vienen de los feeds de precios de Chainlink en Base, o de precios que firma Bankr para las acciones que no tienen feed. Las operaciones pasan por un pool de Uniswap v4 con el hook de Bankr, que valora cada operación según ese NAV y le suma la comisión del índice y el impacto de la operación en el precio.</p>

<h2>Qué puedes hacer con él</h2>
<ul>
<li><b>Comprarlo</b> con USDC desde tu propia billetera.</li>
<li><b>Venderlo</b> por USDC mientras el trading está abierto.</li>
<li><b>Canjearlo</b> por tu porción de cada acción de la bóveda, en cualquier momento y gratis. Mira <a href="${pathOf('es', 'redeem')}">cómo funciona el canje</a>.</li>
<li><b>Moverlo</b> como cualquier token: envíalo a otra billetera tuya o úsalo en otras apps de Base.</li>
</ul>

<h2>Ponderaciones y rebalanceo</h2>
<p>Los precios se mueven, así que las ponderaciones se desvían. Cada índice elige cómo vuelve a sus objetivos: automáticamente cada mes, automáticamente cuando una ponderación se desvía más allá de un umbral, manualmente cuando el creador propone nuevas ponderaciones, o nunca. El rebalanceo se hace mediante subastas públicas en Base.</p>

<h2>Cuánto cuesta</h2>
<p>Cada índice tiene una comisión que fija su creador, entre 0,25% y 1,00%, y que se paga en cada compra y en cada venta. Bankr se queda con el 40% y el creador reparte el resto con los tenedores del índice. Además, pagas el impacto en el precio del pool y el gas de Base, normalmente unos pocos centavos. Canjear es gratis.</p>

<h2>Lo que no es</h2>
<p>Un token de índice no es una acción de las empresas que contiene y no da derechos de accionista sobre ellas. No es un fondo regulado. No está disponible para personas estadounidenses (US persons). Su valor puede caer, y el trading se pausa cuando los precios de las acciones no están actualizados. Lee los <a href="/disclosures">avisos legales</a> antes de operar.</p>`,
  related: [pathOf('es', 'tokenized'), pathOf('es', 'buy'), pathOf('es', 'vs-etfs')],
  faq: [
    { q: '¿Un token de índice es lo mismo que un ETF?', a: `<p>No. Funciona de forma parecida, un solo producto que contiene una canasta, pero es un token en Base y no un fondo cotizado en bolsa. <a href="${pathOf('es', 'vs-etfs')}">Mira las diferencias</a>.</p>` },
    { q: '¿Cuántas acciones puede contener un índice?', a: '<p>Entre 2 y 20, cada una con una ponderación de al menos 1%.</p>' },
  ],
}

const tokenizedStocks: SitePage = {
  key: 'tokenized', lang: 'es',
  path: pathOf('es', 'tokenized'),
  title: 'Acciones tokenizadas en Base: cómo funcionan | Inphinity',
  description: 'Acciones tokenizadas: tokens en Base que siguen el precio de una acción. Cómo se valoran, cuándo operan, quién puede tenerlas y cómo las usan los índices.',
  h1: 'Acciones tokenizadas en Base: cómo funcionan',
  short: 'Acciones tokenizadas en Base',
  kind: 'article', eyebrow: 'Conceptos básicos', published: '2026-12-10', updated: UPDATED,
  lead: 'Las acciones tokenizadas son tokens en la red Base que siguen el precio de las acciones de una empresa que cotiza en bolsa. Son las piezas con las que se construye cada índice de Inphinity.',
  body: `<h2>Qué es una acción tokenizada</h2>
<p>Una acción tokenizada es un token cuyo valor sigue el precio de la acción de una empresa. En Base, estos tokens se mueven como cualquier otro token: puedes tenerlos en tu billetera, enviarlos y usarlos en apps. Los índices de Inphinity contienen acciones tokenizadas emitidas por Coinbase en Base.</p>

<h2>Cómo se valoran</h2>
<p>El precio de cada acción tokenizada que puede contener un índice viene de un feed de Chainlink en Base, o de un precio que firma Bankr, y sigue su precio de mercado durante las sesiones bursátiles. Los índices usan estos feeds para valorar sus canastas y fijar el precio de las operaciones. Cuando un feed no se ha actualizado hace poco, por ejemplo durante un fin de semana, el trading de los índices que contienen esa acción se pausa hasta que se actualice.</p>

<h2>Cuándo operan</h2>
<p>Los tokens viven en una red que nunca cierra, pero sus precios de referencia vienen de los mercados de EE. UU. Por eso, la compra y venta de índices sigue las sesiones del mercado estadounidense: abierta cuando los precios están actualizados, en pausa cuando no lo están. Canjear un índice por sus acciones no requiere un precio y funciona en cualquier momento.</p>

<h2>Quién puede tenerlas</h2>
<p>Las acciones tokenizadas y los índices creados con ellas no están disponibles para personas estadounidenses (US persons), e Inphinity también bloquea el Reino Unido y los países y regiones sancionados. Tener una acción tokenizada no es lo mismo que tener acciones de la empresa; los términos del emisor indican qué te da y qué no. Los tokens de índice no otorgan derechos sobre las empresas.</p>

<h2>Por qué ponerlas en un índice</h2>
<p>Comprar diez acciones tokenizadas implica diez operaciones, diez comisiones y unas ponderaciones que tienes que mantener tú. Un índice lo resuelve en un solo token: una compra, un saldo y el rebalanceo a cargo del índice. Mira <a href="${pathOf('es', 'what-is')}">qué es un token de índice</a> o <a href="${pathOf('es', 'create')}">crea el tuyo</a>.</p>

<h2>Qué acciones hay disponibles</h2>
<p>La lista crece a medida que se lanzan nuevas acciones tokenizadas en Base. Cada una necesita un feed de precios que funcione y suficiente profundidad en su pool antes de que un índice pueda incluirla. La página <a href="/stocks">Stocks</a> muestra las que un índice puede usar hoy, su fuente de precio y cuánto puede absorber cada pool.</p>`,
  related: [pathOf('es', 'what-is'), pathOf('es', 'mag7'), pathOf('es', 'buy')],
}

const howToBuy: SitePage = {
  key: 'buy', lang: 'es',
  path: pathOf('es', 'buy'),
  title: 'Cómo comprar un índice bursátil con cripto | Inphinity',
  description: 'Paso a paso: consigue USDC y un poco de ETH en Base, conecta tu billetera, elige un índice y cómpralo en una transacción. Qué pagas y qué revisar antes.',
  h1: 'Cómo comprar un índice bursátil onchain',
  short: 'Cómo comprar un índice',
  kind: 'article', eyebrow: 'Guía', published: '2026-12-10', updated: UPDATED,
  lead: 'Necesitas una billetera en Base, algo de USDC y un poco de ETH para el gas. Con eso, comprar acciones tokenizadas con cripto a través de un índice es cuestión de una o dos confirmaciones en tu billetera.',
  body: `<h2>Antes de empezar</h2>
<ul>
<li><b>Una billetera en Base.</b> MetaMask, Rainbow, Coinbase Wallet, la app de Base o cualquier billetera que se conecte mediante WalletConnect.</li>
<li><b>USDC en Base</b> para la compra en sí.</li>
<li><b>Un poco de ETH en Base</b> para el gas. Una compra suele costar unos centavos.</li>
<li><b>Requisitos.</b> Debes tener 18 años o más, no ser una persona estadounidense (US person) y no estar en el Reino Unido ni en una región sancionada.</li>
</ul>
<p>Si tu billetera no tiene USDC ni ETH en Base, la app te muestra cómo conseguirlos: comprándolos en un exchange y enviándolos a Base, o pasándolos con un bridge (puente) desde otra red.</p>

<h2>Paso a paso</h2>
<ol>
<li><b>Abre la app</b> en <a href="/indexes">inphinity.trade/indexes</a> y conecta tu billetera.</li>
<li><b>Elige un índice.</b> Cada tarjeta muestra la canasta, el precio por token y las últimas 24 horas. Abre uno para ver sus ponderaciones, su comisión y su rebalanceo.</li>
<li><b>Ingresa un monto en USDC.</b> La app te cotiza cuántos tokens de índice recibes, la comisión y el impacto en el precio antes de que llegue nada a tu billetera.</li>
<li><b>Confirma los pasos en tu billetera.</b> La primera vez, apruebas el monto exacto de USDC y autorizas al router de trading a usarlo; luego confirmas la compra. Las compras siguientes pueden necesitar solo el último paso.</li>
<li><b>Listo.</b> Los tokens de índice llegan a tu billetera. La página Portfolio muestra la posición a su valor actual, con la ganancia o pérdida calculada a partir de tus propias operaciones.</li>
</ol>

<h2>Qué pagas</h2>
<p>La comisión del índice, entre 0,25% y 1,00%, el impacto en el precio del pool y el gas. La app rechaza una operación cuyo costo total supere la comisión más 1,5%, y fija un mínimo a recibir de 1% por debajo de la cotización, para que un precio en movimiento no te deje con una mala ejecución.</p>

<h2>Qué revisar primero</h2>
<ul>
<li><b>¿Está abierto el trading?</b> La compra y la venta se pausan cuando los precios de las acciones están desactualizados, como los fines de semana. Canjear sigue funcionando.</li>
<li><b>La comisión y la canasta.</b> Cada índice muestra sus ponderaciones y su comisión antes de que compres.</li>
<li><b>La profundidad del pool.</b> Las compras grandes mueven más el precio. La cotización muestra el impacto antes de que confirmes.</li>
</ul>

<h2>Después de comprar</h2>
<p>Puedes vender por USDC mientras el trading está abierto, o <a href="${pathOf('es', 'redeem')}">canjear por las acciones</a> en cualquier momento. Si prefieres elegir tu propia canasta, <a href="${pathOf('es', 'create')}">crea un índice</a>.</p>`,
  related: [pathOf('es', 'redeem'), pathOf('es', 'create'), pathOf('es', 'what-is')],
  faq: [
    { q: '¿Cuál es la compra mínima?', a: '<p>Depende del índice: cada acción de la canasta necesita una operación mínima, así que un índice con más acciones requiere una compra un poco mayor. La app muestra el mínimo antes de que escribas el monto.</p>' },
    { q: '¿Por qué mi billetera pide más de una confirmación?', a: '<p>La primera compra de un token aprueba el monto exacto de USDC y permite que el router de trading lo use. Cada paso es una transacción aparte que firma tu billetera.</p>' },
  ],
}

const howToCreate: SitePage = {
  key: 'create', lang: 'es',
  path: pathOf('es', 'create'),
  title: 'Cómo crear tu propio índice bursátil en Base | Inphinity',
  description: 'Crea un token de índice bursátil en una transacción: elige de 2 a 20 acciones tokenizadas, define ponderaciones, rebalanceo y comisión, y haz la primera compra.',
  h1: 'Cómo crear tu propio índice bursátil',
  short: 'Cómo crear un índice',
  kind: 'article', eyebrow: 'Guía', published: '2026-12-10', updated: UPDATED,
  lead: 'Crear un índice toma unos minutos y una sola ronda de confirmaciones en tu billetera. Tú eliges la canasta y las reglas; después, el índice vive en Base y cualquier persona que cumpla los requisitos puede comprarlo.',
  body: `<h2>1. Elige la canasta</h2>
<p>Abre <a href="/create">Create</a> y elige entre 2 y 20 acciones tokenizadas. Cada tarjeta muestra la profundidad del pool de la acción, es decir, la operación más grande que su pool admite con un impacto en el precio de 2%, para que veas qué acciones se negocian con facilidad.</p>
<p>Define cada ponderación, desde 1%, de modo que sumen 100%. O empieza con una opción predefinida: <b>Mag 7, live market cap</b> (las 7 Magníficas por capitalización en vivo), <b>Mag 7, equal</b> (las 7 Magníficas con ponderación igual) o ponderaciones iguales entre las acciones que elijas. Mira <a href="${pathOf('es', 'mag7')}">cómo se calculan las ponderaciones de las 7 Magníficas</a>.</p>

<h2>2. Ponle nombre y define las reglas</h2>
<ul>
<li><b>Nombre y ticker.</b> El ticker debe estar libre; la app lo verifica mientras escribes.</li>
<li><b>Rebalanceo.</b> Automático cada mes; automático cuando una ponderación se desvía más allá de un umbral que tú defines; manual, cuando propones nuevas ponderaciones; o desactivado, para que las ponderaciones se muevan con los precios.</li>
<li><b>Comisión del índice.</b> 0,25%, 0,50%, 0,75% o 1,00% en cada compra y venta. Bankr se queda con el 40%.</li>
<li><b>Parte de los tenedores.</b> Cuánto de la comisión restante va a los tenedores del índice. Tú te quedas con el resto como creador.</li>
</ul>

<h2>3. Haz la primera compra</h2>
<p>Cada índice nuevo empieza con una primera compra de su creador, actualmente de al menos US$100 en USDC. Esos tokens de índice se acuñan directamente a tu billetera y quedan bloqueados durante 24 horas. Bankr también cobra un pequeño monto de configuración, de unos US$1,20.</p>

<h2>4. Revisa y firma</h2>
<p>El paso de revisión muestra la canasta, las reglas, el reparto de la comisión y la cotización de Bankr. Antes de que se abra tu billetera, la app compara cada transacción que prepara Bankr con lo que pediste y se detiene si algo no coincide. Luego tu billetera te pide aprobar el monto exacto de USDC y crear el índice.</p>
<p>Algunas billeteras muestran una advertencia de "aprobación de alto riesgo" (high-risk approval) para el contrato factory de índices, porque es el que crea todos los índices. La app lo explica antes de que se abra la billetera.</p>

<h2>Cuando ya está activo</h2>
<p>Tu índice tiene su propia página con su canasta, su precio y su gráfico. Comparte el enlace; cualquier persona que cumpla los requisitos puede comprarlo, venderlo o canjearlo. Tu parte de las comisiones se acumula a medida que la gente opera, y la reclamas desde Portfolio.</p>`,
  related: [pathOf('es', 'mag7'), pathOf('es', 'what-is'), pathOf('es', 'buy')],
  faq: [
    { q: '¿Cuánto cuesta crear un índice?', a: '<p>La primera compra, actualmente de al menos US$100, que se convierte en tokens de índice en tu billetera, más el monto de configuración de Bankr, de unos US$1,20, y el gas.</p>' },
    { q: '¿Puedo cambiar las ponderaciones después?', a: '<p>Con el rebalanceo manual, propones nuevas ponderaciones. Con los modos automáticos, el índice vuelve solo a sus objetivos.</p>' },
  ],
}

const redeem: SitePage = {
  key: 'redeem', lang: 'es',
  path: pathOf('es', 'redeem'),
  title: 'Canjea tokens de índice por acciones tokenizadas | Inphinity',
  description: 'Canjear cambia tus tokens de índice por tu parte de cada acción tokenizada de la canasta. Es gratis, funciona con el trading en pausa y solo pide tu billetera.',
  h1: 'Cómo canjear tokens de índice por las acciones tokenizadas',
  short: 'Canje',
  kind: 'article', eyebrow: 'Guía', published: '2026-12-10', updated: UPDATED,
  lead: 'Al canjear, se queman tus tokens de índice y recibes tu parte de cada acción de la bóveda. Es tu salida, y no depende de que haya un mercado abierto.',
  body: `<h2>Qué hace el canje</h2>
<p>La bóveda de un índice contiene acciones tokenizadas reales. Cuando canjeas, la bóveda quema tus tokens de índice y transfiere tu porción proporcional de cada acción directamente a tu billetera. Si tienes el 1% de los tokens de índice, recibes el 1% de cada acción de la bóveda.</p>

<h2>Por qué importa</h2>
<ul>
<li><b>Es gratis.</b> Sin comisión del índice y sin impacto en el precio; solo pagas el gas.</li>
<li><b>Funciona cuando el trading está en pausa.</b> La compra y la venta se detienen cuando los precios de las acciones están desactualizados, como los fines de semana. El canje no necesita un precio, así que sigue disponible.</li>
<li><b>No depende de ningún sitio web.</b> El canje llama directamente al contrato del índice. Inphinity puede leer y canjear un índice directamente desde el contrato aunque la API de Bankr no esté disponible.</li>
</ul>

<h2>Cómo canjear en Inphinity</h2>
<ol>
<li>Abre la página del índice desde <a href="/indexes">Indexes</a> o desde Portfolio.</li>
<li>Elige <b>Redeem</b> e ingresa cuántos tokens de índice quieres canjear. La app te muestra de antemano exactamente qué acciones vas a recibir.</li>
<li>Confirma en tu billetera. Las acciones llegan en la misma transacción.</li>
</ol>

<h2>Después de canjear</h2>
<p>Tienes las acciones tokenizadas individuales en tu billetera. Puedes conservarlas, enviarlas o venderlas en otro lugar de Base. El canje está disponible desde cualquier ubicación, incluso donde la compra está bloqueada.</p>

<h2>¿Canjear o vender?</h2>
<p>Vender convierte los tokens de índice en USDC en un solo paso, pero pagas la comisión y el impacto en el precio, y solo funciona mientras el trading está abierto. Canjear es gratis y siempre está disponible, pero te da las acciones en lugar de USDC.</p>`,
  related: [pathOf('es', 'what-is'), pathOf('es', 'tokenized'), pathOf('es', 'buy')],
}

const vsEtfs: SitePage = {
  key: 'vs-etfs', lang: 'es',
  path: pathOf('es', 'vs-etfs'),
  title: 'Tokens de índice vs. ETF: en qué se diferencian | Inphinity',
  description: 'Tokens de índice y ETF agrupan muchas acciones en un solo producto. Cómo difieren en custodia, horarios, acceso, comisiones, derechos y quién puede crearlos.',
  h1: 'Tokens de índice vs. ETF: en qué se diferencian',
  short: 'Tokens de índice vs. ETF',
  kind: 'article', eyebrow: 'Comparativa', published: '2026-12-10', updated: UPDATED,
  lead: 'Ambos te dan una canasta en un solo producto. Se diferencian en dónde está la canasta, quién la custodia, cuándo se negocia y quién puede crear uno.',
  body: `<h2>De un vistazo</h2>
<div class="s-table-wrap"><table class="s-table">
<thead><tr><th scope="col"></th><th scope="col">Token de índice en Inphinity</th><th scope="col">ETF</th></tr></thead>
<tbody>
<tr><th scope="row">Qué tienes</th><td>Un token en tu propia billetera, respaldado por una bóveda de acciones tokenizadas</td><td>Participaciones de un fondo, a través de un bróker</td></tr>
<tr><th scope="row">Quién puede crear uno</th><td>Cualquier persona que cumpla los requisitos, en una sola transacción</td><td>Gestoras de fondos, tras la aprobación regulatoria</td></tr>
<tr><th scope="row">Horario de operación</th><td>Mientras los precios de las acciones están actualizados, según las sesiones de EE. UU.; canje en cualquier momento</td><td>Horario de la bolsa</td></tr>
<tr><th scope="row">Comisiones</th><td>De 0,25% a 1,00% por compra o venta, fijada por el creador; canje gratis</td><td>Comisión anual de gestión (expense ratio) más los costos del bróker</td></tr>
<tr><th scope="row">Salida</th><td>Vender por USDC, o canjear tú mismo por las acciones</td><td>Vender a través de un bróker</td></tr>
<tr><th scope="row">Derechos de accionista</th><td>Ninguno sobre las empresas</td><td>El fondo tiene las acciones; tú tienes participaciones del fondo</td></tr>
<tr><th scope="row">Regulación</th><td>No es un fondo regulado; no disponible para personas estadounidenses (US persons)</td><td>Fondo regulado</td></tr>
</tbody></table></div>

<h2>Custodia</h2>
<p>Una participación de un ETF está en una cuenta de corretaje. Un token de índice está en tu propia billetera, y puedes canjearlo por las acciones de la bóveda sin pedirle permiso a nadie. Eso te da el control, y también te hace responsable de la seguridad de tu billetera.</p>

<h2>Crear el tuyo</h2>
<p>Lanzar un ETF requiere una gestora de fondos, trabajo legal y una aprobación. Un token de índice en Inphinity requiere una canasta, algunos ajustes y una primera compra. Mira <a href="${pathOf('es', 'create')}">cómo crear uno</a>.</p>

<h2>Los costos funcionan distinto</h2>
<p>Los ETF cobran un porcentaje anual mientras los tienes. Los tokens de índice cobran su comisión cuando compras o vendes, y nada mientras los tienes ni cuando los canjeas. Cuál sale más barato depende de cuánto operes.</p>

<h2>Qué tener en cuenta</h2>
<p>Los tokens de índice son nuevos. Dependen de contratos inteligentes, feeds de precios y la liquidez de los pools, y no otorgan derechos sobre las empresas subyacentes. No están disponibles para personas estadounidenses (US persons). Lee los <a href="/disclosures">avisos legales</a> y empieza con poco.</p>`,
  related: [pathOf('es', 'what-is'), pathOf('es', 'redeem'), pathOf('es', 'create')],
}

const mag7: SitePage = {
  key: 'mag7', lang: 'es',
  path: pathOf('es', 'mag7'),
  title: 'Índice de las 7 Magníficas onchain en Base | Inphinity',
  description: 'Cómo pondera Inphinity un índice de las 7 Magníficas por capitalización en vivo: precio onchain por acciones en circulación según la SEC, en un token en Base.',
  h1: 'Índice de las 7 Magníficas onchain, ponderado por capitalización de mercado',
  short: 'Las 7 Magníficas onchain',
  kind: 'article', eyebrow: 'Índices', published: '2026-12-10', updated: UPDATED,
  lead: 'Las "7 Magníficas" (en inglés, Magnificent 7) son las siete mayores empresas tecnológicas de EE. UU. por valor de mercado. Inphinity puede crear un índice de sus acciones tokenizadas ponderado por capitalización de mercado en vivo.',
  body: `<h2>Las siete</h2>
<p>Apple, Microsoft, Nvidia, Alphabet, Amazon, Meta y Tesla. Juntas representan una gran parte del valor del mercado bursátil de EE. UU., por eso muchos inversionistas las siguen como un solo grupo.</p>
${MAG7_BAR}
<p class="s-caption">Ponderaciones de ejemplo, solo ilustrativas. Las ponderaciones en vivo cambian con los precios.</p>

<h2>Cómo se calculan las ponderaciones por capitalización</h2>
<ol>
<li><b>Precio:</b> el precio actual de cada empresa según su feed de Chainlink en Base.</li>
<li><b>Acciones en circulación:</b> del informe más reciente de cada empresa ante la SEC.</li>
<li><b>Capitalización de mercado</b> = precio × acciones. La ponderación de cada empresa es su parte del total de las siete.</li>
<li><b>Redondeo:</b> las ponderaciones se redondean a puntos básicos enteros para que sumen exactamente 100%.</li>
</ol>
<p>Como las ponderaciones siguen a los precios, un índice por capitalización usa rebalanceo manual: propones nuevas ponderaciones en vivo cuando quieras actualizarlas. Una versión con ponderación igual (<b>Mag 7, equal</b>) puede rebalancearse automáticamente cada mes.</p>

<h2>Créalo en una sola transacción</h2>
<p>En <a href="/create">Create</a>, toca <b>Mag 7, live market cap</b>. Las ponderaciones se completan con los datos en vivo, tú defines el nombre, la comisión y la primera compra, y tu billetera firma. Mira <a href="${pathOf('es', 'create')}">la guía completa para crear un índice</a>.</p>

<h2>O compra uno que ya existe</h2>
<p>Ya hay algunos índices de las 7 Magníficas activos en Base. <a href="/indexes">Explora los índices</a> y compara sus ponderaciones y comisiones antes de comprar.</p>

<p class="s-notice">Que una empresa aparezca en la lista no significa que respalde a Inphinity ni que esté afiliada a ella, y los tokens de índice no otorgan derechos sobre estas empresas.</p>`,
  related: [pathOf('es', 'create'), pathOf('es', 'tokenized'), pathOf('es', 'vs-etfs')],
}

export const LEARN_PAGES: SitePage[] = [whatIsIndexToken, tokenizedStocks, howToBuy, howToCreate, redeem, vsEtfs, mag7]

export const LEARN_HUB: SitePage = {
  key: 'learn', lang: 'es',
  path: pathOf('es', 'learn'),
  title: 'Aprende: tokens de índice bursátil en Base | Inphinity',
  description: 'Guías breves sobre tokens de índice bursátil y acciones tokenizadas en Base: qué son, cómo comprarlos, crearlos y canjearlos, y cómo se comparan con los ETF.',
  h1: 'Aprende: tokens de índice y acciones tokenizadas',
  kind: 'hub', eyebrow: 'Guías', published: '2026-12-10', updated: UPDATED,
  lead: 'Guías breves y claras sobre tokens de índice y acciones tokenizadas en Base, y sobre cómo hacer cada cosa en Inphinity.',
  body: learnHubBody(LEARN_PAGES, 'Guía'),
}

export const LANDING: SitePage = {
  key: 'landing', lang: 'es',
  path: pathOf('es', 'landing'),
  title: 'Inphinity · Crea tu propio índice de acciones tokenizadas',
  description: 'Crea, compra y canjea tokens de índice de acciones tokenizadas en Base con tu billetera. Un token, toda la canasta. No disponible para personas estadounidenses.',
  h1: 'Crea tu propio índice de acciones tokenizadas',
  kind: 'landing', published: '2026-12-10', updated: UPDATED,
  body: landingBody,
  faq: LANDING_FAQ,
}

/** The Spanish pages. Every language's pages: pages.ts. */
export const PAGES: SitePage[] = [LANDING, LEARN_HUB, ...LEARN_PAGES]
