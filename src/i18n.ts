// Interface language. The app is written in English; this translates what reaches the screen, at two choke points:
// the lens (Screens.show) and the phone page (every text node and label, watched with a MutationObserver). So messages
// from the server ("You have no XRP", "Alert: BTC rises to $70,000.00") are translated too, without touching where
// they are made. Keys are the English text; "{x}" marks a part that changes (it is translated again if it is text).
// The G2 font has Latin-1, so pt/es accents show on the lens.

import zh from './i18n/zh';
import fr from './i18n/fr';
import it from './i18n/it';
import de from './i18n/de';
import tr_ from './i18n/tr';
import ru from './i18n/ru';
import vi from './i18n/vi';
import id from './i18n/id';

export type Lang = 'en' | 'pt' | 'es' | 'zh' | 'fr' | 'it' | 'de' | 'tr' | 'ru' | 'vi' | 'id';
/** Each language in its own words (the Settings list). */
export const LANG_NAMES: Record<Lang, string> = {
  en: 'English', pt: 'Português', es: 'Español', zh: '中文', fr: 'Français', it: 'Italiano', de: 'Deutsch',
  tr: 'Türkçe', ru: 'Русский', vi: 'Tiếng Việt', id: 'Bahasa Indonesia',
};
export const LANGS = Object.keys(LANG_NAMES) as Lang[];
/**
 * The G2 lens font has Latin-1 only. These draw as they are; tr and vi lose the letters it lacks (ğ ş ı, ư ơ ạ...)
 * and are written without them; zh and ru can't be drawn at all, so the lens stays in English for them.
 */
const LENS_AS_IS = new Set<Lang>(['en', 'pt', 'es', 'fr', 'it', 'de', 'id']);
const LENS_FOLDED = new Set<Lang>(['tr', 'vi']);
type Dict = Record<string, string>;

