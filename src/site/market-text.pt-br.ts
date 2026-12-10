/**
 * The stock and index page templates in Brazilian Portuguese (DECISIONS §53), addressing the reader as "você". Same
 * facts and shape as MARKET_EN, worded for Google Brazil: the search phrase ("ações tokenizadas da …", "índice de
 * ações") comes first. Vocabulary follows content.pt-br.ts. Compliance (AGENTS.md): no endorsement by any company,
 * Coinbase, Base or Bankr; no rights in the companies; no advice or recommendation; not for US persons.
 */

import type { MarketText } from './market-text.js'

export const MARKET_PT_BR: MarketText = {
  stockTitle: ({ short, ticker }) => [
    `Ações tokenizadas da ${short} (${ticker}) na Base | Inphinity`,
    `Ações tokenizadas da ${short} (${ticker}) | Inphinity`,
    `Ações tokenizadas ${ticker} na Base | Inphinity`,
  ],
  stockDesc: ({ short, ticker, n }) => [
    n > 0
      ? `Ações tokenizadas da ${short} (${ticker}) na Base: fonte de preço, profundidade do pool e ${n === 1 ? 'o índice que as contém' : `os ${n} índices que as contêm`}. Compre por meio de um token de índice.`
      : `Ações tokenizadas da ${short} (${ticker}) na Base: fonte de preço, profundidade do pool e como tê-las em um token de índice na sua própria carteira.`,
    `Ações tokenizadas ${ticker} na Base: fonte de preço, profundidade do pool e os tokens de índice que as contêm, na sua própria carteira.`,
    `Ações tokenizadas ${ticker} na Base: fonte de preço e os tokens de índice que as contêm.`,
  ],
  stockH1: ({ short, ticker }) => `Ações tokenizadas da ${short} (${ticker}) na Base`,
  stockEyebrow: 'Ação tokenizada',
  stockLead: ({ name, symbol }) => `${symbol} é um token na Base cujo valor acompanha o preço das ações da ${name}. Na Inphinity, você o tem dentro de um token de índice, junto com outras ações, na sua própria carteira.`,
  stockFacts: { token: 'Token', network: 'Rede', priceSource: 'Fonte de preço', price: 'Último preço', depth: 'Profundidade do pool', trading: 'Negociação', contract: 'Contrato' },
  sourceChainlink: 'Feed de preço da Chainlink na Base',
  sourceSigned: 'Preço assinado pela Bankr',
  sourceOther: 'Bankr',
  depthValue: (usd) => `${usd} com 2% de impacto no preço`,
  tradingValue: 'Acompanha os pregões dos EUA; pausada quando os preços estão desatualizados',
  heldByH: (short) => `Índices que contêm ${short}`,
  heldByNone: (ticker) => `Ainda não há índice ativo com ${ticker}. Você pode criar um com essa ação em uma única transação.`,
  stockHowH: (short) => `Como ter ${short} na sua carteira com a Inphinity`,
  stockHowHtml: ({ ticker, symbol }, l) => `<ul>
<li><b>Compre um índice que contenha ${ticker}.</b> Cada token corresponde a uma parte de cada ação da cesta. Veja <a href="${l.buy}">como comprar um índice</a>.</li>
<li><b>Crie seu próprio índice com ${ticker}</b>, no peso que você escolher, em uma única transação. Veja <a href="${l.create}">como criar um índice</a>.</li>
<li><b>Resgate um índice</b> para receber as ações dele, inclusive ${symbol}, direto na sua carteira. Veja <a href="${l.redeem}">como funciona o resgate</a>.</li>
</ul>`,
  otherStocksH: 'Outras ações tokenizadas na Base',
  stockNotice: ({ name, symbol }) => `A ${name} não é afiliada à Inphinity nem a endossa. Nem ${symbol} nem os tokens de índice dão direitos sobre a ${name}. Não disponível para pessoas dos EUA (US persons). Nada aqui é oferta nem recomendação de investimento.`,
  buildWith: (ticker) => `Criar um índice com ${ticker}`,

  indexTitle: ({ name, symbol }) => [
    ...(name !== symbol ? [`Índice de ações ${name} (${symbol}) | Inphinity`] : []),
    `Token de índice de ações ${symbol} na Base | Inphinity`,
    `Token de índice ${symbol} | Inphinity`,
  ],
  indexDesc: ({ symbol, n, tickers }) => [
    `Índice de ações ${symbol} na Base: um token com ${n} ações tokenizadas (${tickers}). Veja pesos, taxa, rebalanceamento e preço; compre ou resgate.`,
    `Índice de ações ${symbol} na Base: um token com ${n} ações tokenizadas. Veja pesos, taxa, rebalanceamento e preço, e compre com USDC ou resgate.`,
    `Índice de ações na Base em um único token, com ${n} ações tokenizadas: pesos, taxa, rebalanceamento e preço.`,
  ],
  indexH1: ({ name, n }) => `${name}: um índice de ${n} ações tokenizadas`,
  indexEyebrow: 'Token de índice de ações',
  indexLead: ({ symbol, tickers }) => `${symbol} é um token de índice na Base cujo cofre guarda ${tickers}. Um único token contém a cesta inteira; compre, venda ou resgate da sua própria carteira.`,
  openInApp: (symbol) => `Abrir ${symbol} no app`,
  buildOwn: 'Criar o seu',
  basketH: 'A cesta',
  barLabel: (symbol) => `Pesos-alvo de ${symbol}`,
  factsH: 'Dados principais',
  indexFacts: { price: 'Preço por token', change: 'Variação em 24h', strength: 'Tamanho de operação com 2% de impacto', volume: 'Volume em 24h', fee: 'Taxa', rebalancing: 'Rebalanceamento', created: 'Criado em', creator: 'Criador', contract: 'Contrato', trading: 'Negociação' },
  feeValue: ({ fee, bankr, creator, holders }) => `${fee} por compra ou venda (Bankr ${bankr}, criador ${creator}, detentores ${holders})`,
  rebalanceOff: 'Desativado: os pesos se desviam com os preços',
  rebalanceManual: 'Manual: quando o criador propõe novos pesos',
  rebalanceMonthly: 'Automático, todo mês',
  rebalanceDrift: (drift) => `Automático, quando um peso se desvia ${drift} do alvo`,
  tradingOpen: 'Aberta',
  tradingPaused: 'Pausada até os preços das ações serem atualizados; o resgate continua funcionando',
  notAvailable: 'Não disponível',
  indexHowH: (symbol) => `Como comprar, vender ou resgatar ${symbol}`,
  indexHowHtml: ({ symbol }, l) => `<p>Abra ${symbol} no app, conecte uma carteira na Base e pague com USDC: o app mostra a taxa e o impacto no preço antes de a sua carteira assinar. Venda de volta para USDC enquanto as negociações estão abertas, ou resgate pelas ações a qualquer momento. Passo a passo: <a href="${l.buy}">como comprar um índice</a> e <a href="${l.redeem}">como funciona o resgate</a>. Está começando agora? Comece entendendo <a href="${l.whatIs}">o que é um token de índice</a>.</p>`,
  otherIndexesH: 'Outros índices de ações na Base',
  indexNotice: 'Este índice foi lançado por um criador independente; a Inphinity não analisa nem recomenda índices. As empresas listadas não são afiliadas a ele nem o endossam, e tokens de índice não dão direitos sobre elas. Não disponível para pessoas dos EUA (US persons). Nada aqui é oferta nem recomendação de investimento.',

  th: { stock: 'Ação', ticker: 'Ticker', source: 'Fonte de preço', heldBy: 'Presente em', index: 'Índice', stocks: 'Ações', weight: 'Peso', target: 'Alvo', current: 'Atual', price: 'Preço', change: '24h' },
  indexCount: (n) => (n === 1 ? '1 índice' : `${n} índices`),

  stocksHubTitle: 'Ações tokenizadas na Base: lista completa | Inphinity',
  stocksHubDesc: 'Todas as ações tokenizadas que um índice da Inphinity pode conter na Base, com a fonte de preço, a profundidade do pool e os tokens de índice que as contêm.',
  stocksHubH1: 'Ações tokenizadas na Base',
  stocksHubLeadHtml: (l) => `Todas as ações tokenizadas que um índice da Inphinity pode conter, de onde vem o preço de cada uma e quais índices as contêm. É novo por aqui? Leia <a href="${l.tokenized}">como funcionam as ações tokenizadas na Base</a>.`,
  indexesHubTitle: 'Índices de ações na Base: lista ao vivo | Inphinity',
  indexesHubDesc: 'Todos os tokens de índice de ações ativos na Base para comprar com USDC na Inphinity: cesta, preço por token e variação em 24h, com links para os detalhes.',
  indexesHubH1: 'Tokens de índice de ações na Base',
  indexesHubLeadHtml: (l) => `Todos os índices de ações tokenizadas ativos na Base, cada um montado por quem o criou e guardado na sua própria carteira. Compare cestas e taxas, ou <a href="${l.create}">crie o seu</a>.`,
  noIndexes: 'Nenhum índice de ações ativo no momento.',

  dataNote: (asOf) => `Dados da API da Bankr e de feeds de preço onchain, atualizados em ${asOf} UTC. Os preços podem ter atraso.`,
}
