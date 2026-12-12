/**
 * The marketing site in Brazilian Portuguese (DECISIONS §52), addressing the reader as "você". Same facts, structure,
 * section ids and data-cta names as content.ts; links point at the /pt-br paths. Compliance (AGENTS.md): no
 * endorsement by Coinbase, Base, Bankr or any company; no rights in the companies; not for US persons; not advice.
 */

import { basketBar, learnHubBody, MAG7_PARTS, type SitePage } from './content.js'
import { pathOf, UI } from './i18n.js'

const UPDATED = '2026-12-10'

const MAG7_BAR = basketBar(MAG7_PARTS, 'Um exemplo de cesta das 7 Magníficas')

const APP_NOTE = `<p class="s-note">${UI['pt-BR'].appNote}</p>`

const NOTICE = `<p class="s-notice">A Inphinity não está disponível para pessoas dos EUA (US persons), nem no Reino Unido e em regiões sancionadas. Nada aqui é oferta nem recomendação de investimento. Tokens de índice não dão direitos sobre as empresas listadas, e o valor deles pode cair.</p>`

// ── Landing ────────────────────────────────────────────────────────────────────────────────────────────────────

const LANDING_FAQ: NonNullable<SitePage['faq']> = [
  {
    q: 'O que é um token de índice?',
    a: `<p>Um único token que contém uma cesta. Na Inphinity, cada índice é um token ERC-20 na Base cujo cofre (vault) guarda de 2 a 20 ações tokenizadas em pesos definidos. Ao comprar o token, você passa a ter sua parte da cesta inteira; ao resgatá-lo, recebe de volta essa mesma parte de cada ação. <a href="${pathOf('pt-BR', 'what-is')}">Saiba mais sobre tokens de índice</a>.</p>`,
  },
  {
    q: 'Quem pode usar a Inphinity?',
    a: `<p>Qualquer pessoa com 18 anos ou mais que esteja fora dos Estados Unidos, do Reino Unido e de países e regiões sancionados. O app verifica sua localização antes de uma compra ou da criação de um índice e pede que você confirme que é elegível. Vender e resgatar continuam liberados em qualquer lugar.</p>`,
  },
  {
    q: 'As ações ficam no meu nome?',
    a: `<p>Você tem tokens de índice, que correspondem a uma parte da cesta de ações tokenizadas do cofre. Você pode resgatá-los a qualquer momento pela sua fração dessas ações tokenizadas. Tokens de índice não dão a você nenhum direito de acionista nas empresas, como o direito a voto.</p>`,
  },
  {
    q: 'Quanto custa?',
    a: `<p>Cada índice tem uma taxa definida pelo criador, de 0,25% a 1,00%, cobrada quando você compra ou vende, além do impacto no preço do pool e do gas da rede Base (normalmente centavos). Resgatar pelas ações é gratuito. A Inphinity não cobra nenhuma taxa própria.</p>`,
  },
  {
    q: 'Quando posso negociar?',
    a: `<p>Compra e venda funcionam enquanto os preços das ações estão atualizados, o que acompanha os pregões dos EUA. Nos fins de semana e fora dos pregões, as negociações ficam pausadas para que ninguém negocie a um preço desatualizado. O resgate funciona a qualquer momento. <a href="${pathOf('pt-BR', 'redeem')}">Como funciona o resgate</a>.</p>`,
  },
  {
    q: 'Quais carteiras funcionam?',
    a: `<p>Qualquer carteira na Base: MetaMask, Rainbow, Coinbase Wallet, o app da Base e qualquer carteira via WalletConnect. Você precisa de USDC na Base para comprar e de um pouco de ETH na Base para pagar o gas.</p>`,
  },
  {
    q: 'A Inphinity guarda meus fundos?',
    a: `<p>Não. A Inphinity prepara cada transação, confere tudo em uma simulação e quem assina é a sua carteira. Os tokens de índice vão direto para a sua carteira. O app não tem chaves e não faz deploy de nenhum contrato.</p>`,
  },
]