const pt: Dict = {
  // ---- frozen demo prices
  "No answer from the server. If it was an order, check Activity before trying again": "O servidor não respondeu. Se era uma ordem, veja a Atividade antes de tentar de novo",
  "frozen": "congelado",
  "No trades on OKX demo in 24 h: price frozen": "Sem negócios no demo da OKX em 24 h: preço congelado",
  "No trades on the OKX demo market in the last 24 h: this price is frozen and can be far from the real market. Orders still fill at the demo price.": "Sem negócios no mercado demo da OKX nas últimas 24 h: este preço está congelado e pode estar longe do mercado real. Ordens continuam saindo pelo preço do demo.",
  "No trades on the OKX demo market in 24 h: this price is frozen": "Sem negócios no mercado demo da OKX em 24 h: este preço está congelado",
  // ---- bar, headers, settings
  Portfolio: 'Carteira', Chart: 'Gráfico', Trade: 'Trocar', Markets: 'Mercados', Alerts: 'Alertas', Settings: 'Configurações',
  'Auto-buy': 'Compra automática', Glasses: 'Óculos', 'App language': 'Idioma do app',
  'Language you speak to the glasses': 'Idioma em que você fala com o óculos', 'Same as the app': 'Igual ao app',
  'Commands in the other two languages are understood too; this one is heard best.': 'Comandos nos outros dois idiomas também são entendidos; este é o que ele ouve melhor.',
  'Demo trading only.': 'Só conta demo.', 'Nothing here is advice.': 'Nada aqui é recomendação.',
  // ---- password (src/auth.ts, server/auth.mjs)
  'Create your password\non the phone': 'Crie sua senha\nno celular', 'Enter your password\non the phone': 'Digite sua senha\nno celular',
  'Create a password': 'Crie uma senha', 'Welcome back': 'Bem-vindo de volta', 'It keeps this app locked to you. At least 8 characters.': 'Ela deixa o app só com você. Pelo menos 8 caracteres.',
  'Type your password to open the app.': 'Digite sua senha para abrir o app.', Password: 'Senha', 'Repeat the password': 'Repita a senha',
  Show: 'Mostrar', Hide: 'Ocultar', 'Create password': 'Criar senha', 'Sign in': 'Entrar', 'Sign out': 'Sair', Account: 'Conta',
  'Too many tries. Wait {n} s': 'Muitas tentativas. Aguarde {n} s', 'At least 8 characters': 'Pelo menos 8 caracteres',
  "The two passwords don't match": 'As duas senhas não são iguais', 'Wrong password. {n} tries left': 'Senha errada. Restam {n} tentativas',
  'Wrong password': 'Senha errada', 'Too many tries': 'Muitas tentativas', 'Something went wrong': 'Algo deu errado',
  "Try the demo, no sign-up": "Testar a demo, sem cadastro", "The demo account can't be changed": "A conta demo não pode ser alterada", "The demo is not available right now": "A demo não está disponível agora",
  // ---- accounts (src/auth.ts, server/auth.mjs, server/server.mjs)
  'OKX news on your coins, with OKX sentiment': 'Notícias da OKX das suas moedas, com o sentimento da OKX',
  'Link copied. Open it in your browser': 'Link copiado. Abra no seu navegador', 'Source · {x}': 'Fonte · {x}',
  News: 'Notícias', 'OKX announcements': 'Anúncios da OKX', 'My coins': 'Minhas moedas', Important: 'Importante', Source: 'Fonte',
  'Loading news...': 'Carregando notícias...', "Couldn't load the news: {x}": 'Não deu para carregar as notícias: {x}',
  'No recent news on your coins. See All.': 'Sem notícias recentes das suas moedas. Veja Todas.', 'No news right now.': 'Sem notícias agora.',
  'News, coin tags and sentiment come from OKX as they are. Nothing here is advice.': 'Notícias, moedas marcadas e sentimento vêm da OKX como estão. Nada aqui é recomendação.',
  '{n} min ago': 'há {n} min', '{n} h ago': 'há {n} h', '{n} days ago': 'há {n} dias',
  'Your best coins, last {n} days': 'Suas melhores moedas, últimos {n} dias', 'Your worst coins, last {n} days': 'Suas piores moedas, últimos {n} dias',
  'Your coins, last {n} days': 'Suas moedas, últimos {n} dias', 'Your portfolio, last {n} days': 'Sua carteira, últimos {n} dias',
  'Now {m}': 'Agora {m}', '{n} days ago {m}': 'Há {n} dias {m}', 'Change {x} ({y})': 'Variação {x} ({y})', 'With what you hold today': 'Com o que você tem hoje',
  'Biggest gainers, 24h': 'Maiores altas, 24h', 'Biggest losers, 24h': 'Maiores quedas, 24h', 'Biggest moves, 24h': 'Maiores variações, 24h',
  'News on {c}': 'Notícias de {c}', 'News on your coins': 'Notícias das suas moedas', 'No recent news on {c}': 'Sem notícias recentes de {c}',
  'No recent news on your coins': 'Sem notícias recentes das suas moedas', 'OKX sentiment on {c}': 'Sentimento da OKX sobre {c}',
  'Mostly bullish': 'Maioria de alta', 'Mostly bearish': 'Maioria de baixa', 'Mostly neutral': 'Maioria neutra',
  '{n}% bullish, {m}% bearish': '{n}% de alta, {m}% de baixa', '{n} mentions': '{n} menções',
  'Connect your OKX account to see OKX sentiment': 'Conecte sua conta OKX para ver o sentimento da OKX', 'OKX has no sentiment on {c} now': 'A OKX não tem sentimento sobre {c} agora',
  'You hold no coins yet': 'Você ainda não tem moedas', 'No price history for your coins now': 'Sem histórico de preço das suas moedas agora', 'Your portfolio is empty': 'Sua carteira está vazia',
  Questions: 'Perguntas', 'Ask how your coins did, what moved the most, news and OKX sentiment': 'Pergunte como suas moedas foram, o que mais se mexeu, notícias e o sentimento da OKX',
  'Alerts on Telegram': 'Alertas no Telegram', 'Not set up on this server yet.': 'Ainda não configurado neste servidor.',
  'Your alerts and auto-buys also arrive as Telegram messages, so the glasses show them even with this app closed (turn on Telegram in the Even app notifications).': 'Seus alertas e compras automáticas também chegam como mensagens no Telegram, e o óculos mostra mesmo com este app fechado (ligue o Telegram nas notificações do app da Even).',
  'Disconnect Telegram': 'Desconectar Telegram', 'Alerts also go to Telegram': 'Os alertas também vão para o Telegram', 'Connect Telegram': 'Conectar Telegram',
  'In Telegram, tap Start. Link: ': 'No Telegram, toque em Iniciar. Link: ', 'Telegram alerts are not set up on this server': 'Os alertas no Telegram não estão configurados neste servidor',
  'This is a sample portfolio': 'Esta é uma carteira de exemplo',
  'Connect your OKX demo account to see your own and to buy, sell and trade. Until then you can look at prices, charts and alerts.': 'Conecte sua conta demo da OKX para ver a sua e para comprar, vender e trocar. Até lá, dá para ver preços, gráficos e alertas.',
  'Sample portfolio\nConnect your OKX account on the phone to trade': 'Carteira de exemplo\nConecte sua conta OKX no celular para operar',
  'Connect your OKX account to trade. What you see is a sample (Settings > Account)': 'Conecte sua conta OKX para operar. O que você vê é um exemplo (Configurações > Conta)',
  'Sign in on the phone': 'Entre pelo celular', 'Your Blick account.': 'Sua conta do Blick.', Email: 'E-mail',
  'Create an account': 'Criar conta', 'Wrong email or password. {n} tries left': 'E-mail ou senha errados. Restam {n} tentativas',
  'Wrong email or password': 'E-mail ou senha errados', 'Create your account': 'Crie sua conta',
  'Your email signs you in and gets a code if you forget the password.': 'Seu e-mail serve para entrar e para receber um código se você esquecer a senha.',
  'At least 8 characters.': 'Pelo menos 8 caracteres.', 'Create account': 'Criar conta', 'I already have an account': 'Já tenho conta',
  'We will email you a 6-digit code to set a new password.': 'Vamos mandar um código de 6 dígitos para você criar uma senha nova.',
  'The code is on its way to your email. It works for 15 minutes.': 'O código está a caminho do seu e-mail. Ele vale por 15 minutos.',
  'There is no account with this email. Create one': 'Não existe conta com este e-mail. Crie uma',
  'Type the code from the email and choose a new password.': 'Digite o código do e-mail e escolha uma senha nova.',
  'Signed in as {e}': 'Conectado como {e}', 'OKX demo account connected': 'Conta demo da OKX conectada',
  // ---- labels read aloud, top buttons, market sections
  'Amount to buy, USD': 'Valor da compra, em US$',
  'Trigger price, USD': 'Preço de disparo, em US$',
  'Alert price, USD': 'Preço do alerta, em US$',
  'Move, percent': 'Variação, em %',
  'Light mode': 'Modo claro',
  'Dark mode': 'Modo escuro',
  'Language: {x}': 'Idioma: {x}',
  'Picture': 'Imagem',
  'Gaming': 'Games',
  'Privacy': 'Privacidade',
  'Exchange tokens': 'Tokens de corretoras',
  'AI': 'IA',
  // ---- setup guide (src/setup.ts) and the lens without a key (main.ts setupLens)
  'Point at the QR code on the computer': 'Aponte para o QR code no computador', 'This QR code is not an OKX API key': 'Este QR code não é de uma chave de API da OKX',
  'Tap to enlarge': 'Toque para ampliar',
  'The pictures show okx.com in English (switch with the globe icon, top right).': 'As imagens mostram a okx.com em inglês. Para ver os mesmos nomes, troque o idioma no ícone do globo, no canto de cima à direita.',
  'On a computer, open okx.com and sign in (no account yet? Sign up there, it is free). In the top menu, open Trade.': 'No computador, abra okx.com e entre na sua conta (ainda não tem? Crie lá, é grátis). No menu de cima, abra Trade.',
  'Switch to Demo trading': 'Mude para o Demo trading',
  'In the Trade menu, click Demo trading. A Demo trading tag shows next to the OKX logo: you are in the practice account, with test money.': 'No menu Trade, clique em Demo trading. Aparece uma etiqueta Demo trading ao lado do logo da OKX: você está na conta de treino, com dinheiro de teste.',
  'Open Demo Trading API': 'Abra a Demo Trading API',
  'Click the profile icon (top right) and choose Demo Trading API.': 'Clique no ícone de perfil (no canto de cima, à direita) e escolha Demo Trading API.',
  'Create the key': 'Crie a chave',
  'Click Create V5 API key for demo trading.': 'Clique em Create V5 API key for demo trading.',
  'API key name: anything, for example G2.': 'API key name: qualquer nome, por exemplo G2.',
  'Used for: API trading.': 'Used for: API trading.',
  'Permissions: tick Trade (Read is always on). Never tick Withdraw: the app refuses keys that can withdraw.': 'Permissions: marque Trade (Read já vem ligado). Nunca marque Withdraw: o app recusa chaves que podem sacar.',
  'Markets: tick Spot. Crypto: leave All.': 'Markets: marque Spot. Crypto: deixe All.',
  'Trusted IP addresses: leave it off. Demo trading keys never expire.': 'Trusted IP addresses: deixe desligado. Chaves do Demo trading nunca expiram.',
  'Passphrase: 8 to 32 characters, with an uppercase letter, a lowercase letter, a number and a symbol. Write it down: OKX cannot show it again.': 'Passphrase: de 8 a 32 caracteres, com letra maiúscula, letra minúscula, número e símbolo. Anote: a OKX não consegue mostrar de novo.',
  'Submit': 'Envie',
  'Click Submit all. OKX may ask for your verification code.': 'Clique em Submit all. A OKX pode pedir seu código de verificação.',
  'Your key is ready': 'Sua chave está pronta',
  'OKX shows the API key, the Secret key and a QR code with both. Keep this window open on the computer.': 'A OKX mostra a API key, a Secret key e um QR code com as duas. Deixe essa janela aberta no computador.',
  'Scan it here': 'Escaneie aqui',
  'First make the QR code big on the computer (Ctrl and +). Tap Scan the QR code and point the phone at the QR code on the computer: the API key and the Secret key fill in. Type your passphrase and tap Connect OKX. The app checks the key with OKX before saving it.': 'Primeiro aumente o QR code no computador (Ctrl e +). Toque em Escanear o QR code e aponte o celular para o QR code no computador: a API key e a Secret key são preenchidas. Digite sua frase secreta e toque em Conectar OKX. O app confere a chave com a OKX antes de salvar.',
  'Or open {x} on the computer, sign in with the same email, click Copy credentials on OKX and paste into API key: both fields fill in.': 'Ou abra {x} no computador, entre com o mesmo e-mail, clique em Copy credentials na OKX e cole em API key: os dois campos são preenchidos.',
  'Scan the QR code': 'Escanear o QR code',
  'Use a screenshot': 'Usar uma captura de tela',
  'The picture is read on this phone and never sent anywhere.': 'A imagem é lida neste celular e não é enviada para lugar nenhum.',
  'Reading the QR code...': 'Lendo o QR code...',
  'No QR code found in this picture. Make the QR code bigger on the computer (Ctrl and +), keep it sharp in the middle of the photo and try again. Or open this app on the computer, sign in and paste the key there.': 'Nenhum QR code nesta imagem. Aumente o QR code no computador (Ctrl e +), deixe ele nítido no meio da foto e tente de novo. Ou abra este app no computador, entre na conta e cole a chave lá.',
  'This QR code is not an OKX API key. Scan the one OKX shows next to your new key.': 'Este QR code não é de uma chave de API da OKX. Escaneie o que a OKX mostra ao lado da sua chave nova.',
  'API key and Secret key filled in from the QR code. Now type your passphrase.': 'API key e Secret key preenchidas pelo QR code. Agora digite sua frase secreta.',
  'API key and Secret key pasted. Now type your passphrase.': 'API key e Secret key coladas. Agora digite sua frase secreta.',
  'On okx.com: Trade > Demo trading, then your profile > Demo Trading API > Create V5 API key for demo trading. Tick Trade and Spot, never Withdraw.': 'Na okx.com: Trade > Demo trading, depois seu perfil > Demo Trading API > Create V5 API key for demo trading. Marque Trade e Spot, nunca Withdraw.',
  'Connect your OKX account\nOpen this app on your phone\nand follow the steps': 'Conecte sua conta OKX\nAbra este app no celular\ne siga os passos',
  'Connect your OKX account to start': 'Conecte sua conta OKX para começar',
  'One time, about 5 minutes. The app trades on OKX Demo Trading: practice money, nothing real.': 'Só uma vez, uns 5 minutos. O app opera no Trading demo da OKX: dinheiro de treino, nada real.',
  'Your key can read and trade. It can never withdraw.': 'Sua chave pode ler e negociar. Nunca pode sacar.',
  'It is stored encrypted and used only to talk to OKX.': 'Ela fica guardada criptografada e só é usada para falar com a OKX.',
  'You can disconnect it any time in Settings.': 'Você pode desconectar quando quiser em Configurações.',
  'Sign in to OKX': 'Entre na OKX', 'Open okx.com': 'Abrir okx.com',
  'Fill in the form': 'Preencha o formulário', 'Set it up like this:': 'Configure assim:',
  'Something went wrong?': 'Deu algo errado?',
  '"This is a live-trading key": it was made outside Demo Trading. Switch to Demo Trading (step 2) and make a new one there.': '"Esta chave é da conta real": ela foi criada fora do Trading demo. Mude para o Trading demo (passo 2) e crie uma nova lá.',
  '"This key can withdraw money": make a new key with Read and Trade only.': '"Esta chave pode sacar dinheiro": crie uma chave nova só com Ler e Negociar.',
  '"This key can only read": edit the key on OKX and turn on Trade.': '"Esta chave só lê": edite a chave na OKX e ligue Negociar.',
  '"OKX refused this key": one of the three values is wrong. Copy them again, with no spaces.': '"A OKX recusou esta chave": um dos três valores está errado. Copie de novo, sem espaços.',
  'OKX accounts made on app.okx.com (US, Australia) or my.okx.com (Europe) are not supported yet.': 'Contas da OKX criadas em app.okx.com (EUA, Austrália) ou my.okx.com (Europa) ainda não funcionam.',
  'OKX account not connected yet': 'Conta OKX ainda não conectada', 'Disconnect OKX': 'Desconectar OKX',
  'Disconnect your OKX demo key? The app goes back to the setup guide.': 'Desconectar sua chave demo da OKX? O app volta para o guia de conexão.',
  'API key': 'API key', 'Secret key': 'Secret key', Passphrase: 'Frase secreta', 'Connect OKX': 'Conectar OKX',
  'Checking the key with OKX...': 'Conferindo a chave com a OKX...', 'New email': 'Novo e-mail',
  'There is already an account with this email. Sign in instead': 'Já existe uma conta com este e-mail. Entre nela',
  'There is already an account with this email': 'Já existe uma conta com este e-mail', 'Too many new accounts right now. Try again later': 'Muitas contas novas agora. Tente mais tarde',
  "Couldn't reach OKX. Try again": 'Sem resposta da OKX. Tente de novo',
  'This is a live-trading key. Create a demo trading key on OKX (Demo trading > profile > Demo Trading API)': 'Esta chave é da conta real. Crie uma chave de trading demo na OKX (Trading demo > perfil > API de trading demo)',
  'OKX refused this key. Check the API key, the secret key and the passphrase': 'A OKX recusou esta chave. Confira a API key, a secret key e a frase secreta',
  'This key can withdraw money. Create one with Read and Trade only': 'Esta chave pode sacar dinheiro. Crie uma só com Ler e Negociar',
  'This key can only read. Turn on Trade so the app can place orders': 'Esta chave só lê. Ligue Negociar para o app poder mandar ordens',
  'Paste the {x}': 'Cole a {x}', 'secret key': 'secret key', passphrase: 'frase secreta',
  'Email to recover the password': 'E-mail para recuperar a senha', 'Only used to send a code if you forget the password.': 'Só serve para mandar um código se você esquecer a senha.',
  'Type a valid email': 'Digite um e-mail válido', 'Forgot password?': 'Esqueci a senha', 'Forgot password': 'Esqueci a senha',
  'This account has no recovery email. Ask whoever runs this server to reset it.': 'Esta conta não tem e-mail de recuperação. Peça a quem cuida do servidor para zerar a senha.',
  'We will email a 6-digit code to {e}.': 'Vamos mandar um código de 6 dígitos para {e}.', 'Send code': 'Enviar código', 'Back to sign in': 'Voltar para entrar',
  'I already have a code': 'Já tenho um código', 'Wait {n} s to ask for another code': 'Aguarde {n} s para pedir outro código', 'New password': 'Senha nova',
  'Type the code we sent to {e} and choose a new password.': 'Digite o código que mandamos para {e} e escolha uma senha nova.',
  'Code from the email': 'Código do e-mail', 'Save new password': 'Salvar senha nova', 'Send a new code': 'Enviar outro código',
  'New code sent. The old one no longer works': 'Código novo enviado. O anterior não vale mais', 'The code has 6 digits': 'O código tem 6 dígitos',
  'Wrong code. {n} tries left': 'Código errado. Restam {n} tentativas', 'Wrong code': 'Código errado',
  'Recovery email: {e}': 'E-mail de recuperação: {e}', 'No recovery email yet: add one so you can reset a forgotten password.': 'Sem e-mail de recuperação: cadastre um para poder trocar a senha se esquecer.',
  'Change email': 'Trocar e-mail', 'Save email': 'Salvar e-mail', 'New recovery email': 'Novo e-mail de recuperação', 'Your password': 'Sua senha',
  'No recovery email on this account': 'Esta conta não tem e-mail de recuperação', 'Wait a minute before asking for another code': 'Aguarde um minuto para pedir outro código',
  'Too many codes. Try again later': 'Muitos códigos. Tente mais tarde', 'This code expired. Ask for a new one': 'Este código expirou. Peça outro',
  'Too many wrong codes. Ask for a new one': 'Muitos códigos errados. Peça outro', "Couldn't send the email. Try again in a minute": 'Não deu para enviar o e-mail. Tente de novo em um minuto',
  // ---- portfolio
  'Total balance (USD)': 'Saldo total (USD)', 'Total balance ({c})': 'Saldo total ({c})', 'Unrealized P&L': 'L/P não realizado', 'P&L': 'L/P', Asset: 'Ativo', Value: 'Valor',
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
  'Type a price': 'Digite um preço', 'Type how many dollars to buy': 'Digite quantos dólares comprar',
  'A trigger order on your OKX demo account: when the price reaches your level, OKX buys at market, once. It waits on OKX, so it works with this app and the glasses off, and you see it in the OKX app too. Trigger orders you make in the OKX app show up here.':
    'Uma ordem de gatilho na sua conta demo da OKX: quando o preço chega no seu nível, a OKX compra a mercado, uma vez. Ela fica na OKX, então funciona com este app e o óculos desligados, e aparece também no app da OKX. Ordens de gatilho feitas no app da OKX aparecem aqui.',
  'Rehearsal mode (no OKX key): auto-buys are simulated by this app and need it running. With a demo key in .env they become trigger orders on OKX, which run with the app and the glasses off.':
    'Modo ensaio (sem chave da OKX): as compras automáticas são simuladas por este app e precisam dele rodando. Com uma chave demo no .env elas viram ordens de gatilho na OKX, que funcionam com o app e o óculos desligados.',
  // ---- confirm sheet, keypad, glasses section
  'Confirm on glasses or here': 'Confirme no óculos ou aqui', Confirm: 'Confirmar', Cancel: 'Cancelar', Continue: 'Continuar', Review: 'Revisar',
  Close: 'Fechar', Back: 'Voltar', Send: 'Enviar', 'Hold to talk': 'Segure para falar', 'Listening... release to send': 'Ouvindo... solte para enviar',
  'Say it · hold to talk, or type': 'Fale · segure para falar, ou digite', 'buy 50 dollars of bitcoin': 'compra 50 dólares de bitcoin',
  Ring: 'Anel', Tap: 'Toque', 'Double tap': 'Toque duplo', 'Scroll up': 'Rolar para cima', 'Scroll down': 'Rolar para baixo',
  'Menu · tap, then hold': 'Menu · toque e segure', Activity: 'Atividade',
  'Buy {m} of {c}': 'Comprar {m} de {c}', 'Sell {m} of {c}': 'Vender {m} de {c}', 'Buy {q} {c}': 'Comprar {q} {c}', 'Sell {q} {c}': 'Vender {q} {c}',
  '~{q} {c} · you have {m}': '~{q} {c} · você tem {m}', '~{q} {c} · ~{m} · you hold {h}': '~{q} {c} · ~{m} · você tem {h}',
  // ---- lens
  'Blick\nConnecting to OKX...': 'Blick\nConectando à OKX...',
  'PORTFOLIO  /  WATCHLIST': 'CARTEIRA  /  FAVORITOS', 'PORTFOLIO  ·  {v}': 'CARTEIRA  ·  {v}', 'ALL COINS  ·  by market cap': 'TODAS AS MOEDAS  ·  por valor de mercado',
  '{c}  ·  page {p} of {n}  ·  ★ = watchlist': '{c}  ·  página {p} de {n}  ·  ★ = favorito',
  'Top 100': 'Top 100', 'Every coin on OKX': 'Todas as moedas da OKX', 'Empty  ·  add coins from All coins': 'Vazio  ·  adicione em Todas as moedas',
  '+  All coins on OKX': '+  Todas as moedas da OKX', '★  Watchlist  ·  {n} coins you follow': '★  Favoritos  ·  {n} moedas que você segue',
  '★  Watchlist  ·  1 coin you follow': '★  Favoritos  ·  1 moeda que você segue', '▶  Next page': '▶  Próxima página', '◀  First page': '◀  Primeira página',
  'Portfolio  ·  demo': 'Carteira  ·  demo', 'Alerts and auto-buys': 'Alertas e compras automáticas', 'My alerts': 'Meus alertas',
  'No news on your coins right now.': 'Nenhuma notícia das suas moedas agora.', 'Ring: next page  ·  Double tap: back': 'Anel: próxima página  ·  Toque duplo: voltar', 'Double tap: back': 'Toque duplo: voltar',
  'OKX has no summary for this one. The source link is in News on the phone.': 'A OKX não tem resumo desta. O link da fonte está em Notícias no celular.',
  'On your G2 glasses': 'No seu óculos G2', 'In the Even app, turn on developer mode and scan this code. Then sign in there with the same account.': 'No app da Even, ative o modo desenvolvedor e escaneie este código. Depois entre lá com a mesma conta.',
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
  'Below the minimum ({q} {c})': 'Abaixo do mínimo ({q} {c})',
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
  ' · made in the OKX app': ' · criada no app da OKX', ' · last {w}': ' · última {w}',
  'Buy or sell? Say it again in one go': 'Comprar ou vender? Fale de novo, de uma vez',
  'Limit per trade (US$)': 'Limite por operação (US$)', 'No limit': 'Sem limite',
  'Buys, sells, swaps and auto-buys above this are refused. Empty: no limit.': 'Compras, vendas, trocas e compras automáticas acima disso são recusadas. Vazio: sem limite.',
  'Above your limit of {m} per trade. Change it in Settings': 'Acima do seu limite de {m} por operação. Mude em Ajustes',
  'Limit per trade: {m}': 'Limite por operação: {m}', 'No limit per trade': 'Sem limite por operação',
  'Type a limit in dollars, or leave it empty': 'Digite um limite em dólares, ou deixe vazio', 'The limit is at least $1': 'O limite mínimo é US$ 1',
  'Show values in': 'Mostrar valores em', 'Prices and balances. What you type and confirm stays in US dollars (OKX trades in USDT).': 'Preços e saldos. O que você digita e confirma continua em dólar (a OKX negocia em USDT).',
  'Commands in English, Portuguese and Spanish are understood too; this one is heard best.': 'Comandos em inglês, português e espanhol também são entendidos; este é o que ele ouve melhor.',
  'Speech is translated to English first, then read: say it simply ("buy 50 dollars of bitcoin").': 'A fala é traduzida para o inglês e depois lida: fale de forma simples ("compra 50 dólares de bitcoin").',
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
  // lens menu (19/11)
  "MENU": "MENU",
  "{n} coins": "{n} moedas",
  "↔  Trade one coin for another": "↔  Trocar uma moeda por outra",
  "{n} on": "{n} ligados",
  "{n} waiting": "{n} aguardando",
  "What can I say?": "O que posso falar?",
  "TRADE": "TROCAR",
  "which coin you give": "qual moeda você dá",
  "which coin": "qual moeda",
  "NEW ALERT": "NOVO ALERTA",
  "ALERTS": "ALERTAS",
  "Alert once, then turn off": "Avisar uma vez e desligar",
  "Alert every time it crosses": "Avisar toda vez que cruzar",
  "Alert off": "Alerta desligado",
  "Alert on": "Alerta ligado",
  "Alert deleted": "Alerta apagado",
  "Price crosses a level": "Preço cruza um nível",
  "up, down or either way": "sobe, cai ou os dois",
  "now {p}": "agora {p}",
  "alert at": "avisar em",
  "when it": "quando",
  "by": "quanto",
  "within": "em até",
  "AUTO-BUY": "COMPRA AUTOMÁTICA",
  "AUTO-BUY {c}": "COMPRA AUTOMÁTICA {c}",
  "how much": "quanto",
  "buy at": "comprar em",
  "Cancel this auto-buy": "Cancelar esta compra automática",
  "Checking...": "Conferindo...",
  "SETTINGS": "CONFIGURAÇÕES",
  "Language": "Idioma",
  "Voice": "Voz",
  "LANGUAGE": "IDIOMA",
  "SHOW VALUES IN": "MOSTRAR VALORES EM",
  "VOICE": "VOZ",
  "Saved": "Salvo",
  "Hold to talk, then say:": "Segure para falar e diga:",
  "No price for {c} now": "Sem preço para {c} agora",
  "P&L {x}": "L/P {x}",
  "PORTFOLIO": "CARTEIRA",
  "Chinese": "Chinês",
  "Russian": "Russo",
  // lens tiles (19/11)
  "Swap": "Trocar",
  "Coins": "Ativos",
  "Charts": "Gráficos",
  "Buy and sell": "Comprar e vender",
  "Trade one coin for another": "Trocar uma moeda por outra",
  "Every coin on OKX, by section": "Todas as moedas da OKX, por seção",
  "{n} coins you follow": "{n} moedas que você acompanha",
  "a buy that waits for a price, on OKX": "uma compra que espera um preço, na OKX",
  "when a coin crosses a price or moves fast": "quando uma moeda cruza um preço ou mexe rápido",
  "The latest OKX announcements": "Os últimos anúncios da OKX",
  "Language, currency and voice": "Idioma, moeda e voz",
  "What you can ask by voice": "O que você pode pedir por voz",
  "{x} today": "{x} hoje",
  "tap opens": "toque abre",
  "double tap goes back": "dois toques voltam",
  "WHAT CAN I SAY": "O QUE POSSO FALAR",
  "Ask to buy or sell any coin, by amount or by part of what you hold": "Peça para comprar ou vender qualquer moeda, por valor ou por parte do que você tem",
  "Ask to trade one coin for another, in one step": "Peça para trocar uma moeda por outra, de uma vez",
  "Ask to be warned when a coin crosses a price or moves fast": "Peça um aviso quando uma moeda cruzar um preço ou mexer rápido",
  "Ask to buy when a coin reaches a price; it waits on OKX": "Peça para comprar quando a moeda chegar a um preço; a ordem espera na OKX",
  "Ask to open a coin, change the timeframe or read the chart": "Peça para abrir uma moeda, mudar o tempo gráfico ou ler o gráfico",
  "Ask what you hold or what a coin is worth": "Pergunte o que você tem ou quanto vale uma moeda",
  "Ask to add or remove coins you follow": "Peça para adicionar ou tirar moedas dos favoritos",
  "cash": "saldo", "No coins yet": "Nenhuma moeda ainda", "buy one by voice or from Coins": "compre por voz ou em Ativos",
  "{n} of the portfolio": "{n} da carteira",
  "{n} more coins": "mais {n} moedas",
  // ---- history (Trade tab, lens menu)
  "History": "Histórico",
  "Show older": "Ver mais antigas",
  "Loading your trades...": "Carregando suas operações...",
  "Could not read your trades: {e}": "Não deu para ler suas operações: {e}",
  "No trades yet. What you buy, sell or trade shows here.": "Nenhuma operação ainda. O que você comprar, vender ou trocar aparece aqui.",
  "Bought": "Comprou",
  "Sold": "Vendeu",
  "OKX trigger order": "Ordem gatilho da OKX",
  "OKX app": "App da OKX",
  "You gave": "Você deu",
  "You got": "Você recebeu",
  "Rate": "Cotação",
  "Worth": "Valor",
  "Fees": "Taxas",
  "Route": "Caminho",
  "Two orders through USDT": "Duas ordens via USDT",
  "One order": "Uma ordem",
  "Amount": "Quantidade",
  "Total": "Total",
  "Fee": "Taxa",
  "Date": "Data",
  "OKX order": "Ordem na OKX",
  "What you bought, sold and traded": "O que você comprou, vendeu e trocou",
  "HISTORY": "HISTÓRICO",
  "Can't read your trades\n{e}": "Não deu para ler suas operações\n{e}",
  "No trades yet\nwhat you buy, sell or trade shows here": "Nenhuma operação ainda\no que você comprar, vender ou trocar aparece aqui",
  "▶  Older": "▶  Mais antigas",
  "Gave: {x}": "Deu: {x}",
  "Got: {x}": "Recebeu: {x}",
  "Rate: {x}": "Cotação: {x}",
  "Worth: {x}": "Valor: {x}",
  "Fees: {x}": "Taxas: {x}",
  "Amount: {x}": "Quantidade: {x}",
  "Price: {x}": "Preço: {x}",
  "Total: {x}": "Total: {x}",
  "Fee: {x}": "Taxa: {x}",
  "TRADED {a} → {b}": "TROCOU {a} → {b}",
  "BOUGHT {c}": "COMPROU {c}",
  "SOLD {c}": "VENDEU {c}",
  "{n} more": "mais {n}",
};

