// Interface language. The app is written in English; this translates what reaches the screen, at two choke points:
// the lens (Screens.show) and the phone page (every text node and label, watched with a MutationObserver). So messages
// from the server ("You have no XRP", "Alert: BTC rises to $70,000.00") are translated too, without touching where
// they are made. Keys are the English text; "{x}" marks a part that changes (it is translated again if it is text).
// The G2 font has Latin-1, so pt/es accents show on the lens.

export type Lang = 'en' | 'pt' | 'es';
type Dict = Record<string, string>;

const pt: Dict = {
  // ---- bar, headers, settings
  Portfolio: 'Carteira', Chart: 'Gráfico', Trade: 'Trocar', Markets: 'Mercados', Alerts: 'Alertas', Settings: 'Configurações',
  'Auto-buy': 'Compra automática', Glasses: 'Óculos', 'App language': 'Idioma do app',
  'Language you speak to the glasses': 'Idioma em que você fala com o óculos', 'Same as the app': 'Igual ao app',
  'Commands in the other two languages are understood too; this one is heard best.': 'Comandos nos outros dois idiomas também são entendidos; este é o que ele ouve melhor.',
  'Demo trading only.': 'Só conta demo.', 'Nothing here is advice.': 'Nada aqui é recomendação.',
  // ---- portfolio
  'Total balance (USD)': 'Saldo total (USD)', 'Unrealized P&L': 'L/P não realizado', 'P&L': 'L/P', Asset: 'Ativo', Value: 'Valor',
  'Rehearsal · sample portfolio': 'Ensaio · carteira de exemplo', 'OKX demo account': 'Conta demo OKX', 'You hold': 'Você tem', 'avg cost': 'custo médio',
  'Your position': 'Sua posição', "You don't hold {c} yet.": 'Você ainda não tem {c}.',
  // ---- chart
  'Chart reading · a description of the chart, not advice': 'Leitura do gráfico · uma descrição, não uma recomendação',
  'Support, resistance and trend line': 'Suporte, resistência e linha de tendência', Reading: 'Leitura',
  Buy: 'Comprar', Sell: 'Vender', 'Buy {c}': 'Comprar {c}', 'Sell {c}': 'Vender {c}', 'Buy $': 'Comprar $', 'Sell $': 'Vender $',
  // ---- markets
  'Your watchlist': 'Seus favoritos', Watchlist: 'Favoritos', 'Watchlist shows on your glasses': 'Os favoritos aparecem no óculos',
  'All coins on OKX · by market cap · tap ☆ to follow': 'Todas as moedas da OKX · por valor de mercado · toque ☆ para seguir',
  'Search BTC, PEPE, SUI...': 'Buscar BTC, PEPE, SUI...', 'Show more': 'Mostrar mais', 'No coin matches.': 'Nenhuma moeda encontrada.',
  'Nothing saved yet. Tap ☆ on any coin below.': 'Nada salvo ainda. Toque ☆ numa moeda abaixo.', Catalog: 'Catálogo',
  'Market cap and categories:': 'Valor de mercado e categorias:', '. Prices: OKX.': '. Preços: OKX.', All: 'Todas', 'All coins': 'Todas as moedas',
  'Add {c} to watchlist': 'Adicionar {c} aos favoritos', 'Remove {c} from watchlist': 'Tirar {c} dos favoritos',
  '{c} added to your watchlist': '{c} adicionado aos favoritos', '★ {c} added to your watchlist': '★ {c} adicionado aos favoritos',
  '{c} removed from your watchlist': '{c} removido dos favoritos',
  // ---- trade
  'You give': 'Você dá', 'You get': 'Você recebe', 'Coin you give': 'Moeda que você dá', 'Coin you get': 'Moeda que você recebe',
  'Amount you give': 'Quanto você dá', 'Switch the two coins': 'Inverter as moedas', 'Review trade': 'Revisar troca', Max: 'Máx',
  'Convert on OKX': 'Convert na OKX', 'OKX Convert': 'Convert da OKX', 'Rehearsal · simulated': 'Ensaio · simulado', 'Other coins': 'Outras moedas',
  'Balance {q} {c}': 'Saldo {q} {c}', 'Getting a quote...': 'Pedindo cotação...', 'Loading your portfolio...': 'Carregando sua carteira...',
  'Nothing to trade yet: your portfolio is empty.': 'Nada para trocar: sua carteira está vazia.', "You don't hold {c}": 'Você não tem {c}',
  'You confirm on the glasses or here. OKX Convert when available, otherwise two orders through USDT.': 'Você confirma no óculos ou aqui. Usa o Convert da OKX quando dá; senão, duas ordens via USDT.',
  'Trade {q} {a} for ~{g} {b}': 'Trocar {q} {a} por ~{g} {b}',
  '~{m} · 1 {a} = {r} {b} · OKX Convert, price locked': '~{m} · 1 {a} = {r} {b} · Convert da OKX, preço travado',
  '~{m} · 1 {a} = {r} {b} · two orders through USDT': '~{m} · 1 {a} = {r} {b} · duas ordens via USDT',
  // ---- alerts / auto-buy (phone)
  'New alert': 'Novo alerta', 'Price crosses': 'Preço cruza', 'Moves %': 'Variação %', 'Price in USD': 'Preço em USD',
  'Every time it crosses': 'Toda vez que cruzar', '(off: once, then it turns off)': '(desmarcado: avisa uma vez e desliga)',
  'Add alert': 'Criar alerta', 'Your alerts': 'Seus alertas', 'No alerts yet.': 'Nenhum alerta ainda.', 'Shown on your glasses': 'Aparece no seu óculos',
  'rises above': 'sobe acima de', 'falls below': 'cai abaixo de', 'moves up or down': 'sobe ou desce', rises: 'sobe', falls: 'cai',
  'rises to': 'sobe para', 'falls to': 'cai para', Within: 'Em até', 'in 15 min': 'em 15 min', 'in 1 hour': 'em 1 hora', 'in 24 hours': 'em 24 horas',
  '15 min': '15 min', '1 hour': '1 hora', '24 hours': '24 horas', Direction: 'Direção', Coin: 'Moeda', of: 'de',
  'Once, then it turns off': 'Uma vez, depois desliga', Once: 'Uma vez', Repeats: 'Repete', 'Once or every time': 'Uma vez ou sempre',
  'At most once per window': 'No máximo uma vez por janela', Edit: 'Editar', Delete: 'Apagar', Remove: 'Remover', Save: 'Salvar',
  'Cancel edit': 'Cancelar edição', 'Edit alert': 'Editar alerta', 'Alert saved': 'Alerta salvo', 'Alert set': 'Alerta criado', 'Alert · {t}': 'Alerta · {t}',
  'Turn off': 'Desligar', 'Turn on': 'Ligar', Off: 'Desligado', 'Fired {w} · off': 'Disparou {w} · desligado',
  '{c} now {p}': '{c} agora {p}', '{c} now {p} · {x}': '{c} agora {p} · {x}', 'Now {p}.': 'Agora {p}.',
  '{n}% above now': '{n}% acima do atual', '{n}% below now': '{n}% abaixo do atual',
  '{c} rises above {p}': '{c} sobe acima de {p}', '{c} falls below {p}': '{c} cai abaixo de {p}',
  '{c} rises {n}% in {w}': '{c} sobe {n}% em {w}', '{c} falls {n}% in {w}': '{c} cai {n}% em {w}', '{c} moves {n}% in {w}': '{c} varia {n}% em {w}',
  '{c} rises to {p}': '{c} sobe para {p}', '{c} falls to {p}': '{c} cai para {p}', '{x}  (off)': '{x}  (desligado)',
  'New auto-buy': 'Nova compra automática', 'Edit auto-buy': 'Editar compra automática', 'Confirm auto-buy': 'Confirmar compra automática',
  'Trigger orders on OKX': 'Ordens de gatilho na OKX', 'Rehearsal · simulated here': 'Ensaio · simulado aqui', '$ amount': 'Valor em $',
  'when the price reaches': 'quando o preço chegar a', Waiting: 'Aguardando', Done: 'Executadas', 'Nothing waiting.': 'Nada aguardando.', 'Nothing yet.': 'Nada ainda.',
  'Auto-buy set': 'Compra automática criada', 'Auto-buy updated': 'Compra automática atualizada', 'Auto-buy canceled': 'Compra automática cancelada',
  'Cancel order': 'Cancelar ordem', 'Set again': 'Criar de novo', 'Set this auto-buy again': 'Criar esta compra de novo',
  'Auto-buy {m} of {c}': 'Compra automática de {m} em {c}', 'Buy {m} of {c} when it {x} {p}': 'Comprar {m} de {c} quando {x} {p}',
  'When {c} {x} {p}, buy {m} of {d} at market, once.': 'Quando {c} {x} {p}, compra {m} de {d} a mercado, uma vez.',
  'Bought {q} {c} at {p}': 'Comprou {q} {c} a {p}', 'Not bought: {e}': 'Não comprou: {e}',
  '{c} now {p} · it buys if the price falls {n}': '{c} agora {p} · compra se o preço cair {n}', '{c} now {p} · it buys if the price rises {n}': '{c} agora {p} · compra se o preço subir {n}',
  'when the price rises to {p} · OKX trigger order': 'quando o preço subir para {p} · ordem de gatilho da OKX',
  'when the price falls to {p} · OKX trigger order': 'quando o preço cair para {p} · ordem de gatilho da OKX',
  'Type a price': 'Digite um preço', 'Type how many dollars to buy': 'Digite quantos dólares comprar', 'Auto-buys are capped at US$ 1.000': 'Compras automáticas têm limite de US$ 1.000',
  'A trigger order on your OKX demo account: when the price reaches your level, OKX buys at market, once. It waits on OKX, so it works with this app and the glasses off, and you see it in the OKX app too. Trigger orders you make in the OKX app show up here. Up to $1,000.':
    'Uma ordem de gatilho na sua conta demo da OKX: quando o preço chega no seu nível, a OKX compra a mercado, uma vez. Ela fica na OKX, então funciona com este app e o óculos desligados, e aparece também no app da OKX. Ordens de gatilho feitas no app da OKX aparecem aqui. Até US$ 1.000.',
  'Rehearsal mode (no OKX key): auto-buys are simulated by this app and need it running. With a demo key in .env they become trigger orders on OKX, which run with the app and the glasses off. Up to $1,000.':
    'Modo ensaio (sem chave da OKX): as compras automáticas são simuladas por este app e precisam dele rodando. Com uma chave demo no .env elas viram ordens de gatilho na OKX, que funcionam com o app e o óculos desligados. Até US$ 1.000.',
  // ---- confirm sheet, keypad, glasses section
  'Confirm on glasses or here': 'Confirme no óculos ou aqui', Confirm: 'Confirmar', Cancel: 'Cancelar', Continue: 'Continuar', Review: 'Revisar',
  Close: 'Fechar', Back: 'Voltar', Send: 'Enviar', 'Hold to talk': 'Segure para falar', 'Listening... release to send': 'Ouvindo... solte para enviar',
  'Say it · hold to talk, or type': 'Fale · segure para falar, ou digite', 'buy 50 dollars of bitcoin': 'compra 50 dólares de bitcoin',
  Ring: 'Anel', Tap: 'Toque', 'Double tap': 'Toque duplo', 'Scroll up': 'Rolar para cima', 'Scroll down': 'Rolar para baixo',
  'Menu · tap, then hold': 'Menu · toque e segure', Activity: 'Atividade',
  '{s} {m} of {c}': '{s} {m} de {c}', 'Buy {q} {c}': 'Comprar {q} {c}', 'Sell {q} {c}': 'Vender {q} {c}',
  '~{q} {c} · you have {m}': '~{q} {c} · você tem {m}', '~{q} {c} · ~{m} · you hold {h}': '~{q} {c} · ~{m} · você tem {h}',
  // ---- lens
  'OKX on G2\nConnecting to OKX...': 'OKX no G2\nConectando à OKX...',
  'PORTFOLIO  /  WATCHLIST': 'CARTEIRA  /  FAVORITOS', 'PORTFOLIO  ·  {v}': 'CARTEIRA  ·  {v}', 'ALL COINS  ·  by market cap': 'TODAS AS MOEDAS  ·  por valor de mercado',
  '{c}  ·  page {p} of {n}  ·  ★ = watchlist': '{c}  ·  página {p} de {n}  ·  ★ = favorito',
  'Top 100': 'Top 100', 'Every coin on OKX': 'Todas as moedas da OKX', 'Empty  ·  add coins from All coins': 'Vazio  ·  adicione em Todas as moedas',
  '+  All coins on OKX': '+  Todas as moedas da OKX', '★  Watchlist  ·  {n} coins you follow': '★  Favoritos  ·  {n} moedas que você segue',
  '★  Watchlist  ·  1 coin you follow': '★  Favoritos  ·  1 moeda que você segue', '▶  Next page': '▶  Próxima página', '◀  First page': '◀  Primeira página',
  'Portfolio  ·  demo': 'Carteira  ·  demo', 'Alerts and auto-buys': 'Alertas e compras automáticas', 'My alerts': 'Meus alertas',
  'OKX news': 'Notícias da OKX', 'OKX news on your coins': 'Notícias da OKX das suas moedas', Refresh: 'Atualizar',
  'None on. Set them on the phone.': 'Nenhum ligado. Crie pelo celular.', 'Nothing here yet.': 'Nada aqui ainda.',
  'Chart reading  ·  support, resistance, trend': 'Leitura do gráfico  ·  suporte, resistência, tendência',
  'Buy {c}  ·  choose the amount': 'Comprar {c}  ·  escolher o valor', 'Sell {c}  ·  amount or %': 'Vender {c}  ·  valor ou %',
  'Trade {c} for another coin': 'Trocar {c} por outra moeda', '★  In your watchlist  ·  remove': '★  Nos favoritos  ·  tirar',
  '☆  Add {c} to your watchlist': '☆  Adicionar {c} aos favoritos', 'Alert me below {p}': 'Me avise abaixo de {p}', 'Alert me above {p}': 'Me avise acima de {p}',
  'TRADE {c} FOR': 'TROCAR {c} POR', '{a} → {b}  ·  how much': '{a} → {b}  ·  quanto', 'All  ·  {x}': 'Tudo  ·  {x}',
  'Getting a quote from OKX...': 'Pedindo cotação à OKX...', "Can't trade\n{e}": 'Não deu para trocar\n{e}',
  'BUY  {c}  ·  how much?': 'COMPRAR  {c}  ·  quanto?', 'SELL  {c}  ·  how much?': 'VENDER  {c}  ·  quanto?',
  '~{q} {c}   ·   you have {m}': '~{q} {c}   ·   você tem {m}', '~{q} {c}   ·   ~{m}   ·   of {h}': '~{q} {c}   ·   ~{m}   ·   de {h}',
  'scroll: change   ·   tap: continue   ·   or type on phone': 'role: muda   ·   toque: continua   ·   ou digite no celular',
  'No USDT to buy with': 'Sem USDT para comprar', '{m} ready to buy with': '{m} disponível para comprar', 'add USDT to your OKX account first': 'coloque USDT na sua conta OKX antes',
  'You hold {q} {c}  ·  {m}  ·  P&L {x}': 'Você tem {q} {c}  ·  {m}  ·  L/P {x}',
  '{c}  {t}  ·  chart reading': '{c}  {t}  ·  leitura do gráfico', '{c}  {t}  ·  chart reading  ·  not advice': '{c}  {t}  ·  leitura do gráfico  ·  não é recomendação',
  'Reading the chart...': 'Lendo o gráfico...', 'Nothing clear on this chart.': 'Nada claro neste gráfico.', "Couldn't read this chart now.": 'Não deu para ler o gráfico agora.',
  'Open a coin first': 'Abra uma moeda antes', 'say: show bitcoin weekly': 'diga: mostra o bitcoin no semanal', 'Which coin?': 'Qual moeda?',
  'say: chart reading of bitcoin': 'diga: leitura do gráfico do bitcoin',
  'BUY  {c}': 'COMPRAR  {c}', 'SELL  {c}': 'VENDER  {c}', 'AUTO-BUY  {c}': 'COMPRA AUTOMÁTICA  {c}', 'TRADE  {a}  →  {b}': 'TROCAR  {a}  →  {b}',
  '{a} at {p}\nFee ~{f}': '{a} a {p}\nTaxa ~{f}',
  'when the price rises to {p}\nan OKX trigger order, it waits on OKX': 'quando o preço subir para {p}\numa ordem de gatilho, fica na OKX',
  'when the price falls to {p}\nan OKX trigger order, it waits on OKX': 'quando o preço cair para {p}\numa ordem de gatilho, fica na OKX',
  'for ~{q} {c}   (~{m})\nOKX Convert, price locked': 'por ~{q} {c}   (~{m})\nConvert da OKX, preço travado',
  'for ~{q} {c}   (~{m})\ntwo orders through USDT': 'por ~{q} {c}   (~{m})\nduas ordens via USDT',
  'for ~{q} {c}   (~{m})\none market order': 'por ~{q} {c}   (~{m})\numa ordem a mercado',
  '~{m} · 1 {a} = {r} {b} · one market order': '~{m} · 1 {a} = {r} {b} · uma ordem a mercado',
  'tap to confirm      double tap to cancel': 'toque confirma      dois toques cancelam',
  'Sending to OKX...': 'Enviando para a OKX...', 'Bought {q} {c}\n{m} at {p}': 'Comprou {q} {c}\n{m} a {p}', 'Sold {q} {c}\n{m} at {p}': 'Vendeu {q} {c}\n{m} a {p}',
  'Order sent\nBuy {c}, waiting for the fill': 'Ordem enviada\nCompra de {c}, aguardando execução', 'Order sent\nSell {c}, waiting for the fill': 'Ordem enviada\nVenda de {c}, aguardando execução',
  'Not sent\n{e}': 'Não enviada\n{e}', 'Cancelled. Nothing was sent.': 'Cancelado. Nada foi enviado.', 'Time is up. Nothing was sent.': 'Acabou o tempo. Nada foi enviado.',
  'Auto-buy set\n{m} of {c} at {p}': 'Compra automática criada\n{m} de {c} a {p}', 'see it in the Auto-buy tab': 'veja na aba de compras automáticas',
  'Traded {q} {a}\nfor {g} {b}': 'Trocou {q} {a}\npor {g} {b}',
  'shows here and on your phone': 'aparece aqui e no celular', "Can't do that\n{e}": 'Não deu\n{e}', 'hold to answer': 'segure para responder',
  'hold to try again': 'segure para tentar de novo', 'Listening...': 'Ouvindo...', 'release to send': 'solte para enviar', 'Got it...': 'Entendendo...',
  "Didn't hear anything": 'Não ouvi nada', 'hold, speak, then release': 'segure, fale e solte', "Couldn't understand\n{e}": 'Não entendi\n{e}',
  "Can't reach the server": 'Sem conexão com o servidor', 'Check that the backend is running': 'Confira se o backend está rodando',
  '● {c} rose above {p}\nnow {x}': '● {c} subiu acima de {p}\nagora {x}', '● {c} fell below {p}\nnow {x}': '● {c} caiu abaixo de {p}\nagora {x}',
  '● {c} {chg} in {n} min\nnow {x}': '● {c} {chg} em {n} min\nagora {x}', '● {c} {chg} in {n} h\nnow {x}': '● {c} {chg} em {n} h\nagora {x}',
  '● Auto-buy {c} done\nbought {m} at {p}': '● Compra automática de {c} feita\ncomprou {m} a {p}', '● Auto-buy {c} not done\n{e}': '● Compra automática de {c} não feita\n{e}',
  'tap to open {c}': 'toque para abrir {c}',
  // ---- server messages (info lines, errors)
  'Alert: {c} rises to {p}': 'Alerta: {c} sobe para {p}', 'Alert: {c} falls to {p}': 'Alerta: {c} cai para {p}',
  'Alert: {c} rises {n}% in {w}': 'Alerta: {c} sobe {n}% em {w}', 'Alert: {c} falls {n}% in {w}': 'Alerta: {c} cai {n}% em {w}', 'Alert: {c} moves {n}% in {w}': 'Alerta: {c} varia {n}% em {w}',
  'Deleted {n} alerts on {c}': '{n} alertas de {c} apagados', 'Deleted {n} alerts': '{n} alertas apagados', 'Deleted 1 alert on {c}': '1 alerta de {c} apagado',
  'Deleted 1 alert': '1 alerta apagado', 'No alerts to delete': 'Nenhum alerta para apagar', '{c} alerts': 'Alertas de {c}',
  'You have no {c}': 'Você não tem {c}', 'You have only {q} {c}': 'Você só tem {q} {c}', 'Not enough USDT ({m})': 'USDT insuficiente ({m})',
  'Below the minimum ({q} {c})': 'Abaixo do mínimo ({q} {c})', 'Voice orders are capped at {m}': 'Ordens por voz têm limite de {m}',
  'Trades are capped at {m}': 'Trocas têm limite de {m}', 'Auto-buys are capped at {m}': 'Compras automáticas têm limite de {m}',
  '{c} is not traded against USDT on OKX': '{c} não é negociado contra USDT na OKX', '{c} is not tradable here': '{c} não é negociável aqui',
  'Pick two coins': 'Escolha duas moedas', 'Pick two different coins': 'Escolha duas moedas diferentes', 'How much?': 'Quanto?',
  'Nothing to confirm': 'Nada para confirmar', 'Preview expired, say it again': 'A prévia expirou, fale de novo',
  'The price moved more than 1%. Nothing was traded, try again': 'O preço mudou mais de 1%. Nada foi trocado, tente de novo',
  'Sold {q} {a} for {m}, but buying {b} failed: {e}. The {m2} is in USDT': 'Vendeu {q} {a} por {m}, mas a compra de {b} falhou: {e}. Os {m2} estão em USDT',
  'No price yet, try again': 'Ainda sem preço, tente de novo', 'Pick a coin': 'Escolha uma moeda',
  // ---- chart reading sentences (server)
  'Double top near {p}': 'Topo duplo perto de {p}', 'Double bottom near {p}': 'Fundo duplo perto de {p}', 'Range between {a} and {b}': 'Lateral entre {a} e {b}',
  'Rising trend line since {d} · {n} touches': 'Linha de alta desde {d} · {n} toques', 'Falling trend line since {d} · {n} touches': 'Linha de baixa desde {d} · {n} toques',
  'Higher highs and higher lows': 'Topos e fundos mais altos', 'Lower highs and lower lows': 'Topos e fundos mais baixos',
  'Price is inside a zone {a}-{b} · tested {n}×': 'Preço dentro da zona {a}-{b} · testada {n}×',
  'Resistance {a}-{b} · tested {n}×': 'Resistência {a}-{b} · testada {n}×', 'Support {a}-{b} · tested {n}×': 'Suporte {a}-{b} · testado {n}×',
  // ---- coin picker, new forms
  '{a} at {p} · fee ~{f}': '{a} a {p} · taxa ~{f}', 'Auto-buy: bought {m} of {c} at {p}': 'Compra automática: comprou {m} de {c} a {p}',
  ' · made in the OKX app': ' · criada no app da OKX', ' · last {w}': ' · última {w}', '{s} · {w}': '{s} · {w}',
  'Buy or sell? Say it again in one go': 'Comprar ou vender? Fale de novo, de uma vez',
  'Choose a coin': 'Escolha uma moeda', 'Search a coin or ticker': 'Buscar moeda ou ticker', 'Alert on which coin?': 'Alerta em qual moeda?',
  'Auto-buy which coin?': 'Comprar qual moeda?', 'Amount to buy': 'Quanto comprar', 'When the price reaches': 'Quando o preço chegar a',
  'When the price': 'Quando o preço', 'Rises above': 'Subir acima de', 'Falls below': 'Cair abaixo de', Price: 'Preço', 'When it': 'Quando',
  Rises: 'Subir', Falls: 'Cair', 'Either way': 'Os dois', By: 'Quanto', 'Off: it alerts once, then turns off': 'Desmarcado: avisa uma vez e desliga',
  'Now {p}': 'Agora {p}',
  'It is already above that, so this fires the next time it crosses.': 'Já está acima disso, então dispara na próxima vez que cruzar.',
  'It is already below that, so this fires the next time it crosses.': 'Já está abaixo disso, então dispara na próxima vez que cruzar.',
  'It buys if the price falls {n} to {p}': 'Compra se o preço cair {n}, até {p}', 'It buys if the price rises {n} to {p}': 'Compra se o preço subir {n}, até {p}',
  'When {c} falls to {p}, buy {m} of {d} at market, once.': 'Quando {c} cair para {p}, compra {m} de {d} a mercado, uma vez.',
  'When {c} rises to {p}, buy {m} of {d} at market, once.': 'Quando {c} subir para {p}, compra {m} de {d} a mercado, uma vez.',
  'When {c} reaches {p}, buy {m} of {d} at market, once.': 'Quando {c} chegar a {p}, compra {m} de {d} a mercado, uma vez.',
  'This replaces the order you are editing.': 'Isso substitui a ordem que você está editando.',
  'Buy {m} of {c} when it falls to {p}': 'Comprar {m} de {c} quando cair para {p}', 'Buy {m} of {c} when it rises to {p}': 'Comprar {m} de {c} quando subir para {p}',
  'Buy {m} of {c} when it reaches {p}': 'Comprar {m} de {c} quando chegar a {p}', 'Waiting · {c} now {p}, {n} to go': 'Aguardando · {c} agora {p}, faltam {n}',
};