const landingBody = `<main id="main">
<section class="s-hero">
<div class="s-wrap">
<div class="s-k">Tokens de índice de ações na Base</div>
<h1>Crie seu próprio índice de ações tokenizadas</h1>
<p class="s-lead">Um único token contém a cesta inteira. Escolha as ações e os pesos, lance o índice em uma única transação e depois compre, venda ou resgate pelas ações, tudo da sua própria carteira na Base.</p>
<div class="s-ctas"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="hero-open-app">Abrir o app</a><a class="s-btn s-btn-lg" href="/create" data-cta="hero-create">Criar um índice</a></div>
${APP_NOTE}
<div class="s-hero-bar">${MAG7_BAR}<div class="s-bar-foot"><span>Um token · sete ações</span><span>Pesos por valor de mercado</span></div></div>
</div>
</section>

<section class="s-sec" id="how" aria-labelledby="how-h">
<div class="s-wrap">
<div class="s-k">Como funciona</div>
<h2 id="how-h">Da cesta a um único token em três passos</h2>
<ol class="s-steps">
<li><span class="s-n">01</span><h3>Escolha as ações</h3><p>Escolha de 2 a 20 ações tokenizadas e defina o peso de cada uma, a partir de 1%. Ou comece pelas 7 Magníficas, com pesos pelo valor de mercado ao vivo.</p></li>
<li><span class="s-n">02</span><h3>Lance em uma transação</h3><p>Dê um nome, escolha como o índice se rebalanceia e qual é a taxa, e faça a primeira compra. Sua carteira assina e o índice entra no ar na Base.</p></li>
<li><span class="s-n">03</span><h3>Compre, venda ou resgate</h3><p>Qualquer pessoa elegível pode comprar o índice com USDC, vendê-lo ou resgatá-lo pela sua fração de cada ação da cesta.</p></li>
</ol>
</div>
</section>

<section class="s-sec s-sec-wash" aria-labelledby="feat-h">
<div class="s-wrap">
<div class="s-k">Recursos</div>
<h2 id="feat-h">Um índice na sua própria carteira</h2>
<div class="s-grid">
<article class="s-card"><h3>Um token, a cesta inteira</h3><p>Cada índice é um token ERC-20 cujo cofre guarda as ações. Com uma única compra, você leva todas elas, cada uma no seu peso.</p></article>
<article class="s-card"><h3>7 Magníficas por valor de mercado</h3><p>Com um toque, um modelo pronto pondera as sete maiores empresas de tecnologia dos EUA pelo valor de mercado ao vivo: preço onchain vezes ações em circulação.</p></article>
<article class="s-card"><h3>Resgate pelas ações, quando quiser</h3><p>Troque tokens de índice de volta pela sua fração de cada ação tokenizada do cofre. É gratuito e funciona mesmo com as negociações pausadas.</p></article>
<article class="s-card"><h3>Sua carteira, suas chaves</h3><p>Cada transação é preparada pelo app, conferida antes em uma simulação e assinada por você. Ninguém guarda nada por você.</p></article>
<article class="s-card"><h3>Ganhe como criador</h3><p>Defina a taxa do seu índice entre 0,25% e 1%. A Bankr fica com 40% dela; você divide o restante com os detentores do seu índice.</p></article>
<article class="s-card"><h3>Lucro e prejuízo direto da blockchain</h3><p>O Portfolio mostra cada posição pelo valor atual, com o preço médio de custo e o lucro ou prejuízo calculados a partir das suas próprias operações na Base.</p></article>
</div>
</div>
</section>

<section class="s-sec" id="building" aria-labelledby="build-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">O que estamos construindo</div>
<h2 id="build-h">Investimento em índices sobre infraestrutura aberta</h2>
<p>Índices são a forma como a maioria das pessoas investe na bolsa, mas eles ficam presos a corretoras, fronteiras e horário comercial. Ações tokenizadas na Base tornam essas peças programáveis. A Inphinity as transforma em índices que qualquer pessoa elegível pode criar, manter, transferir e resgatar da própria carteira.</p>
<p>Começamos no ETHGlobal Mumbai e migramos para os tokens de índice da Bankr na mainnet da Base, para que todo índice compartilhe o mesmo modelo de cofre, a mesma liquidez e o mesmo rebalanceamento, em vez de depender de um contrato feito só para ele.</p>
</div>
<div>
<ul class="s-list">
<li><b>No ar</b> Crie, compre, venda e resgate índices de ações na Base, com as 7 Magníficas por valor de mercado e lucro e prejuízo calculados onchain.</li>
<li><b>Em testes</b> Um app nativo para iPhone, com widgets na tela inicial e atualização de preços ao vivo na tela de bloqueio.</li>
<li><b>Em desenvolvimento</b> Compras recorrentes, diárias, semanais ou mensais, que você pode cancelar quando quiser.</li>
</ul>
</div>
</div>
</section>

<section class="s-sec s-sec-ink" aria-labelledby="rails-h">
<div class="s-wrap s-two">
<div>
<div class="s-k">Por dentro</div>
<h2 id="rails-h">Construído sobre os tokens de índice da Bankr e ações tokenizadas na Base</h2>
<p>Cada índice é um <a href="${pathOf('pt-BR', 'what-is')}">token de índice da Bankr</a>: um cofre na Base que guarda a cesta, é negociado em um pool da Uniswap v4 por meio do hook da Bankr, precifica as ações com feeds da Chainlink e se rebalanceia por leilões públicos. As ações em si são <a href="${pathOf('pt-BR', 'tokenized')}">ações tokenizadas na Base</a>.</p>
</div>
<ul class="s-facts">
<li><span>Rede</span><b>Base mainnet</b></li>
<li><span>Cesta</span><b>2 a 20 ações, no mínimo 1% cada</b></li>
<li><span>Pagamento</span><b>USDC</b></li>
<li><span>Taxa do índice</span><b>0,25% a 1,00%, definida pelo criador</b></li>
<li><span>Resgate</span><b>Gratuito, a qualquer momento</b></li>
<li><span>Custódia</span><b>Nenhuma: sua carteira assina tudo</b></li>
</ul>
</div>
</section>

<section class="s-sec" id="faq" aria-labelledby="faq-h">
<div class="s-wrap s-narrow">
<div class="s-k">Dúvidas</div>
<h2 id="faq-h">Perguntas frequentes</h2>
FAQ_PLACEHOLDER
<p class="s-more">Está começando agora? Comece pelos <a href="${pathOf('pt-BR', 'learn')}">guias da seção Aprenda</a>.</p>
</div>
</section>

<section class="s-sec s-final">
<div class="s-wrap s-narrow s-center">
<h2>Tenha a cesta inteira, não só um ticker</h2>
<p class="s-lead">Veja índices de ações ao vivo na Base ou crie o seu em uma única transação.</p>
<div class="s-ctas s-ctas-center"><a class="s-btn s-btn-signal s-btn-lg" href="/indexes" data-cta="final-open-app">Abrir o app</a><a class="s-btn s-btn-lg" href="/create" data-cta="final-create">Criar um índice</a></div>
${APP_NOTE}
${NOTICE}
</div>
</section>
</main>`