const es: Dict = {
  // ---- frozen demo prices
  "No answer from the server. If it was an order, check Activity before trying again": "El servidor no respondió. Si era una orden, revisa la Actividad antes de volver a intentarlo",
  "frozen": "congelado",
  "No trades on OKX demo in 24 h: price frozen": "Sin operaciones en el demo de OKX en 24 h: precio congelado",
  "No trades on the OKX demo market in the last 24 h: this price is frozen and can be far from the real market. Orders still fill at the demo price.": "Sin operaciones en el mercado demo de OKX en las últimas 24 h: este precio está congelado y puede estar lejos del mercado real. Las órdenes se ejecutan igual al precio del demo.",
  "No trades on the OKX demo market in 24 h: this price is frozen": "Sin operaciones en el mercado demo de OKX en 24 h: este precio está congelado",
  '{a} at {p} · fee ~{f}': '{a} a {p} · comisión ~{f}', 'Auto-buy: bought {m} of {c} at {p}': 'Compra automática: compró {m} de {c} a {p}',
  ' · made in the OKX app': ' · creada en la app de OKX', ' · last {w}': ' · última {w}',
  'Limit per trade (US$)': 'Límite por operación (US$)', 'No limit': 'Sin límite',
  'Buys, sells, swaps and auto-buys above this are refused. Empty: no limit.': 'Las compras, ventas, cambios y compras automáticas por encima de esto se rechazan. Vacío: sin límite.',
  'Above your limit of {m} per trade. Change it in Settings': 'Por encima de tu límite de {m} por operación. Cámbialo en Ajustes',
  'Limit per trade: {m}': 'Límite por operación: {m}', 'No limit per trade': 'Sin límite por operación',
  'Type a limit in dollars, or leave it empty': 'Escribe un límite en dólares, o déjalo vacío', 'The limit is at least $1': 'El límite mínimo es US$ 1',
  'Show values in': 'Mostrar valores en', 'Prices and balances. What you type and confirm stays in US dollars (OKX trades in USDT).': 'Precios y saldos. Lo que escribes y confirmas sigue en dólares (OKX opera en USDT).',
  'Commands in English, Portuguese and Spanish are understood too; this one is heard best.': 'También entiende comandos en inglés, portugués y español; este es el que mejor oye.',
  'Speech is translated to English first, then read: say it simply ("buy 50 dollars of bitcoin").': 'La voz se traduce primero al inglés y luego se lee: dilo simple ("compra 50 dólares de bitcoin").',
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
  // ---- password (src/auth.ts, server/auth.mjs)
  'Create your password\non the phone': 'Crea tu contraseña\nen el teléfono', 'Enter your password\non the phone': 'Escribe tu contraseña\nen el teléfono',
  'Create a password': 'Crea una contraseña', 'Welcome back': 'Hola de nuevo', 'It keeps this app locked to you. At least 8 characters.': 'Deja la app solo para ti. Al menos 8 caracteres.',
  'Type your password to open the app.': 'Escribe tu contraseña para abrir la app.', Password: 'Contraseña', 'Repeat the password': 'Repite la contraseña',
  Show: 'Mostrar', Hide: 'Ocultar', 'Create password': 'Crear contraseña', 'Sign in': 'Entrar', 'Sign out': 'Cerrar sesión', Account: 'Cuenta',
  'Too many tries. Wait {n} s': 'Demasiados intentos. Espera {n} s', 'At least 8 characters': 'Al menos 8 caracteres',
  "The two passwords don't match": 'Las dos contraseñas no coinciden', 'Wrong password. {n} tries left': 'Contraseña incorrecta. Quedan {n} intentos',
  'Wrong password': 'Contraseña incorrecta', 'Too many tries': 'Demasiados intentos', 'Something went wrong': 'Algo salió mal',
  "Try the demo, no sign-up": "Probar la demo, sin registro", "The demo account can't be changed": "La cuenta demo no se puede cambiar", "The demo is not available right now": "La demo no está disponible ahora",
  // ---- accounts (src/auth.ts, server/auth.mjs, server/server.mjs)
  'OKX news on your coins, with OKX sentiment': 'Noticias de OKX de tus monedas, con el sentimiento de OKX',
  'Link copied. Open it in your browser': 'Enlace copiado. Ábrelo en tu navegador', 'Source · {x}': 'Fuente · {x}',
  News: 'Noticias', 'OKX announcements': 'Anuncios de OKX', 'My coins': 'Mis monedas', Important: 'Importante', Source: 'Fuente',
  'Loading news...': 'Cargando noticias...', "Couldn't load the news: {x}": 'No se pudieron cargar las noticias: {x}',
  'No recent news on your coins. See All.': 'Sin noticias recientes de tus monedas. Mira Todas.', 'No news right now.': 'Sin noticias ahora.',
  'News, coin tags and sentiment come from OKX as they are. Nothing here is advice.': 'Las noticias, monedas marcadas y el sentimiento vienen de OKX tal cual. Nada aquí es un consejo.',
  '{n} min ago': 'hace {n} min', '{n} h ago': 'hace {n} h', '{n} days ago': 'hace {n} días',
  'Your best coins, last {n} days': 'Tus mejores monedas, últimos {n} días', 'Your worst coins, last {n} days': 'Tus peores monedas, últimos {n} días',
  'Your coins, last {n} days': 'Tus monedas, últimos {n} días', 'Your portfolio, last {n} days': 'Tu cartera, últimos {n} días',
  'Now {m}': 'Ahora {m}', '{n} days ago {m}': 'Hace {n} días {m}', 'Change {x} ({y})': 'Variación {x} ({y})', 'With what you hold today': 'Con lo que tienes hoy',
  'Biggest gainers, 24h': 'Mayores subidas, 24h', 'Biggest losers, 24h': 'Mayores caídas, 24h', 'Biggest moves, 24h': 'Mayores movimientos, 24h',
  'News on {c}': 'Noticias de {c}', 'News on your coins': 'Noticias de tus monedas', 'No recent news on {c}': 'Sin noticias recientes de {c}',
  'No recent news on your coins': 'Sin noticias recientes de tus monedas', 'OKX sentiment on {c}': 'Sentimiento de OKX sobre {c}',
  'Mostly bullish': 'Mayoría alcista', 'Mostly bearish': 'Mayoría bajista', 'Mostly neutral': 'Mayoría neutral',
  '{n}% bullish, {m}% bearish': '{n}% alcista, {m}% bajista', '{n} mentions': '{n} menciones',
  'Connect your OKX account to see OKX sentiment': 'Conecta tu cuenta OKX para ver el sentimiento de OKX', 'OKX has no sentiment on {c} now': 'OKX no tiene sentimiento sobre {c} ahora',
  'You hold no coins yet': 'Aún no tienes monedas', 'No price history for your coins now': 'Sin historial de precios de tus monedas ahora', 'Your portfolio is empty': 'Tu cartera está vacía',
  Questions: 'Preguntas', 'Ask how your coins did, what moved the most, news and OKX sentiment': 'Pregunta cómo les fue a tus monedas, qué se movió más, noticias y el sentimiento de OKX',
  'Alerts on Telegram': 'Alertas en Telegram', 'Not set up on this server yet.': 'Aún no configurado en este servidor.',
  'Your alerts and auto-buys also arrive as Telegram messages, so the glasses show them even with this app closed (turn on Telegram in the Even app notifications).': 'Tus alertas y compras automáticas también llegan como mensajes de Telegram, y las gafas las muestran aun con esta app cerrada (activa Telegram en las notificaciones de la app de Even).',
  'Disconnect Telegram': 'Desconectar Telegram', 'Alerts also go to Telegram': 'Las alertas también van a Telegram', 'Connect Telegram': 'Conectar Telegram',
  'In Telegram, tap Start. Link: ': 'En Telegram, toca Iniciar. Enlace: ', 'Telegram alerts are not set up on this server': 'Las alertas de Telegram no están configuradas en este servidor',
  'This is a sample portfolio': 'Esta es una cartera de ejemplo',
  'Connect your OKX demo account to see your own and to buy, sell and trade. Until then you can look at prices, charts and alerts.': 'Conecta tu cuenta demo de OKX para ver la tuya y para comprar, vender e intercambiar. Hasta entonces puedes ver precios, gráficos y alertas.',
  'Sample portfolio\nConnect your OKX account on the phone to trade': 'Cartera de ejemplo\nConecta tu cuenta OKX en el teléfono para operar',
  'Connect your OKX account to trade. What you see is a sample (Settings > Account)': 'Conecta tu cuenta OKX para operar. Lo que ves es un ejemplo (Ajustes > Cuenta)',
  'Sign in on the phone': 'Entra desde el teléfono', 'Your Blick account.': 'Tu cuenta de Blick.', Email: 'Correo',
  'Create an account': 'Crear cuenta', 'Wrong email or password. {n} tries left': 'Correo o contraseña incorrectos. Quedan {n} intentos',
  'Wrong email or password': 'Correo o contraseña incorrectos', 'Create your account': 'Crea tu cuenta',
  'Your email signs you in and gets a code if you forget the password.': 'Tu correo sirve para entrar y para recibir un código si olvidas la contraseña.',
  'At least 8 characters.': 'Al menos 8 caracteres.', 'Create account': 'Crear cuenta', 'I already have an account': 'Ya tengo cuenta',
  'We will email you a 6-digit code to set a new password.': 'Te enviaremos un código de 6 dígitos para crear una contraseña nueva.',
  'The code is on its way to your email. It works for 15 minutes.': 'El código va en camino a tu correo. Vale por 15 minutos.',
  'There is no account with this email. Create one': 'No hay ninguna cuenta con este correo. Crea una',
  'Type the code from the email and choose a new password.': 'Escribe el código del correo y elige una contraseña nueva.',
  'Signed in as {e}': 'Sesión iniciada como {e}', 'OKX demo account connected': 'Cuenta demo de OKX conectada',
  // ---- labels read aloud, top buttons, market sections
  'Amount to buy, USD': 'Importe de la compra, en US$',
  'Trigger price, USD': 'Precio de activación, en US$',
  'Alert price, USD': 'Precio de la alerta, en US$',
  'Move, percent': 'Variación, en %',
  'Light mode': 'Modo claro',
  'Dark mode': 'Modo oscuro',
  'Language: {x}': 'Idioma: {x}',
  'Picture': 'Imagen',
  'Gaming': 'Juegos',
  'Privacy': 'Privacidad',
  'Exchange tokens': 'Tokens de exchanges',
  'AI': 'IA',
  // ---- setup guide (src/setup.ts) and the lens without a key (main.ts setupLens)
  'Point at the QR code on the computer': 'Apunta al código QR del ordenador', 'This QR code is not an OKX API key': 'Este código QR no es una clave API de OKX',
  'Tap to enlarge': 'Toca para ampliar',
  'The pictures show okx.com in English (switch with the globe icon, top right).': 'Las imágenes muestran okx.com en inglés. Para ver los mismos nombres, cambia el idioma en el icono del globo, arriba a la derecha.',
  'On a computer, open okx.com and sign in (no account yet? Sign up there, it is free). In the top menu, open Trade.': 'En el ordenador, abre okx.com e inicia sesión (¿aún no tienes cuenta? Créala allí, es gratis). En el menú de arriba, abre Trade.',
  'Switch to Demo trading': 'Cambia a Demo trading',
  'In the Trade menu, click Demo trading. A Demo trading tag shows next to the OKX logo: you are in the practice account, with test money.': 'En el menú Trade, haz clic en Demo trading. Aparece una etiqueta Demo trading junto al logo de OKX: estás en la cuenta de práctica, con dinero de prueba.',
  'Open Demo Trading API': 'Abre Demo Trading API',
  'Click the profile icon (top right) and choose Demo Trading API.': 'Haz clic en el icono de perfil (arriba a la derecha) y elige Demo Trading API.',
  'Create the key': 'Crea la clave',
  'Click Create V5 API key for demo trading.': 'Haz clic en Create V5 API key for demo trading.',
  'API key name: anything, for example G2.': 'API key name: cualquier nombre, por ejemplo G2.',
  'Used for: API trading.': 'Used for: API trading.',
  'Permissions: tick Trade (Read is always on). Never tick Withdraw: the app refuses keys that can withdraw.': 'Permissions: marca Trade (Read siempre está activo). Nunca marques Withdraw: la app rechaza claves que pueden retirar.',
  'Markets: tick Spot. Crypto: leave All.': 'Markets: marca Spot. Crypto: deja All.',
  'Trusted IP addresses: leave it off. Demo trading keys never expire.': 'Trusted IP addresses: déjalo desactivado. Las claves de Demo trading nunca caducan.',
  'Passphrase: 8 to 32 characters, with an uppercase letter, a lowercase letter, a number and a symbol. Write it down: OKX cannot show it again.': 'Passphrase: de 8 a 32 caracteres, con una mayúscula, una minúscula, un número y un símbolo. Apúntala: OKX no puede volver a mostrarla.',
  'Submit': 'Envía',
  'Click Submit all. OKX may ask for your verification code.': 'Haz clic en Submit all. OKX puede pedir tu código de verificación.',
  'Your key is ready': 'Tu clave está lista',
  'OKX shows the API key, the Secret key and a QR code with both. Keep this window open on the computer.': 'OKX muestra la API key, la Secret key y un código QR con ambas. Deja esa ventana abierta en el ordenador.',
  'Scan it here': 'Escanéala aquí',
  'First make the QR code big on the computer (Ctrl and +). Tap Scan the QR code and point the phone at the QR code on the computer: the API key and the Secret key fill in. Type your passphrase and tap Connect OKX. The app checks the key with OKX before saving it.': 'Primero agranda el código QR en el ordenador (Ctrl y +). Toca Escanear el código QR y apunta el teléfono al código QR del ordenador: la API key y la Secret key se rellenan. Escribe tu frase de contraseña y toca Conectar OKX. La app comprueba la clave con OKX antes de guardarla.',
  'Or open {x} on the computer, sign in with the same email, click Copy credentials on OKX and paste into API key: both fields fill in.': 'O abre {x} en el ordenador, entra con el mismo correo, haz clic en Copy credentials en OKX y pega en API key: los dos campos se rellenan.',
  'Scan the QR code': 'Escanear el código QR',
  'Use a screenshot': 'Usar una captura de pantalla',
  'The picture is read on this phone and never sent anywhere.': 'La imagen se lee en este teléfono y no se envía a ningún sitio.',
  'Reading the QR code...': 'Leyendo el código QR...',
  'No QR code found in this picture. Make the QR code bigger on the computer (Ctrl and +), keep it sharp in the middle of the photo and try again. Or open this app on the computer, sign in and paste the key there.': 'No hay ningún código QR en esta imagen. Agranda el código QR en el ordenador (Ctrl y +), que salga nítido en el centro de la foto, e inténtalo de nuevo. O abre esta app en el ordenador, inicia sesión y pega la clave allí.',
  'This QR code is not an OKX API key. Scan the one OKX shows next to your new key.': 'Este código QR no es una clave API de OKX. Escanea el que OKX muestra junto a tu clave nueva.',
  'API key and Secret key filled in from the QR code. Now type your passphrase.': 'API key y Secret key rellenadas desde el código QR. Ahora escribe tu frase de contraseña.',
  'API key and Secret key pasted. Now type your passphrase.': 'API key y Secret key pegadas. Ahora escribe tu frase de contraseña.',
  'On okx.com: Trade > Demo trading, then your profile > Demo Trading API > Create V5 API key for demo trading. Tick Trade and Spot, never Withdraw.': 'En okx.com: Trade > Demo trading, luego tu perfil > Demo Trading API > Create V5 API key for demo trading. Marca Trade y Spot, nunca Withdraw.',
  'Connect your OKX account\nOpen this app on your phone\nand follow the steps': 'Conecta tu cuenta OKX\nAbre esta app en el teléfono\ny sigue los pasos',
  'Connect your OKX account to start': 'Conecta tu cuenta OKX para empezar',
  'One time, about 5 minutes. The app trades on OKX Demo Trading: practice money, nothing real.': 'Una sola vez, unos 5 minutos. La app opera en el Demo trading de OKX: dinero de práctica, nada real.',
  'Your key can read and trade. It can never withdraw.': 'Tu clave puede leer y operar. Nunca puede retirar.',
  'It is stored encrypted and used only to talk to OKX.': 'Se guarda cifrada y solo se usa para hablar con OKX.',
  'You can disconnect it any time in Settings.': 'Puedes desconectarla cuando quieras en Ajustes.',
  'Sign in to OKX': 'Entra en OKX', 'Open okx.com': 'Abrir okx.com',
  'Fill in the form': 'Rellena el formulario', 'Set it up like this:': 'Configúralo así:',
  'Something went wrong?': '¿Algo salió mal?',
  '"This is a live-trading key": it was made outside Demo Trading. Switch to Demo Trading (step 2) and make a new one there.': '"Esta clave es de la cuenta real": se creó fuera de Demo trading. Cambia a Demo trading (paso 2) y crea una nueva allí.',
  '"This key can withdraw money": make a new key with Read and Trade only.': '"Esta clave puede retirar dinero": crea una clave nueva solo con Leer y Operar.',
  '"This key can only read": edit the key on OKX and turn on Trade.': '"Esta clave solo lee": edita la clave en OKX y activa Operar.',
  '"OKX refused this key": one of the three values is wrong. Copy them again, with no spaces.': '"OKX rechazó esta clave": uno de los tres valores está mal. Cópialos de nuevo, sin espacios.',
  'OKX accounts made on app.okx.com (US, Australia) or my.okx.com (Europe) are not supported yet.': 'Las cuentas de OKX creadas en app.okx.com (EE. UU., Australia) o my.okx.com (Europa) aún no funcionan.',
  'OKX account not connected yet': 'Cuenta OKX aún no conectada', 'Disconnect OKX': 'Desconectar OKX',
  'Disconnect your OKX demo key? The app goes back to the setup guide.': '¿Desconectar tu clave demo de OKX? La app vuelve a la guía de conexión.',
  'API key': 'API key', 'Secret key': 'Secret key', Passphrase: 'Frase de contraseña', 'Connect OKX': 'Conectar OKX',
  'Checking the key with OKX...': 'Comprobando la clave con OKX...', 'New email': 'Correo nuevo',
  'There is already an account with this email. Sign in instead': 'Ya existe una cuenta con este correo. Entra en ella',
  'There is already an account with this email': 'Ya existe una cuenta con este correo', 'Too many new accounts right now. Try again later': 'Demasiadas cuentas nuevas ahora. Inténtalo más tarde',
  "Couldn't reach OKX. Try again": 'Sin respuesta de OKX. Inténtalo de nuevo',
  'This is a live-trading key. Create a demo trading key on OKX (Demo trading > profile > Demo Trading API)': 'Esta clave es de la cuenta real. Crea una clave de demo trading en OKX (Demo trading > perfil > Demo Trading API)',
  'OKX refused this key. Check the API key, the secret key and the passphrase': 'OKX rechazó esta clave. Revisa la API key, la secret key y la frase de contraseña',
  'This key can withdraw money. Create one with Read and Trade only': 'Esta clave puede retirar dinero. Crea una solo con Leer y Operar',
  'This key can only read. Turn on Trade so the app can place orders': 'Esta clave solo lee. Activa Operar para que la app pueda enviar órdenes',
  'Paste the {x}': 'Pega la {x}', 'secret key': 'secret key', passphrase: 'frase de contraseña',
  'Email to recover the password': 'Correo para recuperar la contraseña', 'Only used to send a code if you forget the password.': 'Solo sirve para enviarte un código si olvidas la contraseña.',
  'Type a valid email': 'Escribe un correo válido', 'Forgot password?': '¿Olvidaste la contraseña?', 'Forgot password': 'Olvidé la contraseña',
  'This account has no recovery email. Ask whoever runs this server to reset it.': 'Esta cuenta no tiene correo de recuperación. Pide a quien administra el servidor que la restablezca.',
  'We will email a 6-digit code to {e}.': 'Enviaremos un código de 6 dígitos a {e}.', 'Send code': 'Enviar código', 'Back to sign in': 'Volver a entrar',
  'I already have a code': 'Ya tengo un código', 'Wait {n} s to ask for another code': 'Espera {n} s para pedir otro código', 'New password': 'Contraseña nueva',
  'Type the code we sent to {e} and choose a new password.': 'Escribe el código que enviamos a {e} y elige una contraseña nueva.',
  'Code from the email': 'Código del correo', 'Save new password': 'Guardar contraseña nueva', 'Send a new code': 'Enviar otro código',
  'New code sent. The old one no longer works': 'Código nuevo enviado. El anterior ya no sirve', 'The code has 6 digits': 'El código tiene 6 dígitos',
  'Wrong code. {n} tries left': 'Código incorrecto. Quedan {n} intentos', 'Wrong code': 'Código incorrecto',
  'Recovery email: {e}': 'Correo de recuperación: {e}', 'No recovery email yet: add one so you can reset a forgotten password.': 'Sin correo de recuperación: agrega uno para poder cambiar la contraseña si la olvidas.',
  'Change email': 'Cambiar correo', 'Save email': 'Guardar correo', 'New recovery email': 'Nuevo correo de recuperación', 'Your password': 'Tu contraseña',
  'No recovery email on this account': 'Esta cuenta no tiene correo de recuperación', 'Wait a minute before asking for another code': 'Espera un minuto para pedir otro código',
  'Too many codes. Try again later': 'Demasiados códigos. Inténtalo más tarde', 'This code expired. Ask for a new one': 'Este código expiró. Pide otro',
  'Too many wrong codes. Ask for a new one': 'Demasiados códigos incorrectos. Pide otro', "Couldn't send the email. Try again in a minute": 'No se pudo enviar el correo. Inténtalo en un minuto',
  'Total balance (USD)': 'Saldo total (USD)', 'Total balance ({c})': 'Saldo total ({c})', 'Unrealized P&L': 'G/P no realizado', 'P&L': 'G/P', Asset: 'Activo', Value: 'Valor',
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
  'Type a price': 'Escribe un precio', 'Type how many dollars to buy': 'Escribe cuántos dólares comprar',
  'A trigger order on your OKX demo account: when the price reaches your level, OKX buys at market, once. It waits on OKX, so it works with this app and the glasses off, and you see it in the OKX app too. Trigger orders you make in the OKX app show up here.':
    'Una orden de activación en tu cuenta demo de OKX: cuando el precio llega a tu nivel, OKX compra a mercado, una vez. Espera en OKX, así que funciona con esta app y las gafas apagadas, y también la ves en la app de OKX. Las órdenes de activación que hagas en la app de OKX aparecen aquí.',
  'Rehearsal mode (no OKX key): auto-buys are simulated by this app and need it running. With a demo key in .env they become trigger orders on OKX, which run with the app and the glasses off.':
    'Modo ensayo (sin clave de OKX): las compras automáticas las simula esta app y necesitan que esté abierta. Con una clave demo en .env pasan a ser órdenes de activación en OKX, que funcionan con la app y las gafas apagadas.',
  'Confirm on glasses or here': 'Confirma en las gafas o aquí', Confirm: 'Confirmar', Cancel: 'Cancelar', Continue: 'Continuar', Review: 'Revisar',
  Close: 'Cerrar', Back: 'Volver', Send: 'Enviar', 'Hold to talk': 'Mantén para hablar', 'Listening... release to send': 'Escuchando... suelta para enviar',
  'Say it · hold to talk, or type': 'Dilo · mantén para hablar, o escribe', 'buy 50 dollars of bitcoin': 'compra 50 dólares de bitcoin',
  Ring: 'Anillo', Tap: 'Toque', 'Double tap': 'Doble toque', 'Scroll up': 'Desplazar arriba', 'Scroll down': 'Desplazar abajo',
  'Menu · tap, then hold': 'Menú · toca y mantén', Activity: 'Actividad',
  'Buy {m} of {c}': 'Comprar {m} de {c}', 'Sell {m} of {c}': 'Vender {m} de {c}', 'Buy {q} {c}': 'Comprar {q} {c}', 'Sell {q} {c}': 'Vender {q} {c}',
  '~{q} {c} · you have {m}': '~{q} {c} · tienes {m}', '~{q} {c} · ~{m} · you hold {h}': '~{q} {c} · ~{m} · tienes {h}',
  'Blick\nConnecting to OKX...': 'Blick\nConectando con OKX...',
  'PORTFOLIO  /  WATCHLIST': 'CARTERA  /  FAVORITOS', 'PORTFOLIO  ·  {v}': 'CARTERA  ·  {v}', 'ALL COINS  ·  by market cap': 'TODAS LAS MONEDAS  ·  por capitalización',
  '{c}  ·  page {p} of {n}  ·  ★ = watchlist': '{c}  ·  página {p} de {n}  ·  ★ = favorito',
  'Top 100': 'Top 100', 'Every coin on OKX': 'Todas las monedas de OKX', 'Empty  ·  add coins from All coins': 'Vacío  ·  añade desde Todas las monedas',
  '+  All coins on OKX': '+  Todas las monedas de OKX', '★  Watchlist  ·  {n} coins you follow': '★  Favoritos  ·  {n} monedas que sigues',
  '★  Watchlist  ·  1 coin you follow': '★  Favoritos  ·  1 moneda que sigues', '▶  Next page': '▶  Página siguiente', '◀  First page': '◀  Primera página',
  'Portfolio  ·  demo': 'Cartera  ·  demo', 'Alerts and auto-buys': 'Alertas y compras automáticas', 'My alerts': 'Mis alertas',
  'No news on your coins right now.': 'No hay noticias de tus monedas ahora.', 'Ring: next page  ·  Double tap: back': 'Anillo: página siguiente  ·  Doble toque: volver', 'Double tap: back': 'Doble toque: volver',
  'OKX has no summary for this one. The source link is in News on the phone.': 'OKX no tiene resumen de esta. El enlace a la fuente está en Noticias en el teléfono.',
  'On your G2 glasses': 'En tus gafas G2', 'In the Even app, turn on developer mode and scan this code. Then sign in there with the same account.': 'En la app de Even, activa el modo desarrollador y escanea este código. Luego inicia sesión allí con la misma cuenta.',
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
  'Below the minimum ({q} {c})': 'Por debajo del mínimo ({q} {c})',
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
  // lens menu (19/11)
  "MENU": "MENÚ",
  "{n} coins": "{n} monedas",
  "↔  Trade one coin for another": "↔  Cambiar una moneda por otra",
  "{n} on": "{n} activas",
  "{n} waiting": "{n} en espera",
  "What can I say?": "¿Qué puedo decir?",
  "TRADE": "CAMBIAR",
  "which coin you give": "qué moneda das",
  "which coin": "qué moneda",
  "NEW ALERT": "NUEVA ALERTA",
  "ALERTS": "ALERTAS",
  "Alert once, then turn off": "Avisar una vez y apagar",
  "Alert every time it crosses": "Avisar cada vez que cruce",
  "Alert off": "Alerta apagada",
  "Alert on": "Alerta activa",
  "Alert deleted": "Alerta eliminada",
  "Price crosses a level": "El precio cruza un nivel",
  "up, down or either way": "sube, baja o ambos",
  "now {p}": "ahora {p}",
  "alert at": "avisar en",
  "when it": "cuando",
  "by": "cuánto",
  "within": "en",
  "AUTO-BUY": "COMPRA AUTOMÁTICA",
  "AUTO-BUY {c}": "COMPRA AUTOMÁTICA {c}",
  "how much": "cuánto",
  "buy at": "comprar en",
  "Cancel this auto-buy": "Cancelar esta compra automática",
  "Checking...": "Comprobando...",
  "SETTINGS": "AJUSTES",
  "Language": "Idioma",
  "Voice": "Voz",
  "LANGUAGE": "IDIOMA",
  "SHOW VALUES IN": "MOSTRAR VALORES EN",
  "VOICE": "VOZ",
  "Saved": "Guardado",
  "Hold to talk, then say:": "Mantén para hablar y di:",
  "No price for {c} now": "Sin precio para {c} ahora",
  "P&L {x}": "G/P {x}",
  "PORTFOLIO": "CARTERA",
  "Chinese": "Chino",
  "Russian": "Ruso",
  // lens tiles (19/11)
  "Swap": "Cambiar",
  "Coins": "Activos",
  "Charts": "Gráficos",
  "Buy and sell": "Comprar y vender",
  "Trade one coin for another": "Cambiar una moneda por otra",
  "Every coin on OKX, by section": "Todas las monedas de OKX, por sección",
  "{n} coins you follow": "{n} monedas que sigues",
  "a buy that waits for a price, on OKX": "una compra que espera un precio, en OKX",
  "when a coin crosses a price or moves fast": "cuando una moneda cruza un precio o se mueve rápido",
  "The latest OKX announcements": "Los últimos anuncios de OKX",
  "Language, currency and voice": "Idioma, moneda y voz",
  "What you can ask by voice": "Lo que puedes pedir por voz",
  "{x} today": "{x} hoy",
  "tap opens": "toque abre",
  "double tap goes back": "doble toque vuelve",
  "WHAT CAN I SAY": "QUÉ PUEDO DECIR",
  "Ask to buy or sell any coin, by amount or by part of what you hold": "Pide comprar o vender cualquier moneda, por monto o por parte de lo que tienes",
  "Ask to trade one coin for another, in one step": "Pide cambiar una moneda por otra, de una vez",
  "Ask to be warned when a coin crosses a price or moves fast": "Pide un aviso cuando una moneda cruce un precio o se mueva rápido",
  "Ask to buy when a coin reaches a price; it waits on OKX": "Pide comprar cuando la moneda llegue a un precio; la orden espera en OKX",
  "Ask to open a coin, change the timeframe or read the chart": "Pide abrir una moneda, cambiar la temporalidad o leer el gráfico",
  "Ask what you hold or what a coin is worth": "Pregunta qué tienes o cuánto vale una moneda",
  "Ask to add or remove coins you follow": "Pide agregar o quitar monedas de favoritos",
  "cash": "efectivo", "No coins yet": "Aún no hay monedas", "buy one by voice or from Coins": "compra por voz o en Activos",
  "{n} of the portfolio": "{n} de la cartera",
  "{n} more coins": "{n} monedas más",
  // ---- history (Trade tab, lens menu)
  "History": "Historial",
  "Show older": "Ver más antiguas",
  "Loading your trades...": "Cargando tus operaciones...",
  "Could not read your trades: {e}": "No se pudieron leer tus operaciones: {e}",
  "No trades yet. What you buy, sell or trade shows here.": "Aún no hay operaciones. Lo que compres, vendas o cambies aparece aquí.",
  "Bought": "Compraste",
  "Sold": "Vendiste",
  "OKX trigger order": "Orden trigger de OKX",
  "OKX app": "App de OKX",
  "You gave": "Diste",
  "You got": "Recibiste",
  "Rate": "Tasa",
  "Worth": "Valor",
  "Fees": "Comisiones",
  "Route": "Ruta",
  "Two orders through USDT": "Dos órdenes vía USDT",
  "One order": "Una orden",
  "Amount": "Cantidad",
  "Total": "Total",
  "Fee": "Comisión",
  "Date": "Fecha",
  "OKX order": "Orden en OKX",
  "What you bought, sold and traded": "Lo que compraste, vendiste y cambiaste",
  "HISTORY": "HISTORIAL",
  "Can't read your trades\n{e}": "No se pudieron leer tus operaciones\n{e}",
  "No trades yet\nwhat you buy, sell or trade shows here": "Aún no hay operaciones\nlo que compres, vendas o cambies aparece aquí",
  "▶  Older": "▶  Más antiguas",
  "Gave: {x}": "Diste: {x}",
  "Got: {x}": "Recibiste: {x}",
  "Rate: {x}": "Tasa: {x}",
  "Worth: {x}": "Valor: {x}",
  "Fees: {x}": "Comisiones: {x}",
  "Amount: {x}": "Cantidad: {x}",
  "Price: {x}": "Precio: {x}",
  "Total: {x}": "Total: {x}",
  "Fee: {x}": "Comisión: {x}",
  "TRADED {a} → {b}": "CAMBIASTE {a} → {b}",
  "BOUGHT {c}": "COMPRASTE {c}",
  "SOLD {c}": "VENDISTE {c}",
  "{n} more": "{n} más",
};