const es: Dict = {
  '{a} at {p} · fee ~{f}': '{a} a {p} · comisión ~{f}', 'Auto-buy: bought {m} of {c} at {p}': 'Compra automática: compró {m} de {c} a {p}',
  ' · made in the OKX app': ' · creada en la app de OKX', ' · last {w}': ' · última {w}',
  'Choose a coin': 'Elige una moneda', 'Search a coin or ticker': 'Buscar moneda o ticker', 'Alert on which coin?': '¿Alerta en qué moneda?',
  'Auto-buy which coin?': '¿Comprar qué moneda?', 'Amount to buy': 'Cuánto comprar', 'When the price reaches': 'Cuando el precio llegue a',
  'When the price': 'Cuando el precio', 'Rises above': 'Suba por encima de', 'Falls below': 'Baje por debajo de', Price: 'Precio', 'When it': 'Cuando',
  Rises: 'Suba', Falls: 'Baje', 'Either way': 'Ambos', By: 'Cuánto', 'Off: it alerts once, then turns off': 'Sin marcar: avisa una vez y se desactiva',
  'Now {p}': 'Ahora {p}',
  'It is already above that, so this fires the next time it crosses.': 'Ya está por encima, así que salta la próxima vez que cruce.',
  'It is already below that, so this fires the next time it crosses.': 'Ya está por debajo, así que salta la próxima vez que cruce.',
  'It buys if the price falls {n} to {p}': 'Compra si el precio baja {n}, hasta {p}', 'It buys if the price rises {n} to {p}': 'Compra si el precio sube {n}, hasta {p}',
  'When {c} falls to {p}, buy {m} of {d} at market, once.': 'Cuando {c} baje a {p}, compra {m} de {d} a mercado, una vez.',
  'When {c} rises to {p}, buy {m} of {d} at market, once.': 'Cuando {c} suba a {p}, compra {m} de {d} a mercado, una vez.',
  'When {c} reaches {p}, buy {m} of {d} at market, once.': 'Cuando {c} llegue a {p}, compra {m} de {d} a mercado, una vez.',
  'This replaces the order you are editing.': 'Esto reemplaza la orden que estás editando.',
  'Buy {m} of {c} when it falls to {p}': 'Comprar {m} de {c} cuando baje a {p}', 'Buy {m} of {c} when it rises to {p}': 'Comprar {m} de {c} cuando suba a {p}',
  'Buy {m} of {c} when it reaches {p}': 'Comprar {m} de {c} cuando llegue a {p}', 'Waiting · {c} now {p}, {n} to go': 'En espera · {c} ahora {p}, faltan {n}',
  Portfolio: 'Cartera', Chart: 'Gráfico', Trade: 'Cambiar', Markets: 'Mercados', Alerts: 'Alertas', Settings: 'Ajustes',
  'Auto-buy': 'Compra automática', Glasses: 'Gafas', 'App language': 'Idioma de la app',
  'Language you speak to the glasses': 'Idioma en que hablas a las gafas', 'Same as the app': 'Igual que la app',
  'Commands in the other two languages are understood too; this one is heard best.': 'También entiende comandos en los otros dos idiomas; este es el que mejor oye.',
  'Demo trading only.': 'Solo cuenta demo.', 'Nothing here is advice.': 'Nada aquí es un consejo.',
  'Total balance (USD)': 'Saldo total (USD)', 'Unrealized P&L': 'G/P no realizado', 'P&L': 'G/P', Asset: 'Activo', Value: 'Valor',
  'Rehearsal · sample portfolio': 'Ensayo · cartera de ejemplo', 'OKX demo account': 'Cuenta demo de OKX', 'You hold': 'Tienes', 'avg cost': 'costo medio',
  'Your position': 'Tu posición', "You don't hold {c} yet.": 'Todavía no tienes {c}.',
  'Chart reading · a description of the chart, not advice': 'Lectura del gráfico · una descripción, no un consejo',
  'Support, resistance and trend line': 'Soporte, resistencia y línea de tendencia', Reading: 'Lectura',
  Buy: 'Comprar', Sell: 'Vender', 'Buy {c}': 'Comprar {c}', 'Sell {c}': 'Vender {c}', 'Buy $': 'Comprar $', 'Sell $': 'Vender $',
  'Your watchlist': 'Tus favoritos', Watchlist: 'Favoritos', 'Watchlist shows on your glasses': 'Tus favoritos aparecen en las gafas',
  'All coins on OKX · by market cap · tap ☆ to follow': 'Todas las monedas de OKX · por capitalización · toca ☆ para seguir',
  'Search BTC, PEPE, SUI...': 'Buscar BTC, PEPE, SUI...', 'Show more': 'Mostrar más', 'No coin matches.': 'Ninguna moneda coincide.',
  'Nothing saved yet. Tap ☆ on any coin below.': 'Nada guardado aún. Toca ☆ en una moneda abajo.', Catalog: 'Catálogo',
  'Market cap and categories:': 'Capitalización y categorías:', '. Prices: OKX.': '. Precios: OKX.', All: 'Todas', 'All coins': 'Todas las monedas',
  'Add {c} to watchlist': 'Añadir {c} a favoritos', 'Remove {c} from watchlist': 'Quitar {c} de favoritos',
  '{c} added to your watchlist': '{c} añadido a favoritos', '★ {c} added to your watchlist': '★ {c} añadido a favoritos',
  '{c} removed from your watchlist': '{c} quitado de favoritos',
  'You give': 'Das', 'You get': 'Recibes', 'Coin you give': 'Moneda que das', 'Coin you get': 'Moneda que recibes',
  'Amount you give': 'Cuánto das', 'Switch the two coins': 'Invertir las monedas', 'Review trade': 'Revisar cambio', Max: 'Máx',
  'Convert on OKX': 'Convert en OKX', 'OKX Convert': 'Convert de OKX', 'Rehearsal · simulated': 'Ensayo · simulado', 'Other coins': 'Otras monedas',
  'Balance {q} {c}': 'Saldo {q} {c}', 'Getting a quote...': 'Pidiendo cotización...', 'Loading your portfolio...': 'Cargando tu cartera...',
  'Nothing to trade yet: your portfolio is empty.': 'Nada para cambiar: tu cartera está vacía.', "You don't hold {c}": 'No tienes {c}',
  'You confirm on the glasses or here. OKX Convert when available, otherwise two orders through USDT.': 'Confirmas en las gafas o aquí. Usa Convert de OKX cuando se puede; si no, dos órdenes vía USDT.',
  'Trade {q} {a} for ~{g} {b}': 'Cambiar {q} {a} por ~{g} {b}',
  '~{m} · 1 {a} = {r} {b} · OKX Convert, price locked': '~{m} · 1 {a} = {r} {b} · Convert de OKX, precio fijado',
  '~{m} · 1 {a} = {r} {b} · two orders through USDT': '~{m} · 1 {a} = {r} {b} · dos órdenes vía USDT',
  'New alert': 'Nueva alerta', 'Price crosses': 'Precio cruza', 'Moves %': 'Variación %', 'Price in USD': 'Precio en USD',
  'Every time it crosses': 'Cada vez que cruce', '(off: once, then it turns off)': '(sin marcar: avisa una vez y se desactiva)',
  'Add alert': 'Crear alerta', 'Your alerts': 'Tus alertas', 'No alerts yet.': 'Aún no hay alertas.', 'Shown on your glasses': 'Aparece en tus gafas',
  'rises above': 'sube por encima de', 'falls below': 'baja por debajo de', 'moves up or down': 'sube o baja', rises: 'sube', falls: 'baja',
  'rises to': 'sube a', 'falls to': 'baja a', Within: 'En', 'in 15 min': 'en 15 min', 'in 1 hour': 'en 1 hora', 'in 24 hours': 'en 24 horas',
  '15 min': '15 min', '1 hour': '1 hora', '24 hours': '24 horas', Direction: 'Dirección', Coin: 'Moneda', of: 'de',
  'Once, then it turns off': 'Una vez y se desactiva', Once: 'Una vez', Repeats: 'Se repite', 'Once or every time': 'Una vez o siempre',
  'At most once per window': 'Como máximo una vez por ventana', Edit: 'Editar', Delete: 'Eliminar', Remove: 'Quitar', Save: 'Guardar',
  'Cancel edit': 'Cancelar edición', 'Edit alert': 'Editar alerta', 'Alert saved': 'Alerta guardada', 'Alert set': 'Alerta creada', 'Alert · {t}': 'Alerta · {t}',
  'Turn off': 'Apagar', 'Turn on': 'Encender', Off: 'Apagada', 'Fired {w} · off': 'Saltó {w} · apagada',
  '{c} now {p}': '{c} ahora {p}', '{c} now {p} · {x}': '{c} ahora {p} · {x}', 'Now {p}.': 'Ahora {p}.',
  '{n}% above now': '{n}% por encima del actual', '{n}% below now': '{n}% por debajo del actual',
  '{c} rises above {p}': '{c} sube por encima de {p}', '{c} falls below {p}': '{c} baja por debajo de {p}',
  '{c} rises {n}% in {w}': '{c} sube {n}% en {w}', '{c} falls {n}% in {w}': '{c} baja {n}% en {w}', '{c} moves {n}% in {w}': '{c} varía {n}% en {w}',
  '{c} rises to {p}': '{c} sube a {p}', '{c} falls to {p}': '{c} baja a {p}', '{x}  (off)': '{x}  (apagada)',
  'New auto-buy': 'Nueva compra automática', 'Edit auto-buy': 'Editar compra automática', 'Confirm auto-buy': 'Confirmar compra automática',
  'Trigger orders on OKX': 'Órdenes de activación en OKX', 'Rehearsal · simulated here': 'Ensayo · simulado aquí', '$ amount': 'Monto en $',
  'when the price reaches': 'cuando el precio llegue a', Waiting: 'En espera', Done: 'Ejecutadas', 'Nothing waiting.': 'Nada en espera.', 'Nothing yet.': 'Nada aún.',
  'Auto-buy set': 'Compra automática creada', 'Auto-buy updated': 'Compra automática actualizada', 'Auto-buy canceled': 'Compra automática cancelada',
  'Cancel order': 'Cancelar orden', 'Set again': 'Crear de nuevo', 'Set this auto-buy again': 'Crear esta compra de nuevo',
  'Auto-buy {m} of {c}': 'Compra automática de {m} en {c}', 'Buy {m} of {c} when it {x} {p}': 'Comprar {m} de {c} cuando {x} {p}',
  'When {c} {x} {p}, buy {m} of {d} at market, once.': 'Cuando {c} {x} {p}, compra {m} de {d} a mercado, una vez.',
  'Bought {q} {c} at {p}': 'Compró {q} {c} a {p}', 'Not bought: {e}': 'No compró: {e}',
  '{c} now {p} · it buys if the price falls {n}': '{c} ahora {p} · compra si el precio baja {n}', '{c} now {p} · it buys if the price rises {n}': '{c} ahora {p} · compra si el precio sube {n}',
  'when the price rises to {p} · OKX trigger order': 'cuando el precio suba a {p} · orden de activación de OKX',
  'when the price falls to {p} · OKX trigger order': 'cuando el precio baje a {p} · orden de activación de OKX',
  'Type a price': 'Escribe un precio', 'Type how many dollars to buy': 'Escribe cuántos dólares comprar', 'Auto-buys are capped at US$ 1.000': 'Las compras automáticas tienen un límite de US$ 1.000',
  'A trigger order on your OKX demo account: when the price reaches your level, OKX buys at market, once. It waits on OKX, so it works with this app and the glasses off, and you see it in the OKX app too. Trigger orders you make in the OKX app show up here. Up to $1,000.':
    'Una orden de activación en tu cuenta demo de OKX: cuando el precio llega a tu nivel, OKX compra a mercado, una vez. Espera en OKX, así que funciona con esta app y las gafas apagadas, y también la ves en la app de OKX. Las órdenes de activación que hagas en la app de OKX aparecen aquí. Hasta US$ 1.000.',
  'Rehearsal mode (no OKX key): auto-buys are simulated by this app and need it running. With a demo key in .env they become trigger orders on OKX, which run with the app and the glasses off. Up to $1,000.':
    'Modo ensayo (sin clave de OKX): las compras automáticas las simula esta app y necesitan que esté abierta. Con una clave demo en .env pasan a ser órdenes de activación en OKX, que funcionan con la app y las gafas apagadas. Hasta US$ 1.000.',
  'Confirm on glasses or here': 'Confirma en las gafas o aquí', Confirm: 'Confirmar', Cancel: 'Cancelar', Continue: 'Continuar', Review: 'Revisar',
  Close: 'Cerrar', Back: 'Volver', Send: 'Enviar', 'Hold to talk': 'Mantén para hablar', 'Listening... release to send': 'Escuchando... suelta para enviar',
  'Say it · hold to talk, or type': 'Dilo · mantén para hablar, o escribe', 'buy 50 dollars of bitcoin': 'compra 50 dólares de bitcoin',
  Ring: 'Anillo', Tap: 'Toque', 'Double tap': 'Doble toque', 'Scroll up': 'Desplazar arriba', 'Scroll down': 'Desplazar abajo',
  'Menu · tap, then hold': 'Menú · toca y mantén', Activity: 'Actividad',
  '{s} {m} of {c}': '{s} {m} de {c}', 'Buy {q} {c}': 'Comprar {q} {c}', 'Sell {q} {c}': 'Vender {q} {c}',
  '~{q} {c} · you have {m}': '~{q} {c} · tienes {m}', '~{q} {c} · ~{m} · you hold {h}': '~{q} {c} · ~{m} · tienes {h}',
  'OKX on G2\nConnecting to OKX...': 'OKX en G2\nConectando con OKX...',
  'PORTFOLIO  /  WATCHLIST': 'CARTERA  /  FAVORITOS', 'PORTFOLIO  ·  {v}': 'CARTERA  ·  {v}', 'ALL COINS  ·  by market cap': 'TODAS LAS MONEDAS  ·  por capitalización',
  '{c}  ·  page {p} of {n}  ·  ★ = watchlist': '{c}  ·  página {p} de {n}  ·  ★ = favorito',
  'Top 100': 'Top 100', 'Every coin on OKX': 'Todas las monedas de OKX', 'Empty  ·  add coins from All coins': 'Vacío  ·  añade desde Todas las monedas',
  '+  All coins on OKX': '+  Todas las monedas de OKX', '★  Watchlist  ·  {n} coins you follow': '★  Favoritos  ·  {n} monedas que sigues',
  '★  Watchlist  ·  1 coin you follow': '★  Favoritos  ·  1 moneda que sigues', '▶  Next page': '▶  Página siguiente', '◀  First page': '◀  Primera página',
  'Portfolio  ·  demo': 'Cartera  ·  demo', 'Alerts and auto-buys': 'Alertas y compras automáticas', 'My alerts': 'Mis alertas',
  'OKX news': 'Noticias de OKX', 'OKX news on your coins': 'Noticias de OKX de tus monedas', Refresh: 'Actualizar',
  'None on. Set them on the phone.': 'Ninguna activa. Créalas en el móvil.', 'Nothing here yet.': 'Aún no hay nada.',
  'Chart reading  ·  support, resistance, trend': 'Lectura del gráfico  ·  soporte, resistencia, tendencia',
  'Buy {c}  ·  choose the amount': 'Comprar {c}  ·  elegir el monto', 'Sell {c}  ·  amount or %': 'Vender {c}  ·  monto o %',
  'Trade {c} for another coin': 'Cambiar {c} por otra moneda', '★  In your watchlist  ·  remove': '★  En favoritos  ·  quitar',
  '☆  Add {c} to your watchlist': '☆  Añadir {c} a favoritos', 'Alert me below {p}': 'Avísame por debajo de {p}', 'Alert me above {p}': 'Avísame por encima de {p}',
  'TRADE {c} FOR': 'CAMBIAR {c} POR', '{a} → {b}  ·  how much': '{a} → {b}  ·  cuánto', 'All  ·  {x}': 'Todo  ·  {x}',
  'Getting a quote from OKX...': 'Pidiendo cotización a OKX...', "Can't trade\n{e}": 'No se pudo cambiar\n{e}',
  'BUY  {c}  ·  how much?': 'COMPRAR  {c}  ·  ¿cuánto?', 'SELL  {c}  ·  how much?': 'VENDER  {c}  ·  ¿cuánto?',
  '~{q} {c}   ·   you have {m}': '~{q} {c}   ·   tienes {m}', '~{q} {c}   ·   ~{m}   ·   of {h}': '~{q} {c}   ·   ~{m}   ·   de {h}',
  'scroll: change   ·   tap: continue   ·   or type on phone': 'desliza: cambia   ·   toque: sigue   ·   o escribe en el móvil',
  'No USDT to buy with': 'No hay USDT para comprar', '{m} ready to buy with': '{m} disponible para comprar', 'add USDT to your OKX account first': 'añade USDT a tu cuenta de OKX primero',
  'You hold {q} {c}  ·  {m}  ·  P&L {x}': 'Tienes {q} {c}  ·  {m}  ·  G/P {x}',
  '{c}  {t}  ·  chart reading': '{c}  {t}  ·  lectura del gráfico', '{c}  {t}  ·  chart reading  ·  not advice': '{c}  {t}  ·  lectura del gráfico  ·  no es un consejo',
  'Reading the chart...': 'Leyendo el gráfico...', 'Nothing clear on this chart.': 'Nada claro en este gráfico.', "Couldn't read this chart now.": 'No se pudo leer el gráfico ahora.',
  'Open a coin first': 'Abre una moneda primero', 'say: show bitcoin weekly': 'di: muestra bitcoin semanal', 'Which coin?': '¿Qué moneda?',
  'say: chart reading of bitcoin': 'di: análisis del gráfico de bitcoin',
  'BUY  {c}': 'COMPRAR  {c}', 'SELL  {c}': 'VENDER  {c}', 'AUTO-BUY  {c}': 'COMPRA AUTOMÁTICA  {c}', 'TRADE  {a}  →  {b}': 'CAMBIAR  {a}  →  {b}',
  '{a} at {p}\nFee ~{f}': '{a} a {p}\nComisión ~{f}',
  'when the price rises to {p}\nan OKX trigger order, it waits on OKX': 'cuando el precio suba a {p}\nuna orden de activación, espera en OKX',
  'when the price falls to {p}\nan OKX trigger order, it waits on OKX': 'cuando el precio baje a {p}\nuna orden de activación, espera en OKX',
  'for ~{q} {c}   (~{m})\nOKX Convert, price locked': 'por ~{q} {c}   (~{m})\nConvert de OKX, precio fijado',
  'for ~{q} {c}   (~{m})\ntwo orders through USDT': 'por ~{q} {c}   (~{m})\ndos órdenes vía USDT',
  'for ~{q} {c}   (~{m})\none market order': 'por ~{q} {c}   (~{m})\nuna orden a mercado',
  '~{m} · 1 {a} = {r} {b} · one market order': '~{m} · 1 {a} = {r} {b} · una orden a mercado',
  'tap to confirm      double tap to cancel': 'toque confirma      doble toque cancela',
  'Sending to OKX...': 'Enviando a OKX...', 'Bought {q} {c}\n{m} at {p}': 'Compró {q} {c}\n{m} a {p}', 'Sold {q} {c}\n{m} at {p}': 'Vendió {q} {c}\n{m} a {p}',
  'Order sent\nBuy {c}, waiting for the fill': 'Orden enviada\nCompra de {c}, esperando ejecución', 'Order sent\nSell {c}, waiting for the fill': 'Orden enviada\nVenta de {c}, esperando ejecución',
  'Not sent\n{e}': 'No enviada\n{e}', 'Cancelled. Nothing was sent.': 'Cancelado. No se envió nada.', 'Time is up. Nothing was sent.': 'Se acabó el tiempo. No se envió nada.',
  'Auto-buy set\n{m} of {c} at {p}': 'Compra automática creada\n{m} de {c} a {p}', 'see it in the Auto-buy tab': 'mírala en la pestaña de compras automáticas',
  'Traded {q} {a}\nfor {g} {b}': 'Cambió {q} {a}\npor {g} {b}',
  'shows here and on your phone': 'aparece aquí y en el móvil', "Can't do that\n{e}": 'No se pudo\n{e}', 'hold to answer': 'mantén para responder',
  'hold to try again': 'mantén para intentar de nuevo', 'Listening...': 'Escuchando...', 'release to send': 'suelta para enviar', 'Got it...': 'Entendiendo...',
  "Didn't hear anything": 'No escuché nada', 'hold, speak, then release': 'mantén, habla y suelta', "Couldn't understand\n{e}": 'No entendí\n{e}',
  "Can't reach the server": 'Sin conexión con el servidor', 'Check that the backend is running': 'Revisa que el backend esté funcionando',
  '● {c} rose above {p}\nnow {x}': '● {c} subió por encima de {p}\nahora {x}', '● {c} fell below {p}\nnow {x}': '● {c} bajó por debajo de {p}\nahora {x}',
  '● {c} {chg} in {n} min\nnow {x}': '● {c} {chg} en {n} min\nahora {x}', '● {c} {chg} in {n} h\nnow {x}': '● {c} {chg} en {n} h\nahora {x}',
  '● Auto-buy {c} done\nbought {m} at {p}': '● Compra automática de {c} hecha\ncompró {m} a {p}', '● Auto-buy {c} not done\n{e}': '● Compra automática de {c} no hecha\n{e}',
  'tap to open {c}': 'toca para abrir {c}',
  'Alert: {c} rises to {p}': 'Alerta: {c} sube a {p}', 'Alert: {c} falls to {p}': 'Alerta: {c} baja a {p}',
  'Alert: {c} rises {n}% in {w}': 'Alerta: {c} sube {n}% en {w}', 'Alert: {c} falls {n}% in {w}': 'Alerta: {c} baja {n}% en {w}', 'Alert: {c} moves {n}% in {w}': 'Alerta: {c} varía {n}% en {w}',
  'Deleted {n} alerts on {c}': '{n} alertas de {c} eliminadas', 'Deleted {n} alerts': '{n} alertas eliminadas', 'Deleted 1 alert on {c}': '1 alerta de {c} eliminada',
  'Deleted 1 alert': '1 alerta eliminada', 'No alerts to delete': 'No hay alertas para eliminar', '{c} alerts': 'Alertas de {c}',
  'You have no {c}': 'No tienes {c}', 'You have only {q} {c}': 'Solo tienes {q} {c}', 'Not enough USDT ({m})': 'USDT insuficiente ({m})',
  'Below the minimum ({q} {c})': 'Por debajo del mínimo ({q} {c})', 'Voice orders are capped at {m}': 'Las órdenes por voz tienen un límite de {m}',
  'Trades are capped at {m}': 'Los cambios tienen un límite de {m}', 'Auto-buys are capped at {m}': 'Las compras automáticas tienen un límite de {m}',
  '{c} is not traded against USDT on OKX': '{c} no se negocia contra USDT en OKX', '{c} is not tradable here': '{c} no se puede negociar aquí',
  'Pick two coins': 'Elige dos monedas', 'Pick two different coins': 'Elige dos monedas distintas', 'How much?': '¿Cuánto?',
  'Nothing to confirm': 'Nada que confirmar', 'Preview expired, say it again': 'La vista previa expiró, dilo de nuevo',
  'The price moved more than 1%. Nothing was traded, try again': 'El precio se movió más de 1%. No se cambió nada, inténtalo de nuevo',
  'Sold {q} {a} for {m}, but buying {b} failed: {e}. The {m2} is in USDT': 'Vendió {q} {a} por {m}, pero la compra de {b} falló: {e}. Los {m2} están en USDT',
  'No price yet, try again': 'Aún no hay precio, inténtalo de nuevo', 'Pick a coin': 'Elige una moneda',
  'Double top near {p}': 'Doble techo cerca de {p}', 'Double bottom near {p}': 'Doble suelo cerca de {p}', 'Range between {a} and {b}': 'Rango entre {a} y {b}',
  'Rising trend line since {d} · {n} touches': 'Línea alcista desde {d} · {n} toques', 'Falling trend line since {d} · {n} touches': 'Línea bajista desde {d} · {n} toques',
  'Higher highs and higher lows': 'Máximos y mínimos más altos', 'Lower highs and lower lows': 'Máximos y mínimos más bajos',
  'Price is inside a zone {a}-{b} · tested {n}×': 'Precio dentro de la zona {a}-{b} · probada {n}×',
  'Resistance {a}-{b} · tested {n}×': 'Resistencia {a}-{b} · probada {n}×', 'Support {a}-{b} · tested {n}×': 'Soporte {a}-{b} · probado {n}×',
};