// ── Learn articles ─────────────────────────────────────────────────────────────────────────────────────────────

const whatIsIndexToken: SitePage = {
  key: 'what-is', lang: 'pt-BR',
  path: pathOf('pt-BR', 'what-is'),
  title: 'O que é um token de índice de ações? | Inphinity',
  description: 'Um token de índice de ações é um token ERC-20 que contém uma cesta de ações tokenizadas. Como funciona, quanto custa e a diferença de comprar ação por ação.',
  h1: 'O que é um token de índice de ações?',
  short: 'O que é um token de índice',
  kind: 'article', eyebrow: 'Básico', published: '2026-12-10', updated: UPDATED,
  lead: 'Um token de índice de ações é um único token que contém uma cesta de ações tokenizadas em pesos definidos. Ter esse token é ter a sua parte da cesta inteira.',
  body: `<h2>Um token, várias ações</h2>
<p>Um fundo de índice reúne muitas empresas em um único produto que você pode comprar. Um token de índice de ações faz o mesmo onchain. Na Inphinity, cada índice é um token ERC-20 na Base lastreado por um cofre (vault). O cofre guarda entre 2 e 20 ações tokenizadas, cada uma com peso-alvo de pelo menos 1%.</p>
${MAG7_BAR}
<p>Quando você compra o token de índice, seus USDC são trocados pelas ações da cesta nesses pesos e você recebe tokens de índice. Seus tokens são a sua parte de tudo o que está no cofre.</p>

<h2>Como o preço é definido</h2>
<p>O valor de um token de índice, o valor patrimonial líquido (NAV), é o valor das ações no cofre dividido pelo número de tokens de índice. Os preços das ações vêm dos feeds de preço da Chainlink na Base ou, para ações sem feed, de preços assinados pela Bankr. As negociações passam por um pool da Uniswap v4 com o hook da Bankr, que precifica cada operação com base nesse NAV e acrescenta a taxa do índice e o impacto da operação no preço.</p>

<h2>O que você pode fazer com ele</h2>
<ul>
<li><b>Comprar</b> com USDC, da sua própria carteira.</li>
<li><b>Vender</b> de volta para USDC enquanto as negociações estão abertas.</li>
<li><b>Resgatar</b> pela sua fração de cada ação do cofre, a qualquer momento e sem custo. Veja <a href="${pathOf('pt-BR', 'redeem')}">como funciona o resgate</a>.</li>
<li><b>Transferir</b> como qualquer token: enviar para outra carteira sua ou usar em outros apps na Base.</li>
</ul>

<h2>Pesos e rebalanceamento</h2>
<p>Os preços se movem, então os pesos se desviam. Cada índice escolhe como volta aos pesos-alvo: automaticamente todo mês, automaticamente quando um peso se desvia além de um limite, manualmente quando o criador propõe novos pesos, ou nunca. O rebalanceamento acontece por leilões públicos na Base.</p>

<h2>Quanto custa</h2>
<p>Todo índice tem uma taxa definida pelo criador, entre 0,25% e 1,00%, cobrada em cada compra e venda. A Bankr fica com 40% dela e o criador divide o restante com os detentores do índice. Além disso, você paga o impacto no preço do pool e o gas da Base, normalmente alguns centavos. O resgate é gratuito.</p>

<h2>O que ele não é</h2>
<p>Um token de índice não é uma ação das empresas que ele contém e não dá nenhum direito de acionista nelas. Não é um fundo regulado. Não está disponível para pessoas dos EUA (US persons). O valor dele pode cair, e as negociações ficam pausadas quando os preços das ações não estão atualizados. Leia os <a href="/disclosures">avisos legais</a> antes de negociar.</p>`,
  related: [pathOf('pt-BR', 'tokenized'), pathOf('pt-BR', 'buy'), pathOf('pt-BR', 'vs-etfs')],
  faq: [
    { q: 'Um token de índice é a mesma coisa que um ETF?', a: `<p>Não. Funciona de forma parecida, um produto que contém uma cesta, mas é um token na Base, e não um fundo listado em bolsa. <a href="${pathOf('pt-BR', 'vs-etfs')}">Veja as diferenças</a>.</p>` },
    { q: 'Quantas ações um índice pode ter?', a: '<p>Entre 2 e 20, cada uma com peso de pelo menos 1%.</p>' },
  ],
}