const DICTS: Record<Exclude<Lang, 'en'>, Dict> = { pt, es, zh, fr, it, de, tr: tr_, ru, vi, id };

let lang: Lang = 'en';
let exact = new Map<string, string>();
let templates: { re: RegExp; names: string[]; out: string }[] = [];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Frames around a text on the lens lists: the marker stays, what is inside is translated. Least specific of all. */
const FRAMES: Dict = { '{x}  │  {y}': '{x}  │  {y}', '{x}  ·  {y}': '{x}  ·  {y}', '{x}     {y}': '{x}     {y}', '{x} · {y}': '{x} · {y}' };
/** A marker in front of a list row ("●  ", "★  ", "+  "...): kept, and the text after it translated on its own. */
const MARKER = /^([●○★☆+·▲▼↔]\s{1,2})(?=\S)/;
/** Separators between the parts of a row or title: a template without the separator never spans one. */
const SEPARATORS = ['  │  ', '  ·  ', '     ', ' · '];

const FRAMES_OUT: Record<string, true> = Object.fromEntries(Object.values(FRAMES).map((v) => [v, true]));

function compile(d: Dict) {
  exact = new Map();
  const list: { re: RegExp; names: string[]; out: string; weight: number }[] = [];
  for (const [k, v] of Object.entries({ ...FRAMES, ...d })) {
    if (!/\{\w+\}/.test(k)) { exact.set(k, v); continue; }
    const names: string[] = [];
    // {n} is always a number (so "{n} on" can't swallow a sentence); other parts are any text
    const re = new RegExp('^' + esc(k).replace(/\\\{(\w+)\\\}/g, (_, n) => { names.push(n); return n === 'n' ? '([−\\-+]?[\\d.,]+%?)' : '([\\s\\S]+?)'; }) + '$');
    list.push({ re, names, out: v, weight: k.replace(/\{\w+\}/g, '').length, key: k } as any);
  }
  // the most specific wins; the frames (only markers and spaces) come last
  templates = list.sort((a, b) => (b.weight - a.weight) || 0).sort((a, b) => Number(a.out in FRAMES_OUT) - Number(b.out in FRAMES_OUT));
}

