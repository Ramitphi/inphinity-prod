/**
 * The stock and index pages in neutral Latin American Spanish, addressing the reader as "tú" (DECISIONS §53). Same
 * templates, facts and compliance lines as MARKET_EN in market-text.ts; vocabulary as in content.es.ts.
 */

import type { MarketText } from './market-text.js'

export const MARKET_ES: MarketText = {
  stockTitle: ({ short, ticker }) => [
    `Acciones tokenizadas de ${short} (${ticker}) en Base | Inphinity`,
    `Acciones tokenizadas de ${short} (${ticker}) | Inphinity`,
    `Acciones tokenizadas de ${ticker} | Inphinity`,
  ],
  stockDesc: ({ short, ticker, n }) => [
    n > 0
      ? `Acciones tokenizadas de ${short} (${ticker}) en Base: fuente de precio, profundidad del pool y ${n === 1 ? 'el índice que las contiene' : `los ${n} índices que las contienen`}. Cómpralas en un índice.`
      : `Acciones tokenizadas de ${short} (${ticker}) en Base: fuente de precio, profundidad del pool y cómo tenerlas en un token de índice desde tu billetera.`,
    `Acciones tokenizadas de ${ticker} en Base: fuente de precio, profundidad del pool y los tokens de índice que las contienen, en tu propia billetera.`,
    `Acciones tokenizadas de ${ticker} en Base y los tokens de índice que las contienen.`,
  ],
  stockH1: ({ short, ticker }) => `Acciones tokenizadas de ${short} (${ticker}) en Base`,
  stockEyebrow: 'Acción tokenizada',
  stockLead: ({ name, symbol }) => `${symbol} es un token en Base cuyo valor sigue el precio de la acción de ${name}. En Inphinity lo tienes dentro de un token de índice, junto con otras acciones, desde tu propia billetera.`,
  stockFacts: { token: 'Token', network: 'Red', priceSource: 'Fuente de precio', price: 'Último precio', depth: 'Profundidad del pool', trading: 'Trading', contract: 'Contrato' },
  sourceChainlink: 'Feed de precios de Chainlink en Base',
  sourceSigned: 'Precio firmado por Bankr',
  sourceOther: 'Bankr',
  depthValue: (usd) => `${usd} con un impacto en el precio de 2%`,
  tradingValue: 'Sigue las sesiones del mercado de EE. UU.; se pausa cuando los precios están desactualizados',
  heldByH: (short) => `Índices que contienen ${short}`,
  heldByNone: (ticker) => `Todavía ningún índice activo contiene ${ticker}. Puedes crear uno con esta acción en una sola transacción.`,
  stockHowH: (short) => `Cómo tener ${short} en tu billetera con Inphinity`,
  stockHowHtml: ({ ticker, symbol }, l) => `<ul>
<li><b>Compra un índice que contenga ${ticker}.</b> Un solo token te da tu parte de cada acción de la canasta. Mira <a href="${l.buy}">cómo comprar un índice</a>.</li>
<li><b>Crea tu propio índice con ${ticker}</b>, con la ponderación que elijas, en una sola transacción. Mira <a href="${l.create}">cómo crear un índice</a>.</li>
<li><b>Canjea un índice</b> para recibir sus acciones, incluida ${symbol}, directamente en tu billetera. Mira <a href="${l.redeem}">cómo funciona el canje</a>.</li>
</ul>`,
  otherStocksH: 'Otras acciones tokenizadas en Base',
  stockNotice: ({ name, symbol }) => `${name} no tiene afiliación con Inphinity ni la respalda. Ni ${symbol} ni los tokens de índice otorgan derechos sobre ${name}. No disponible para personas estadounidenses (US persons). Nada de lo que aparece aquí es una oferta ni asesoramiento.`,
  buildWith: (ticker) => `Crea un índice con ${ticker}`,

  indexTitle: ({ name, symbol }) => [
    ...(name !== symbol ? [`Índice bursátil ${name} (${symbol}) | Inphinity`] : []),
    `Token de índice bursátil ${symbol} en Base | Inphinity`,
    `Token de índice ${symbol} | Inphinity`,
  ],
  indexDesc: ({ symbol, n, tickers }) => [
    `${symbol}: token de índice bursátil en Base con ${n} acciones tokenizadas (${tickers}). Ponderaciones, comisión, rebalanceo y precio; cómpralo o canjéalo.`,
    `${symbol} es un token de índice bursátil en Base con ${n} acciones tokenizadas. Mira sus ponderaciones, comisión, rebalanceo y precio, y cómpralo o canjéalo.`,
    `Un token de índice bursátil en Base con ${n} acciones tokenizadas: ponderaciones, comisión, rebalanceo y precio.`,
  ],
  indexH1: ({ name, n }) => `${name}: un índice de ${n} acciones tokenizadas`,
  indexEyebrow: 'Token de índice bursátil',
  indexLead: ({ symbol, tickers }) => `${symbol} es un token de índice en Base cuya bóveda contiene ${tickers}. Un solo token contiene toda la canasta; cómpralo, véndelo o canjéalo desde tu propia billetera.`,
  openInApp: (symbol) => `Abrir ${symbol} en la app`,
  buildOwn: 'Crea el tuyo',
  basketH: 'La canasta',
  barLabel: (symbol) => `Ponderaciones objetivo de ${symbol}`,
  factsH: 'Datos clave',
  indexFacts: { price: 'Precio por token', change: 'Variación en 24 h', strength: 'Operación posible con impacto de 2%', volume: 'Volumen en 24 h', fee: 'Comisión', rebalancing: 'Rebalanceo', created: 'Fecha de creación', creator: 'Creador', contract: 'Contrato', trading: 'Trading' },
  feeValue: ({ fee, bankr, creator, holders }) => `${fee} por compra o venta (Bankr ${bankr}, creador ${creator}, tenedores ${holders})`,
  rebalanceOff: 'Desactivado: las ponderaciones se mueven con los precios',
  rebalanceManual: 'Manual: cuando el creador propone nuevas ponderaciones',
  rebalanceMonthly: 'Automático, cada mes',
  rebalanceDrift: (drift) => `Automático, cuando una ponderación se desvía ${drift}`,
  tradingOpen: 'Abierto',
  tradingPaused: 'En pausa hasta que se actualicen los precios de las acciones; el canje sigue funcionando',
  notAvailable: 'No disponible',
  indexHowH: (symbol) => `Cómo comprar, vender o canjear ${symbol}`,
  indexHowHtml: ({ symbol }, l) => `<p>Abre ${symbol} en la app, conecta una billetera en Base y paga con USDC: la app te cotiza la comisión y el impacto en el precio antes de que firmes en tu billetera. Véndelo por USDC mientras el trading está abierto, o canjéalo por las acciones en cualquier momento. Paso a paso: <a href="${l.buy}">cómo comprar un índice</a> y <a href="${l.redeem}">cómo funciona el canje</a>. ¿Es tu primera vez? Empieza por <a href="${l.whatIs}">qué es un token de índice</a>.</p>`,
  otherIndexesH: 'Otros índices bursátiles en Base',
  indexNotice: 'Un creador independiente creó este índice; Inphinity no revisa ni recomienda índices. Las empresas listadas no tienen afiliación con él ni lo respaldan, y los tokens de índice no otorgan derechos sobre ellas. No disponible para personas estadounidenses (US persons). Nada de lo que aparece aquí es una oferta ni asesoramiento.',

  th: { stock: 'Acción', ticker: 'Ticker', source: 'Fuente de precio', heldBy: 'Incluida en', index: 'Índice', stocks: 'Acciones', weight: 'Ponderación', target: 'Objetivo', current: 'Actual', price: 'Precio', change: '24 h' },
  indexCount: (n) => (n === 1 ? '1 índice' : `${n} índices`),

  stocksHubTitle: 'Acciones tokenizadas en Base: lista completa | Inphinity',
  stocksHubDesc: 'Todas las acciones tokenizadas en Base que puede tener un índice de Inphinity: fuente de precio, profundidad del pool y los índices que las contienen.',
  stocksHubH1: 'Acciones tokenizadas en Base',
  stocksHubLeadHtml: (l) => `Todas las acciones tokenizadas que puede contener un índice en Inphinity, de dónde viene su precio y qué índices las contienen. ¿Primera vez aquí? Lee <a href="${l.tokenized}">cómo funcionan las acciones tokenizadas en Base</a>.`,
  indexesHubTitle: 'Tokens de índice bursátil en Base: lista en vivo | Inphinity',
  indexesHubDesc: 'Todos los tokens de índice bursátil activos en Base que puedes comprar con USDC en Inphinity: su canasta, precio por token y variación en 24 horas.',
  indexesHubH1: 'Tokens de índice bursátil en Base',
  indexesHubLeadHtml: (l) => `Todos los índices activos de acciones tokenizadas en Base, cada uno armado por su creador, para tener en tu propia billetera. Compara canastas y comisiones, o <a href="${l.create}">crea el tuyo</a>.`,
  noIndexes: 'En este momento no hay índices bursátiles activos.',

  dataNote: (asOf) => `Datos de la API de Bankr y de feeds de precios onchain, actualizados al ${asOf} UTC. Los precios pueden tener retraso.`,
}