const tokenizedStocks: SitePage = {
  key: 'tokenized', lang: 'pt-BR',
  path: pathOf('pt-BR', 'tokenized'),
  title: 'Ações tokenizadas na Base: como funcionam | Inphinity',
  description: 'Ações tokenizadas são tokens na Base que acompanham o preço de uma ação. Como são precificadas, quando são negociadas, quem pode ter e como os índices as usam.',
  h1: 'Ações tokenizadas na Base: como funcionam',
  short: 'Ações tokenizadas na Base',
  kind: 'article', eyebrow: 'Básico', published: '2026-12-10', updated: UPDATED,
  lead: 'Ações tokenizadas são tokens na rede Base que acompanham o preço das ações de uma empresa listada em bolsa. Elas são as peças de todo índice da Inphinity.',
  body: `<h2>O que é uma ação tokenizada</h2>
<p>Uma ação tokenizada é um token cujo valor acompanha o preço da ação de uma empresa. Na Base, esses tokens se movem como qualquer outro token: você pode guardá-los na sua carteira, enviá-los e usá-los em apps. Os índices da Inphinity contêm ações tokenizadas emitidas pela Coinbase na Base.</p>

<h2>Como são precificadas</h2>
<p>Cada ação tokenizada que um índice pode conter é precificada por um feed da Chainlink na Base, ou por um preço assinado pela Bankr, que acompanha o preço de mercado durante os pregões. Os índices usam esses feeds para avaliar suas cestas e precificar as negociações. Quando um feed não é atualizado há algum tempo, por exemplo em um fim de semana, as negociações dos índices que contêm essa ação ficam pausadas até ele voltar a ser atualizado.</p>

<h2>Quando são negociadas</h2>
<p>Os tokens vivem em uma rede que nunca fecha, mas seus preços de referência vêm dos mercados dos EUA. Por isso, a compra e venda de índices acompanha os pregões americanos: aberta quando os preços estão atualizados, pausada quando não estão. Resgatar um índice pelas ações não depende de preço e funciona a qualquer momento.</p>

<h2>Quem pode ter</h2>
<p>Ações tokenizadas e os índices criados com elas não estão disponíveis para pessoas dos EUA (US persons), e a Inphinity também bloqueia o Reino Unido e países e regiões sancionados. Ter uma ação tokenizada não é o mesmo que ter as ações da empresa; os termos do emissor dizem o que ela dá e o que não dá a você. Tokens de índice não dão direitos sobre as empresas.</p>

<h2>Por que colocá-las em um índice</h2>
<p>Comprar dez ações tokenizadas significa dez operações, dez taxas e pesos que você mesmo precisa manter. Um índice resolve isso em um único token: uma compra, um saldo e o rebalanceamento por conta do índice. Veja <a href="${pathOf('pt-BR', 'what-is')}">o que é um token de índice</a> ou <a href="${pathOf('pt-BR', 'create')}">crie o seu</a>.</p>

<h2>Quais ações estão disponíveis</h2>
<p>A lista cresce à medida que novas ações tokenizadas são lançadas na Base. Cada uma precisa de um feed de preço funcionando e de profundidade suficiente no pool antes que um índice possa contê-la. A <a href="/stocks">página Stocks</a> mostra as que um índice pode usar hoje, a fonte de preço de cada uma e quanto cada pool aguenta.</p>`,
  related: [pathOf('pt-BR', 'what-is'), pathOf('pt-BR', 'mag7'), pathOf('pt-BR', 'buy')],
}