export function getLang(): Lang { return lang; }

/** How numbers are written in the interface language: 1,970.04 (en) / 1.970,04 (pt, es). */
const LOCALES: Record<Lang, string> = { en: 'en-US', pt: 'pt-BR', es: 'es-ES', zh: 'zh-CN', fr: 'fr-FR', it: 'it-IT', de: 'de-DE', tr: 'tr-TR', ru: 'ru-RU', vi: 'vi-VN', id: 'id-ID' };
export const locale = () => LOCALES[lang] ?? 'en-US';
/** The dollar sign: "$" in English; "US$ " in Portuguese and Spanish, where "$" alone reads as the local currency. */
export const usd = () => (lang === 'en' ? '$' : 'US$ ');
/** A number with fixed decimals, grouped the local way (always grouped, also 4-digit numbers in Spanish). */
export function fmt(n: number, min = 0, max = min, loc = locale()): string {
  return n.toLocaleString(loc, { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
}
/** A number with up to `sig` significant digits (coin amounts), the local way. */
export const fmtSig = (n: number, sig: number, loc = locale()) => Number(n.toPrecision(sig)).toLocaleString(loc, { maximumFractionDigits: 12, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);

// ---------- money: the display currency (Settings) for what you look at; US dollars for what you type and confirm
// (OKX trades in USDT, so an amount converted on the way would be a source of mistakes)

let fx = { code: 'USD', rate: 1 };
/** The display currency and how many of it one US dollar is worth (from the server, which asks OKX). */
export function setFx(code: string, rate: number) { if (rate > 0 && /^[A-Z]{3}$/.test(code)) fx = { code, rate }; }
export const fxRate = () => fx.rate;
export const fxCode = () => fx.code;

/** Latin-1 only: what the G2 lens font can draw ("€" can't: the code is written instead). */
const LENS_OK = /^[\x20-\x7E\u00A0-\u00FF\u2212]*$/;
function curFmt(n: number, code: string, min: number, max: number, lens: boolean): string {
  const o = { style: 'currency', currency: code, minimumFractionDigits: min, maximumFractionDigits: Math.max(min, max), useGrouping: 'always' } as unknown as Intl.NumberFormatOptions;
  const loc = lens ? lensLocale() : locale();
  let s = n.toLocaleString(loc, o);
  if (lens && !LENS_OK.test(s)) s = n.toLocaleString(loc, { ...o, currencyDisplay: 'code' } as Intl.NumberFormatOptions);
  return s.replace(/[\u00A0\u202F]/g, ' ');
}
/** A dollar amount shown in the display currency ("R$ 1.972,10"). digits = decimals of the shown value. */
export const cash = (usdValue: number, min = 2, max = min, lens = false) => curFmt(usdValue * fx.rate, fx.code, min, max, lens);
/** Always US dollars: amounts you type or confirm, alert and auto-buy levels ("US$ 62.000,00"). */
export const cashUsd = (n: number, min = 2, max = min, lens = false) => curFmt(n, 'USD', min, max, lens);
/** Decimals that keep a price readable, for the value as shown (a PEPE price needs more than a BTC price). */
export const priceDigits = (shown: number) => shown >= 1000 ? 1 : shown >= 1 ? 2 : shown > 0 ? Math.min(12, 2 - Math.floor(Math.log10(shown))) : 2;

/** "$62,000.0" written by the server inside a sentence -> the local way ("US$ 62.000,0"). */
function localMoney(v: string): string {
  const m = /^(~?)([−-]?)\$([\d,]+)(?:\.(\d+))?$/.exec(v);
  if (!m) return v;
  const n = Number(m[3].replace(/,/g, '') + (m[4] ? '.' + m[4] : ''));
  return m[1] + m[2] + cashUsd(n, m[4]?.length ?? 0); // server sentences are about orders and alerts: dollars
}

function fromTemplates(s: string, depth: number, only?: (key: string) => boolean): string | null {
  const seps = SEPARATORS.filter((x) => s.includes(x));
  for (const t of templates as (typeof templates[number] & { key: string })[]) {
    if (only && !only(t.key)) continue;
    if (seps.some((x) => !t.key.includes(x))) continue; // e.g. "{c} falls to {p}" must not swallow "X  ·  BTC falls to..."
    const m = t.re.exec(s);
    if (m) return t.out.replace(/\{(\w+)\}/g, (_, n) => {
      const v = m[1 + t.names.indexOf(n)] ?? '';
      const c = v.trim(); // translate the part without its edge spaces, then put them back
      return localMoney(depth < 3 && c ? v.replace(c, tr(c, depth + 1)) : v);
    });
  }
  return null;
}

/** English text -> the interface language (unchanged when there is no translation). */
export function tr(s: string, depth = 0): string {
  if (lang === 'en' || !s || !/[A-Za-z]/.test(s)) return s;
  const e = exact.get(s);
  if (e !== undefined) return e;
  const core = s.trim();
  if (core !== s) { const c = exact.get(core); if (c !== undefined) return s.replace(core, c); }
  const mk = MARKER.exec(s);
  // a key that has the marker itself ("☆  Add {c} to your watchlist") is tried before the marker is set aside
  if (mk) return fromTemplates(s, depth, (k) => MARKER.test(k)) ?? mk[1] + tr(s.slice(mk[1].length), depth);
  const t = fromTemplates(s, depth);
  if (t !== null) return t;
  if (s.includes('\n')) return s.split('\n').map((l) => tr(l, depth + 1)).join('\n');
  if (MISS_ON && /[a-z]{3}/.test(s)) misses.add(s);
  return s;
}

/**
 * Texts that reached the screen with no translation, for tools/i18n-sweep.mjs: on only with
 * localStorage['okx-g2-i18n-miss'] = '1', read from window.__i18nMiss.
 */
const MISS_ON = (() => { try { return localStorage.getItem('okx-g2-i18n-miss') === '1'; } catch { return false; } })();
const misses = new Set<string>();
if (MISS_ON) (window as any).__i18nMiss = misses;

/** Turkish and Vietnamese letters the lens font lacks, written the closest way it has. */
const FOLD: Record<string, string> = { 'ğ': 'g', 'Ğ': 'G', 'ş': 's', 'Ş': 'S', 'ı': 'i', 'İ': 'I', 'đ': 'd', 'Đ': 'D', 'œ': 'oe', 'Œ': 'OE' };
function fold(s: string) {
  return s.replace(/[ğĞşŞıİđĐœŒ]/g, (c) => FOLD[c])
    // Vietnamese: letters with two marks or marks outside Latin-1 -> the base letter (á, ê, ô... stay)
    .normalize('NFD').replace(/[\u0300-\u036f]+/g, (m, i, all) => {
      const one = (all[i - 1] + m).normalize('NFC');
      return one.length === 1 && one.charCodeAt(0) <= 0xff ? m : '';
    }).normalize('NFC');
}
/** The text for the lens in the interface language, if the G2 font can draw it (else English). */
export function trLens(s: string): string {
  if (LENS_AS_IS.has(lang)) return tr(s);
  if (LENS_FOLDED.has(lang)) return fold(tr(s));
  return s;
}
/** Money on the lens follows the same rule: a Chinese or Russian reader sees the English (Latin) format. */
export const lensLocale = () => (LENS_AS_IS.has(lang) || LENS_FOLDED.has(lang) ? locale() : 'en-US');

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

export function setLang(code: string) {
  const l = (LANGS as string[]).includes(code) ? (code as Lang) : 'en';
  if (l === lang) return;
  lang = l;
  if (l !== 'en') compile(DICTS[l]);
  document.documentElement.lang = l;
  try { localStorage.setItem('okx-g2-lang', l); } catch { /* private mode: fine, the server sends it again */ }
  walk(document.body, true);
}

/** The last language used on this device, so the page doesn't flash English before the server answers. */
export function savedLang(): Lang {
  try { const l = localStorage.getItem('okx-g2-lang'); if (l && (LANGS as string[]).includes(l)) return l as Lang; } catch { /* ignore */ }
  return 'en';
}