const DICTS: Record<Exclude<Lang, 'en'>, Dict> = { pt, es };

let lang: Lang = 'en';
let exact = new Map<string, string>();
let templates: { re: RegExp; names: string[]; out: string }[] = [];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(d: Dict) {
  exact = new Map();
  const list: { re: RegExp; names: string[]; out: string; weight: number }[] = [];
  for (const [k, v] of Object.entries(d)) {
    if (!/\{\w+\}/.test(k)) { exact.set(k, v); continue; }
    const names: string[] = [];
    const re = new RegExp('^' + esc(k).replace(/\\\{(\w+)\\\}/g, (_, n) => { names.push(n); return '([\\s\\S]+?)'; }) + '$');
    list.push({ re, names, out: v, weight: k.replace(/\{\w+\}/g, '').length });
  }
  templates = list.sort((a, b) => b.weight - a.weight); // the most specific wins
}

export function getLang(): Lang { return lang; }

/** How numbers are written in the interface language: 1,970.04 (en) / 1.970,04 (pt, es). */
export const locale = () => (lang === 'pt' ? 'pt-BR' : lang === 'es' ? 'es-ES' : 'en-US');
/** The dollar sign: "$" in English; "US$ " in Portuguese and Spanish, where "$" alone reads as the local currency. */
export const usd = () => (lang === 'en' ? '$' : 'US$ ');
/** A number with fixed decimals, grouped the local way (always grouped, also 4-digit numbers in Spanish). */
export function fmt(n: number, min = 0, max = min): string {
  return n.toLocaleString(locale(), { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
}
/** A number with up to `sig` significant digits (coin amounts), the local way. */
export const fmtSig = (n: number, sig: number) => Number(n.toPrecision(sig)).toLocaleString(locale(), { maximumFractionDigits: 12, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);

/** "$62,000.0" written by the server inside a sentence -> the local way ("US$ 62.000,0"). */
function localMoney(v: string): string {
  const m = /^(~?)([−-]?)\$([\d,]+)(?:\.(\d+))?$/.exec(v);
  if (!m) return v;
  const n = Number(m[3].replace(/,/g, '') + (m[4] ? '.' + m[4] : ''));
  return m[1] + m[2] + usd() + fmt(n, m[4]?.length ?? 0);
}

/** English text -> the interface language (unchanged when there is no translation). */
export function tr(s: string, depth = 0): string {
  if (lang === 'en' || !s || !/[A-Za-z]/.test(s)) return s;
  const e = exact.get(s);
  if (e !== undefined) return e;
  const core = s.trim();
  if (core !== s) { const c = exact.get(core); if (c !== undefined) return s.replace(core, c); }
  for (const t of templates) {
    const m = t.re.exec(s);
    if (m) return t.out.replace(/\{(\w+)\}/g, (_, n) => { const v = m[1 + t.names.indexOf(n)] ?? ''; return localMoney(depth < 3 ? tr(v, depth + 1) : v); });
  }
  if (s.includes('\n')) return s.split('\n').map((l) => tr(l, depth + 1)).join('\n');
  return s;
}

// ---------- the phone page: every text node and label, now and as the app draws more

const original = new WeakMap<Node, string>();  // the English a node was drawn with
const shown = new WeakMap<Node, string>();     // what we put there (so our own change is not taken as new text)
const ATTRS = ['placeholder', 'aria-label', 'title'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT']);

function trText(n: Text, again = false) {
  const p = n.parentElement;
  if (!p || SKIP.has(p.tagName) || p.closest('[data-no-i18n]')) return;
  if (!again) {
    if (shown.get(n) === n.data) return; // our own change coming back
    original.set(n, n.data);             // the app drew new English
  } else if (!original.has(n)) original.set(n, n.data);
  const out = tr(original.get(n)!);
  shown.set(n, out);
  if (out !== n.data) n.data = out;
}

function trAttrs(el: Element, again = false) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v == null) continue;
    const key = `data-en-${a}`;
    let en = el.getAttribute(key);
    if (en == null || (!again && v !== tr(en))) { en = v; el.setAttribute(key, en); }
    const out = tr(en);
    if (out !== v) el.setAttribute(a, out);
  }
}

function walk(root: Node, again = false) {
  if (root.nodeType === Node.TEXT_NODE) { trText(root as Text, again); return; }
  if (!(root instanceof Element) || SKIP.has(root.tagName)) return;
  trAttrs(root, again);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = it.nextNode(); n; n = it.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) trText(n as Text, again); else trAttrs(n as Element, again);
  }
}

let observer: MutationObserver | null = null;

/** Starts translating the page (call once); the language can change any time after. */
export function watchPage(root: HTMLElement = document.body) {
  if (observer) return;
  walk(root);
  observer = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'characterData') trText(m.target as Text);
      else if (m.type === 'attributes') trAttrs(m.target as Element);
      else m.addedNodes.forEach((n) => walk(n));
    }
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export function setLang(l: Lang) {
  if (l === lang) return;
  lang = l;
  if (l !== 'en') compile(DICTS[l]);
  document.documentElement.lang = l;
  try { localStorage.setItem('okx-g2-lang', l); } catch { /* private mode: fine, the server sends it again */ }
  walk(document.body, true);
}

/** The last language used on this device, so the page doesn't flash English before the server answers. */
export function savedLang(): Lang {
  try { const l = localStorage.getItem('okx-g2-lang'); if (l === 'pt' || l === 'es' || l === 'en') return l; } catch { /* ignore */ }
  return 'en';
}