const howToBuy: SitePage = {
  key: 'buy', lang: 'pt-BR',
  path: pathOf('pt-BR', 'buy'),
  title: 'Como comprar um índice de ações onchain na Base | Inphinity',
  description: 'Passo a passo para comprar ações americanas tokenizadas com cripto em um índice na Base: USDC, carteira e uma transação. Quanto você paga e o que conferir.',
  h1: 'Como comprar um índice de ações onchain',
  short: 'Como comprar um índice',
  kind: 'article', eyebrow: 'Guia', published: '2026-12-10', updated: UPDATED,
  lead: 'Você precisa de uma carteira na Base, alguns USDC e um pouco de ETH para o gas. Depois disso, comprar um índice leva uma ou duas confirmações na sua carteira.',
  body: `<h2>Antes de começar</h2>
<ul>
<li><b>Uma carteira na Base.</b> MetaMask, Rainbow, Coinbase Wallet, o app da Base ou qualquer carteira que se conecte via WalletConnect.</li>
<li><b>USDC na Base</b> para a compra em si.</li>
<li><b>Um pouco de ETH na Base</b> para o gas. Uma compra costuma custar alguns centavos.</li>
<li><b>Elegibilidade.</b> Você precisa ter 18 anos ou mais, não ser uma pessoa dos EUA (US person) e não estar no Reino Unido nem em uma região sancionada.</li>
</ul>
<p>Se sua carteira não tem USDC ou ETH na Base, o app mostra como conseguir: comprando em uma exchange e enviando para a Base, ou fazendo uma bridge a partir de outra rede.</p>

<h2>Passo a passo</h2>
<ol>
<li><b>Abra o app</b> em <a href="/indexes">inphinity.trade/indexes</a> e conecte sua carteira.</li>
<li><b>Escolha um índice.</b> Cada card mostra a cesta, o preço por token e as últimas 24 horas. Abra um para ver os pesos, a taxa e o rebalanceamento.</li>
<li><b>Digite um valor em USDC.</b> O app mostra quantos tokens de índice você recebe, a taxa e o impacto no preço antes que qualquer coisa chegue à sua carteira.</li>
<li><b>Confirme as etapas na sua carteira.</b> Na primeira vez, você aprova o valor exato em USDC e autoriza o roteador de negociação a usá-lo; depois, confirma a compra. Nas próximas compras, talvez só a última etapa seja necessária.</li>
<li><b>Pronto.</b> Os tokens de índice chegam à sua carteira. O Portfolio mostra a posição pelo valor atual, com o lucro ou prejuízo das suas próprias operações.</li>
</ol>

<h2>Quanto você paga</h2>
<p>A taxa do índice, entre 0,25% e 1,00%, o impacto no preço do pool e o gas. O app recusa uma operação cujo custo total passe da taxa mais 1,5% e define um mínimo a receber 1% abaixo da cotação, para que uma variação de preço não faça sua ordem ser executada a um preço ruim.</p>

<h2>O que conferir antes</h2>
<ul>
<li><b>As negociações estão abertas?</b> Compra e venda ficam pausadas quando os preços das ações estão desatualizados, como nos fins de semana. O resgate continua funcionando.</li>
<li><b>A taxa e a cesta.</b> Todo índice mostra seus pesos e sua taxa antes da compra.</li>
<li><b>Profundidade do pool.</b> Compras grandes movem mais o preço. A cotação mostra o impacto antes de você confirmar.</li>
</ul>

<h2>Depois da compra</h2>
<p>Você pode vender de volta para USDC enquanto as negociações estão abertas, ou <a href="${pathOf('pt-BR', 'redeem')}">resgatar pelas ações</a> a qualquer momento. Se preferir montar sua própria cesta, <a href="${pathOf('pt-BR', 'create')}">crie um índice</a>.</p>`,
  related: [pathOf('pt-BR', 'redeem'), pathOf('pt-BR', 'create'), pathOf('pt-BR', 'what-is')],
  faq: [
    { q: 'Qual é a compra mínima?', a: '<p>Depende do índice: cada ação da cesta exige um valor mínimo de operação, então um índice com mais ações precisa de uma compra um pouco maior. O app mostra o mínimo antes de você digitar.</p>' },
    { q: 'Por que minha carteira pede mais de uma confirmação?', a: '<p>Na primeira compra de um token, você aprova o valor exato em USDC e permite que o roteador de negociação o use. Cada etapa é uma transação separada que sua carteira assina.</p>' },
  ],
}

const howToCreate: SitePage = {
  key: 'create', lang: 'pt-BR',
  path: pathOf('pt-BR', 'create'),
  title: 'Como criar seu próprio índice de ações na Base | Inphinity',
  description: 'Crie um token de índice de ações em uma transação: escolha de 2 a 20 ações tokenizadas, defina pesos, rebalanceamento e taxa, e faça a primeira compra.',
  h1: 'Como criar seu próprio índice de ações',
  short: 'Como criar um índice',
  kind: 'article', eyebrow: 'Guia', published: '2026-12-10', updated: UPDATED,
  lead: 'Criar um índice leva alguns minutos e uma rodada de confirmações na carteira. Você escolhe a cesta e as regras; depois, o índice fica na Base para qualquer pessoa elegível comprar.',
  body: `<h2>1. Escolha a cesta</h2>
<p>Abra o <a href="/create">Create</a> e escolha entre 2 e 20 ações tokenizadas. Cada bloco mostra a profundidade do pool da ação, ou seja, a maior operação que o pool aceita com 2% de impacto no preço, para você ver quais ações são negociadas com facilidade.</p>
<p>Defina o peso de cada uma, a partir de 1%, de modo que somem 100%. Ou comece por um modelo pronto: <b>Mag 7, live market cap</b> (7 Magníficas pelo valor de mercado ao vivo), <b>Mag 7, equal</b> (pesos iguais) ou pesos iguais entre as ações que você escolheu. Veja <a href="${pathOf('pt-BR', 'mag7')}">como os pesos das 7 Magníficas são calculados</a>.</p>

<h2>2. Dê um nome e defina as regras</h2>
<ul>
<li><b>Nome e ticker.</b> O ticker precisa estar livre; o app confere enquanto você digita.</li>
<li><b>Rebalanceamento.</b> Automático todo mês; automático quando um peso se desvia além de um limite que você define; manual, quando você propõe novos pesos; ou desligado, para que os pesos variem com os preços.</li>
<li><b>Taxa do índice.</b> 0,25%, 0,50%, 0,75% ou 1,00% em cada compra e venda. A Bankr fica com 40% dela.</li>
<li><b>Parte dos detentores.</b> Quanto do restante da taxa vai para os detentores do índice. Você, como criador, fica com o resto.</li>
</ul>

<h2>3. Faça a primeira compra</h2>
<p>Todo índice novo começa com uma primeira compra do criador, hoje de pelo menos US$ 100 em USDC. Esses tokens de índice são emitidos para você e ficam bloqueados por 24 horas. A Bankr também fica com um pequeno valor de criação, cerca de US$ 1,20.</p>

<h2>4. Revise e assine</h2>
<p>A etapa de revisão mostra a cesta, as regras, a divisão da taxa e a cotação da Bankr. Antes de abrir sua carteira, o app confere cada transação que a Bankr prepara com o que você pediu e interrompe o processo se algo for diferente. Em seguida, sua carteira pede que você aprove o valor exato em USDC e crie o índice.</p>
<p>Algumas carteiras mostram um alerta de “aprovação de alto risco” (high-risk approval) para o contrato factory dos índices, porque é ele que cria todos os índices. O app explica isso antes de a carteira abrir.</p>

<h2>Depois que ele estiver no ar</h2>
<p>Seu índice ganha uma página própria com a cesta, o preço e o gráfico. Compartilhe o link; qualquer pessoa elegível pode comprar, vender ou resgatar. Sua parte das taxas se acumula conforme as pessoas negociam, e você a retira no Portfolio.</p>`,
  related: [pathOf('pt-BR', 'mag7'), pathOf('pt-BR', 'what-is'), pathOf('pt-BR', 'buy')],
  faq: [
    { q: 'Quanto custa criar um índice?', a: '<p>A primeira compra, hoje de pelo menos US$ 100, que vira tokens de índice na sua carteira, mais o valor de criação da Bankr, de cerca de US$ 1,20, e o gas.</p>' },
    { q: 'Posso mudar os pesos depois?', a: '<p>Com o rebalanceamento manual, você propõe novos pesos. Nos modos automáticos, o índice volta sozinho aos pesos-alvo.</p>' },
  ],
}

const redeem: SitePage = {
  key: 'redeem', lang: 'pt-BR',
  path: pathOf('pt-BR', 'redeem'),
  title: 'Como resgatar tokens de índice pelas ações | Inphinity',
  description: 'O resgate troca tokens de índice pela sua fração de cada ação tokenizada da cesta. É gratuito, funciona com as negociações pausadas e só exige sua carteira.',
  h1: 'Resgate de tokens de índice pelas ações',
  short: 'Resgate',
  kind: 'article', eyebrow: 'Guia', published: '2026-12-10', updated: UPDATED,
  lead: 'O resgate queima seus tokens de índice e envia a você sua parte de cada ação do cofre. É a sua saída que não depende de um mercado aberto.',
  body: `<h2>O que o resgate faz</h2>
<p>O cofre (vault) de um índice guarda ações tokenizadas reais. Quando você resgata, o cofre queima seus tokens de índice e transfere sua fração proporcional de cada ação direto para a sua carteira. Se você tem 1% dos tokens de índice, recebe 1% de cada ação do cofre.</p>

<h2>Por que isso importa</h2>
<ul>
<li><b>É gratuito.</b> Sem taxa do índice e sem impacto no preço; você paga só o gas.</li>
<li><b>Funciona com as negociações pausadas.</b> Compra e venda param quando os preços das ações estão desatualizados, como nos fins de semana. O resgate não precisa de preço, então continua disponível.</li>
<li><b>Não depende de nenhum site.</b> O resgate chama o contrato do índice diretamente. A Inphinity consegue ler e resgatar um índice direto do contrato mesmo se a API da Bankr estiver fora do ar.</li>
</ul>

<h2>Como resgatar na Inphinity</h2>
<ol>
<li>Abra a página do índice em <a href="/indexes">Indexes</a> ou no Portfolio.</li>
<li>Escolha <b>Redeem</b> (resgatar) e digite quantos tokens de índice quer resgatar. O app mostra antes exatamente quais ações você vai receber.</li>
<li>Confirme na sua carteira. As ações chegam na mesma transação.</li>
</ol>

<h2>Depois do resgate</h2>
<p>Você fica com as ações tokenizadas individuais na sua carteira. Pode mantê-las, enviá-las ou vendê-las em outro lugar na Base. O resgate está disponível em qualquer localização, inclusive onde a compra é bloqueada.</p>

<h2>Resgatar ou vender?</h2>
<p>Vender transforma tokens de índice em USDC em uma única etapa, mas você paga a taxa e o impacto no preço, e isso só funciona enquanto as negociações estão abertas. Resgatar é gratuito e está sempre disponível, mas você recebe as ações em vez de USDC.</p>`,
  related: [pathOf('pt-BR', 'what-is'), pathOf('pt-BR', 'tokenized'), pathOf('pt-BR', 'buy')],
}

const vsEtfs: SitePage = {
  key: 'vs-etfs', lang: 'pt-BR',
  path: pathOf('pt-BR', 'vs-etfs'),
  title: 'Tokens de índice vs. ETFs: qual a diferença? | Inphinity',
  description: 'Tokens de índice e ETFs reúnem várias ações em um único produto. Veja como diferem em custódia, horário, acesso, taxas, direitos e em quem pode criar um.',
  h1: 'Tokens de índice vs. ETFs: qual a diferença?',
  short: 'Tokens de índice vs. ETFs',
  kind: 'article', eyebrow: 'Comparação', published: '2026-12-10', updated: UPDATED,
  lead: 'Os dois dão a você uma cesta em um único produto. A diferença está em onde a cesta fica, quem a guarda, quando é negociada e quem pode criar uma.',
  body: `<h2>Visão geral</h2>
<div class="s-table-wrap"><table class="s-table">
<thead><tr><th scope="col"></th><th scope="col">Token de índice na Inphinity</th><th scope="col">ETF</th></tr></thead>
<tbody>
<tr><th scope="row">O que você tem</th><td>Um token na sua própria carteira, lastreado por um cofre de ações tokenizadas</td><td>Cotas de um fundo, mantidas por meio de uma corretora</td></tr>
<tr><th scope="row">Quem pode criar</th><td>Qualquer pessoa elegível, em uma transação</td><td>Gestoras de fundos, após aprovação regulatória</td></tr>
<tr><th scope="row">Horário de negociação</th><td>Enquanto os preços das ações estão atualizados, acompanhando os pregões dos EUA; resgate a qualquer momento</td><td>Horário da bolsa</td></tr>
<tr><th scope="row">Taxas</th><td>0,25% a 1,00% por compra ou venda, definida pelo criador; resgate gratuito</td><td>Taxa de administração anual mais custos da corretora</td></tr>
<tr><th scope="row">Saída</th><td>Venda para USDC ou resgate você mesmo pelas ações</td><td>Venda por meio de uma corretora</td></tr>
<tr><th scope="row">Direitos de acionista</th><td>Nenhum nas empresas</td><td>O fundo detém as ações; você detém cotas do fundo</td></tr>
<tr><th scope="row">Regulação</th><td>Não é um fundo regulado; não disponível para pessoas dos EUA (US persons)</td><td>Fundo regulado</td></tr>
</tbody></table></div>

<h2>Custódia</h2>
<p>Uma cota de ETF fica em uma conta na corretora. Um token de índice fica na sua própria carteira, e você pode resgatá-lo pelas ações do cofre sem pedir permissão a ninguém. Isso coloca o controle nas suas mãos e também faz de você o responsável pela segurança da sua carteira.</p>

<h2>Criar o seu</h2>
<p>Lançar um ETF exige uma gestora, trabalho jurídico e aprovação. Um token de índice na Inphinity exige uma cesta, algumas configurações e uma primeira compra. Veja <a href="${pathOf('pt-BR', 'create')}">como criar um</a>.</p>

<h2>Os custos funcionam de outro jeito</h2>
<p>ETFs cobram um percentual anual enquanto você mantém as cotas. Tokens de índice cobram a taxa quando você compra ou vende, e nada enquanto você mantém ou resgata. Qual sai mais barato depende de quantas vezes você negocia.</p>

<h2>O que ter em mente</h2>
<p>Tokens de índice são novos. Eles dependem de contratos inteligentes, feeds de preço e liquidez nos pools, e não dão direitos sobre as empresas subjacentes. Não estão disponíveis para pessoas dos EUA (US persons). Leia os <a href="/disclosures">avisos legais</a> e comece com pouco.</p>`,
  related: [pathOf('pt-BR', 'what-is'), pathOf('pt-BR', 'redeem'), pathOf('pt-BR', 'create')],
}

const mag7: SitePage = {
  key: 'mag7', lang: 'pt-BR',
  path: pathOf('pt-BR', 'mag7'),
  title: 'Índice das 7 Magníficas por valor de mercado | Inphinity',
  description: 'Como a Inphinity pondera um índice das 7 Magníficas pelo valor de mercado ao vivo: preço onchain × ações em circulação informadas à SEC, em um token na Base.',
  h1: 'Um índice das 7 Magníficas onchain, ponderado por valor de mercado',
  short: 'Índice das 7 Magníficas',
  kind: 'article', eyebrow: 'Índices', published: '2026-12-10', updated: UPDATED,
  lead: 'As “7 Magníficas” (Magnificent 7) são as sete maiores empresas de tecnologia dos EUA em valor de mercado. A Inphinity pode montar um índice das ações tokenizadas delas, ponderado pelo valor de mercado ao vivo.',
  body: `<h2>As sete</h2>
<p>Apple, Microsoft, Nvidia, Alphabet, Amazon, Meta e Tesla. Juntas, elas representam uma grande parte do valor do mercado de ações dos EUA, e é por isso que muitos investidores as acompanham como um grupo.</p>
${MAG7_BAR}
<p class="s-caption">Pesos de exemplo, apenas ilustrativos. Os pesos ao vivo mudam com os preços.</p>

<h2>Como os pesos por valor de mercado são calculados</h2>
<ol>
<li><b>Preço:</b> o preço atual de cada empresa, pelo feed da Chainlink na Base.</li>
<li><b>Ações em circulação:</b> do documento mais recente que cada empresa entregou à SEC.</li>
<li><b>Valor de mercado</b> = preço × ações. O peso de cada empresa é a participação dela no total das sete.</li>
<li><b>Arredondamento:</b> os pesos são arredondados para pontos-base inteiros, para que somem exatamente 100%.</li>
</ol>
<p>Como os pesos acompanham os preços, um índice por valor de mercado usa rebalanceamento manual: você propõe novos pesos ao vivo quando quiser atualizá-los. Uma versão com pesos iguais (<b>Mag 7, equal</b>) pode se rebalancear automaticamente todo mês.</p>

<h2>Crie em uma transação</h2>
<p>Em <a href="/create">Create</a>, toque em <b>Mag 7, live market cap</b>. Os pesos são preenchidos com os dados ao vivo, você define o nome, a taxa e a primeira compra, e sua carteira assina. Veja <a href="${pathOf('pt-BR', 'create')}">o guia completo de criação</a>.</p>

<h2>Ou compre um que já existe</h2>
<p>Alguns índices das 7 Magníficas já estão no ar na Base. <a href="/indexes">Veja os índices</a> e compare pesos e taxas antes de comprar.</p>

<p class="s-notice">Listar uma empresa não significa que ela endosse a Inphinity ou seja afiliada a ela, e tokens de índice não dão direitos sobre essas empresas.</p>`,
  related: [pathOf('pt-BR', 'create'), pathOf('pt-BR', 'tokenized'), pathOf('pt-BR', 'vs-etfs')],
}

export const LEARN_PAGES: SitePage[] = [whatIsIndexToken, tokenizedStocks, howToBuy, howToCreate, redeem, vsEtfs, mag7]

export const LEARN_HUB: SitePage = {
  key: 'learn', lang: 'pt-BR',
  path: pathOf('pt-BR', 'learn'),
  title: 'Guias: ações tokenizadas e tokens de índice | Inphinity',
  description: 'Guias curtos sobre tokens de índice de ações e ações tokenizadas na Base: o que são, como comprar, criar e resgatar, e como se comparam aos ETFs.',
  h1: 'Aprenda sobre ações tokenizadas e tokens de índice',
  kind: 'hub', eyebrow: 'Guias', published: '2026-12-10', updated: UPDATED,
  lead: 'Guias curtos e diretos sobre tokens de índice e ações tokenizadas na Base, e sobre como fazer cada coisa na Inphinity.',
  body: learnHubBody(LEARN_PAGES, 'Guia'),
}

export const LANDING: SitePage = {
  key: 'landing', lang: 'pt-BR',
  path: pathOf('pt-BR', 'landing'),
  title: 'Inphinity · Crie seu próprio índice de ações tokenizadas',
  description: 'Crie, compre e resgate tokens de índice de ações tokenizadas na Base, da sua carteira. Um token contém a cesta inteira. Não disponível para pessoas dos EUA.',
  h1: 'Crie seu próprio índice de ações tokenizadas',
  kind: 'landing', published: '2026-12-10', updated: UPDATED,
  body: landingBody,
  faq: LANDING_FAQ,
}

/** The Brazilian Portuguese pages. Every language's pages: pages.ts. */
export const PAGES: SitePage[] = [LANDING, LEARN_HUB, ...LEARN_PAGES]
