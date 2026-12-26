import { forEvent, translate, type Audience, type Locale, type MessageKey } from './index';

/**
 * Ajuda da app. Cada resposta é texto simples: uma linha por parágrafo, "- " para os passos, e [[chave]] para o nome de
 * um botão ou separador, que vem sempre do catálogo (a ajuda nunca diz um nome diferente do que está no ecrã).
 * O terceiro campo são outras palavras com que a dúvida costuma ser escrita: só contam para a pesquisa.
 */
export type HelpTopic = 'start' | 'content' | 'screen' | 'devices' | 'system';
export type HelpView = 'services' | 'library' | 'bible' | 'media' | 'devices' | 'profile' | 'settings';
type Text = readonly [question: string, answer: string, keywords: string];

const ARTICLES = [
  { id: 'first', topic: 'start', view: 'services' },
  { id: 'activation', topic: 'start' },
  { id: 'modes', topic: 'start' },
  { id: 'program', topic: 'start', view: 'services' },
  { id: 'reuse', topic: 'start', view: 'services' },
  { id: 'lyrics', topic: 'content', view: 'services' },
  { id: 'songs', topic: 'content', view: 'library' },
  { id: 'importSongs', topic: 'content', view: 'library' },
  { id: 'verse', topic: 'content', view: 'bible', bible: true },
  { id: 'quickBible', topic: 'content', bible: true },
  { id: 'bibles', topic: 'content', view: 'bible', bible: true },
  { id: 'background', topic: 'content', view: 'services' },
  { id: 'theme', topic: 'content', view: 'services' },
  { id: 'logo', topic: 'content', view: 'profile' },
  { id: 'order', topic: 'content', view: 'services' },
  { id: 'fix', topic: 'content', view: 'services' },
  { id: 'projector', topic: 'screen', view: 'devices' },
  { id: 'noImage', topic: 'screen', view: 'devices' },
  { id: 'wrongScreen', topic: 'screen', view: 'devices' },
  { id: 'preview', topic: 'screen', view: 'services' },
  { id: 'black', topic: 'screen', view: 'services' },
  { id: 'cut', topic: 'screen', view: 'settings' },
  { id: 'long', topic: 'screen', view: 'services' },
  { id: 'timer', topic: 'screen', view: 'services' },
  { id: 'keys', topic: 'screen', view: 'settings' },
  { id: 'phone', topic: 'devices', view: 'devices' },
  { id: 'phoneFail', topic: 'devices', view: 'devices' },
  { id: 'stage', topic: 'devices', view: 'devices' },
  { id: 'message', topic: 'devices', view: 'services' },
  { id: 'outline', topic: 'devices', view: 'devices' },
  { id: 'offline', topic: 'system' },
  { id: 'locked', topic: 'system' },
  { id: 'crash', topic: 'system' },
  { id: 'data', topic: 'system', view: 'settings' },
  { id: 'update', topic: 'system', view: 'settings' },
  { id: 'language', topic: 'system', view: 'settings' },
] as const satisfies ReadonlyArray<{ id: string; topic: HelpTopic; view?: HelpView; bible?: boolean }>;

type Id = (typeof ARTICLES)[number]['id'];
type Texts = Record<Id, Text>;

const ptPT: Texts = {
  first: ['Como preparo o primeiro culto?', '- Em [[nav.services]], clique em [[svc.new]] e dê-lhe um nome.\n- Em [[slide.add]], escolha o tipo de slide, escreva o texto e clique em [[slide.addToService]].\n- Clique em [[proj.open]] para abrir a projeção.\n- Escolha um slide e clique em [[live.take]].', 'começar criar iniciar novo primeira vez passos usar'],
  activation: ['Porque é que não consigo projetar?', 'Uma instalação nova só projeta depois de ativada. Pode preparar tudo enquanto espera.\n- Na faixa do topo, clique em [[act.ask]] e preencha os dados.\n- Quando o pedido for aceite, a app ativa-se sozinha em poucos minutos. Para não esperar, clique em [[act.check]].\nSó precisa de internet para ativar. Se já está ativado, veja "O projetor não mostra nada".', 'ativar ativação licença pedido bloqueado aceite chave registo'],
  modes: ['Qual é a diferença entre Voluntário e Operador?', '[[mode.volunteer]] mostra só o essencial para conduzir: anterior, avançar e ecrã preto. [[mode.operator]] mostra tudo, incluindo a edição.\nMuda-se no fundo da barra lateral. Não é uma palavra-passe: qualquer pessoa pode trocar.', 'modo simples menus desapareceram faltam botões esconder permissões'],
  program: ['Posso importar a programação em PDF ou Word?', '- Em [[nav.services]], clique em [[prog.open]].\n- Escolha um PDF, um Word (.docx) ou um ficheiro de texto, ou cole o texto.\n- Confira o que foi reconhecido e crie.\nUm documento digitalizado é só uma imagem: nesse caso, cole o texto.', 'importar ficheiro documento docx ordem escala boletim'],
  reuse: ['Como reutilizo um culto que já fiz?', 'Em [[nav.services]], passe o rato por cima dele na lista e clique no ícone [[svc.duplicate]]. Fica com uma cópia para alterar, e o original não muda.', 'duplicar copiar repetir semana passada modelo'],
  lyrics: ['Como adiciono a letra de uma música?', '- Abra o culto e clique em [[panel.label]], separador [[slide.add]].\n- Escreva o nome e cole a letra, com uma linha em branco entre as estrofes. Cada estrofe fica num slide.\n- Marque [[slide.saveToLibrary]] se a quiser voltar a usar.\n- Clique em [[slide.addToService]].', 'louvor canção cântico hino colocar inserir escrever estrofe refrão colar'],
  songs: ['Como uso uma música que já está na biblioteca?', '- Com o culto aberto, vá a [[nav.library]] e escolha a música.\n- Escolha o arranjo e as linhas por slide.\n- Clique em [[song.insert]].\nO arranjo é a ordem em que se canta: pode repetir o refrão as vezes que quiser.', 'louvor canção guardada arranjo refrão repetir pesquisar procurar'],
  importSongs: ['Como importo muitas músicas de uma vez?', '- Em [[nav.library]], clique em [[song.import]].\n- Escolha ficheiros, uma pasta ou um ZIP. São aceites OpenLyrics (.xml) e texto (.txt).\n- Marque as que quer e importe. Pode desfazer a última importação.\nImporte só letras que tem o direito de usar.', 'louvores openlp holyrics lote zip pasta txt xml ficheiros trazer'],
  verse: ['Como coloco um versículo no culto?', '- Com o culto aberto, vá a [[nav.bible]].\n- Escreva a referência, por exemplo João 3:16, ou palavras do versículo.\n- Clique em [[bible.addToService]].', 'bíblia passagem texto bíblico capítulo referência escritura'],
  quickBible: ['Como mostro um versículo de improviso?', 'Clique em [[qb.nav]] na barra lateral, escreva a referência e prima Enter. O versículo aparece por cima do programa, que fica onde estava.\nCom as setas ↓ e ↑ muda de versículo. Esc fecha a janela, e outro Esc volta ao culto.', 'bíblia rápida pastor pregação hora repente avulso extra'],
  bibles: ['Como instalo outra tradução da Bíblia?', 'Em [[nav.bible]], abra as traduções instaladas e clique em [[bible.import]]. Escolha um ficheiro .json do Beamly ou Zefania .xml e confirme a licença.\nMuitas traduções têm direitos de autor: use só as que tem direito a usar.', 'versão almeida nvi ara arc tradução ficheiro'],
  background: ['Como mudo o fundo dos slides?', '- Com o culto aberto, clique em [[bg.title]].\n- Escolha onde aplicar: só neste slide ou no culto todo.\n- Escolha uma imagem ou um vídeo seu, ou um dos [[px.tab]].\nTambém pode arrastar uma imagem para cima do culto. Descarregar fundos novos precisa de internet; os que já guardou não.', 'imagem vídeo foto papel parede natureza pexels animado movimento'],
  theme: ['Como mudo o tipo de letra e as cores?', 'Edite um slide e escolha um [[theme.label]]: o tipo de letra e as cores vêm com ele. Para ficar tudo igual, clique em [[theme.applyAll]].', 'fonte tamanho cor aspeto estilo design aparência aumentar'],
  logo: ['Como ponho o logótipo da igreja?', 'Em [[nav.profile]], clique em [[profile.addLogo]]. Aparece na projeção quando não há nada no ecrã. Se quiser, marque a opção para o mostrar também num canto dos slides.', 'logo marca imagem símbolo nome'],
  order: ['Como mudo a ordem dos slides?', 'Arraste o slide para o novo lugar na lista. Se organizou por momentos, use as setas no separador [[flow.tab]] do painel.', 'reordenar mover trocar posição sequência arrastar organizar'],
  fix: ['Como corrijo um erro com o culto a decorrer?', '- Clique no lápis do slide e corrija o texto. Guarda-se sozinho.\n- O público continua a ver o texto antigo. Clique em [[live.take]] para atualizar.', 'editar emendar gralha letra errada alterar texto durante atualizar'],
  projector: ['Como ligo o projetor ou a televisão?', '- Ligue o cabo. No Windows, prima Windows + P e escolha Expandir. No Mac, desligue a duplicação nas definições de ecrãs.\n- Em [[nav.devices]], escolha [[screens.role.public]] nesse ecrã.\n- Clique em [[proj.open]].\nUse [[screens.identify]] para saber qual é qual.', 'hdmi tv segundo monitor cabo ligar projeção datashow telão'],
  noImage: ['O projetor não mostra nada. O que faço?', '- Veja se [[proj.open]] já mudou para [[proj.close]]. Se não, clique nele.\n- Veja se o ecrã preto está ligado: nesse caso o botão diz [[live.unblank]].\n- Escolha um slide e clique em [[live.take]].\n- Em [[nav.devices]], confirme que o projetor está como [[screens.role.public]].\n- Se ele não aparece na lista, confira o cabo e se o computador está em Expandir.', 'preto vazio sem imagem não aparece não funciona apagado projeção tv sinal'],
  wrongScreen: ['A projeção abriu no ecrã errado.', 'Prima Esc na janela da projeção para a fechar. Em [[nav.devices]], use [[screens.identify]] para ver qual é cada ecrã, ponha o do projetor em [[screens.role.public]] e o seu em [[screens.role.off]].', 'monitor trocado tapou coberto meu computador fechar trocar'],
  preview: ['Qual é a diferença entre Prévia e Ao vivo?', '[[live.preview]] é só para si: mostra o que escolheu. [[live.live]] é o que o público está a ver. Clicar num slide leva-o para a Prévia, e só vai para o ecrã com [[live.take]].\nSe preferir enviar logo ao clicar, marque [[live.direct]].', 'verde vermelho enviar mostrar selecionar no ar direto'],
  black: ['Como escondo o que está no ecrã?', 'Clique em [[live.blank]] para apagar por instantes e em [[live.unblank]] para voltar ao mesmo sítio. [[live.stop]] tira o slide do ar e deixa o logótipo, se tiver um.', 'ecrã preto limpar parar apagar tirar esconder ocultar'],
  cut: ['O texto aparece cortado nas bordas.', 'Alguns projetores cortam a imagem. Em [[nav.settings]], aumente a [[set.margin]] até o texto caber. Pode fazê-lo com a projeção aberta.', 'margem borda fora zoom corta overscan lados'],
  long: ['O texto não cabe no slide.', 'Quando é demasiado longo, aparece um aviso por baixo da Prévia. Divida-o em dois slides. Nas músicas da biblioteca, escolha menos linhas por slide ao acrescentar.', 'comprido grande dividir linhas pequeno letra tamanho'],
  timer: ['Como mostro uma contagem decrescente?', '- Abra o painel e o separador [[tm.tab]].\n- Crie um com a duração e inicie-o.\n- Clique em [[tm.project]] se o público a deve ver.', 'cronómetro relógio tempo minutos contador pregação início'],
  keys: ['Que atalhos de teclado existem?', 'Espaço ou → avança, ← recua, Enter mostra no ecrã e B põe o ecrã preto. Pode ver e mudar todos em [[nav.settings]], em [[shortcuts.title]].\nNão funcionam enquanto escreve num campo de texto.', 'teclas comando passador clicker personalizar espaço enter'],
  phone: ['Como comando os slides pelo telemóvel?', '- Em [[nav.devices]], ligue [[remote.enable]].\n- Leia o código QR com a câmara do telemóvel.\nNão é preciso instalar nada. O telemóvel e o computador têm de estar no mesmo Wi-Fi, mesmo que este não tenha internet.', 'remoto controlar celular qr android iphone comando distância'],
  phoneFail: ['O telemóvel não se liga. O que faço?', '- Confirme que os dois estão no mesmo Wi-Fi. Redes de convidados costumam impedir a ligação.\n- Se o computador perguntar se o Beamly pode receber ligações, permita.\n- O código dura 2 minutos: gere outro em [[remote.refresh]].\n- Em [[nav.devices]], abra [[remote.diag]] e verifique a ligação.', 'qr não funciona não abre erro firewall rede wifi sem ligação código expirado celular'],
  stage: ['Como mostro a letra aos músicos ou ao pastor?', 'Com outro monitor ligado ao computador: em [[nav.devices]], escolha [[screens.role.band]] ou [[screens.role.pastor]] nesse monitor.\nCom um tablet: ligue o controlo pela rede e leia o código em [[stage.pairTitle]].\nEstes ecrãs só mostram. As cifras que escrever na letra só aparecem aos músicos.', 'palco retorno banda cifra acordes tablet monitor orador próximo'],
  message: ['Como envio um recado ao palco sem o público ver?', 'Com o culto aberto, abra [[stage.msgTitle]], por baixo dos ecrãs, escreva e envie. Só aparece nos monitores de palco.', 'mensagem aviso banda pastor silenciosa recado'],
  outline: ['O pastor pode ver o esboço dele?', 'Sim. Em [[nav.devices]], escreva-o em [[outline.title]] e escolha [[screens.role.pastor]] no ecrã dele. Separe as páginas com uma linha em branco. O público nunca o vê.', 'notas sermão pregação apontamentos orador texto páginas'],
  offline: ['Funciona sem internet?', 'Sim. Depois de ativado, o culto, as letras, a Bíblia, os fundos guardados e o comando pelo telemóvel funcionam sem internet.\nSó precisa dela para ativar, descarregar fundos novos e obter novas versões.', 'rede wifi ligação cair desligada online'],
  locked: ['Porque não consigo apagar nem mudar definições?', 'O [[safe.off]] está ligado. Liga-se sozinho enquanto há algo no ecrã, para evitar acidentes.\nClique em [[live.stop]] e, se o ligou à mão, desligue-o na barra lateral.', 'bloqueado cadeado modo seguro eliminar cinzento desativado'],
  crash: ['E se o computador se desligar a meio do culto?', 'Abra o Beamly outra vez. Ele mostra o que estava no ar e pergunta se quer retomar. O ecrã fica preto até decidir, e nada do que gravou se perde.', 'fechou bloqueou falhou recuperar reiniciar luz energia retomar'],
  data: ['Onde ficam os meus dados? Como faço uma cópia?', 'Tudo fica neste computador, na [[set.data]] indicada em [[nav.settings]]. Para fazer uma cópia de segurança, feche o Beamly e copie essa pasta para uma pen ou um disco externo.', 'backup guardar cópia segurança pasta privacidade trocar computador'],
  update: ['Como atualizo o Beamly?', 'Quando houver uma versão nova, aparece uma janela de aviso: clique no botão para atualizar. Também pode descarregá-la em beamly.live e instalar por cima. A sua versão está em [[nav.settings]]. Os cultos, as letras e as definições mantêm-se.', 'versão nova atualização instalar descarregar'],
  language: ['Como mudo o idioma?', 'Em [[nav.settings]], escolha em [[set.language]]. Há português de Portugal e do Brasil, inglês e espanhol.', 'língua português inglês espanhol brasil traduzir'],
};

const ptBR: Texts = {
  first: ['Como preparo o primeiro culto?', '- Em [[nav.services]], clique em [[svc.new]] e dê um nome.\n- Em [[slide.add]], escolha o tipo de slide, escreva o texto e clique em [[slide.addToService]].\n- Clique em [[proj.open]] para abrir a projeção.\n- Escolha um slide e clique em [[live.take]].', 'começar criar iniciar novo primeira vez passos usar'],
  activation: ['Por que não consigo projetar?', 'Uma instalação nova só projeta depois de ativada. Você pode preparar tudo enquanto espera.\n- Na faixa do topo, clique em [[act.ask]] e preencha os dados.\n- Quando o pedido for aceito, o app se ativa sozinho em poucos minutos. Para não esperar, clique em [[act.check]].\nVocê só precisa de internet para ativar. Se já está ativado, veja "O projetor não mostra nada".', 'ativar ativação licença pedido bloqueado aceito chave registro'],
  modes: ['Qual é a diferença entre Voluntário e Operador?', '[[mode.volunteer]] mostra só o essencial para conduzir: anterior, avançar e tela preta. [[mode.operator]] mostra tudo, incluindo a edição.\nA troca fica no fim da barra lateral. Não é uma senha: qualquer pessoa pode trocar.', 'modo simples menus sumiram faltam botões esconder permissões'],
  program: ['Posso importar a programação em PDF ou Word?', '- Em [[nav.services]], clique em [[prog.open]].\n- Escolha um PDF, um Word (.docx) ou um arquivo de texto, ou cole o texto.\n- Confira o que foi reconhecido e crie.\nUm documento digitalizado é só uma imagem: nesse caso, cole o texto.', 'importar arquivo documento docx ordem escala boletim'],
  reuse: ['Como reutilizo um culto que já fiz?', 'Em [[nav.services]], passe o mouse sobre ele na lista e clique no ícone [[svc.duplicate]]. Você fica com uma cópia para alterar, e o original não muda.', 'duplicar copiar repetir semana passada modelo'],
  lyrics: ['Como adiciono a letra de uma música?', '- Abra o culto e clique em [[panel.label]], aba [[slide.add]].\n- Escreva o nome e cole a letra, com uma linha em branco entre as estrofes. Cada estrofe fica em um slide.\n- Marque [[slide.saveToLibrary]] se quiser usar de novo.\n- Clique em [[slide.addToService]].', 'louvor canção cântico hino colocar inserir escrever estrofe refrão colar'],
  songs: ['Como uso uma música que já está na biblioteca?', '- Com o culto aberto, vá em [[nav.library]] e escolha a música.\n- Escolha o arranjo e as linhas por slide.\n- Clique em [[song.insert]].\nO arranjo é a ordem em que se canta: você pode repetir o refrão quantas vezes quiser.', 'louvor canção salva arranjo refrão repetir pesquisar procurar'],
  importSongs: ['Como importo muitas músicas de uma vez?', '- Em [[nav.library]], clique em [[song.import]].\n- Escolha arquivos, uma pasta ou um ZIP. São aceitos OpenLyrics (.xml) e texto (.txt).\n- Marque as que quer e importe. Dá para desfazer a última importação.\nImporte só letras que você tem o direito de usar.', 'louvores openlp holyrics lote zip pasta txt xml arquivos trazer'],
  verse: ['Como coloco um versículo no culto?', '- Com o culto aberto, vá em [[nav.bible]].\n- Digite a referência, por exemplo João 3:16, ou palavras do versículo.\n- Clique em [[bible.addToService]].', 'bíblia passagem texto bíblico capítulo referência escritura'],
  quickBible: ['Como mostro um versículo de improviso?', 'Clique em [[qb.nav]] na barra lateral, digite a referência e aperte Enter. O versículo aparece por cima do programa, que fica onde estava.\nCom as setas ↓ e ↑ você muda de versículo. Esc fecha a janela, e outro Esc volta ao culto.', 'bíblia rápida pastor pregação hora repente avulso extra'],
  bibles: ['Como instalo outra tradução da Bíblia?', 'Em [[nav.bible]], abra as traduções instaladas e clique em [[bible.import]]. Escolha um arquivo .json do Beamly ou Zefania .xml e confirme a licença.\nMuitas traduções têm direitos autorais: use só as que você tem direito de usar.', 'versão almeida nvi ara arc tradução arquivo'],
  background: ['Como mudo o fundo dos slides?', '- Com o culto aberto, clique em [[bg.title]].\n- Escolha onde aplicar: só neste slide ou no culto todo.\n- Escolha uma imagem ou um vídeo seu, ou um dos [[px.tab]].\nTambém dá para arrastar uma imagem para cima do culto. Baixar fundos novos precisa de internet; os que você já salvou não.', 'imagem vídeo foto papel parede natureza pexels animado movimento'],
  theme: ['Como mudo a fonte e as cores?', 'Edite um slide e escolha um [[theme.label]]: a fonte e as cores vêm com ele. Para ficar tudo igual, clique em [[theme.applyAll]].', 'letra tamanho cor aspecto estilo design aparência aumentar'],
  logo: ['Como coloco o logo da igreja?', 'Em [[nav.profile]], clique em [[profile.addLogo]]. Ele aparece na projeção quando não há nada na tela. Se quiser, marque a opção para mostrar também em um canto dos slides.', 'logotipo marca imagem símbolo nome'],
  order: ['Como mudo a ordem dos slides?', 'Arraste o slide para o novo lugar na lista. Se você organizou por momentos, use as setas na aba [[flow.tab]] do painel.', 'reordenar mover trocar posição sequência arrastar organizar'],
  fix: ['Como corrijo um erro durante o culto?', '- Clique no lápis do slide e corrija o texto. Ele é salvo sozinho.\n- O público continua vendo o texto antigo. Clique em [[live.take]] para atualizar.', 'editar arrumar letra errada alterar texto durante atualizar'],
  projector: ['Como ligo o projetor ou a TV?', '- Conecte o cabo. No Windows, aperte Windows + P e escolha Estender. No Mac, desligue o espelhamento nos ajustes de telas.\n- Em [[nav.devices]], escolha [[screens.role.public]] nessa tela.\n- Clique em [[proj.open]].\nUse [[screens.identify]] para saber qual é qual.', 'hdmi televisão segundo monitor cabo ligar projeção datashow telão'],
  noImage: ['O projetor não mostra nada. O que faço?', '- Veja se [[proj.open]] já mudou para [[proj.close]]. Se não, clique nele.\n- Veja se a tela preta está ligada: nesse caso o botão diz [[live.unblank]].\n- Escolha um slide e clique em [[live.take]].\n- Em [[nav.devices]], confirme que o projetor está como [[screens.role.public]].\n- Se ele não aparece na lista, confira o cabo e se o computador está em Estender.', 'preto vazio sem imagem não aparece não funciona apagado projeção tv sinal'],
  wrongScreen: ['A projeção abriu na tela errada.', 'Aperte Esc na janela da projeção para fechar. Em [[nav.devices]], use [[screens.identify]] para ver qual é cada tela, coloque a do projetor em [[screens.role.public]] e a sua em [[screens.role.off]].', 'monitor trocado cobriu meu computador fechar trocar'],
  preview: ['Qual é a diferença entre Prévia e Ao vivo?', '[[live.preview]] é só para você: mostra o que você escolheu. [[live.live]] é o que o público está vendo. Clicar em um slide leva ele para a Prévia, e só vai para a tela com [[live.take]].\nSe preferir enviar direto ao clicar, marque [[live.direct]].', 'verde vermelho enviar mostrar selecionar no ar direto'],
  black: ['Como escondo o que está na tela?', 'Clique em [[live.blank]] para apagar por um instante e em [[live.unblank]] para voltar ao mesmo ponto. [[live.stop]] tira o slide do ar e deixa o logo, se você tiver um.', 'tela preta limpar parar apagar tirar esconder ocultar'],
  cut: ['O texto aparece cortado nas bordas.', 'Alguns projetores cortam a imagem. Em [[nav.settings]], aumente a [[set.margin]] até o texto caber. Dá para fazer isso com a projeção aberta.', 'margem borda fora zoom corta overscan lados'],
  long: ['O texto não cabe no slide.', 'Quando ele é longo demais, aparece um aviso embaixo da Prévia. Divida em dois slides. Nas músicas da biblioteca, escolha menos linhas por slide ao adicionar.', 'comprido grande dividir linhas pequeno letra tamanho'],
  timer: ['Como mostro uma contagem regressiva?', '- Abra o painel e a aba [[tm.tab]].\n- Crie um com a duração e inicie.\n- Clique em [[tm.project]] se o público deve ver.', 'cronômetro relógio tempo minutos contador pregação início'],
  keys: ['Quais atalhos de teclado existem?', 'Espaço ou → avança, ← volta, Enter mostra na tela e B deixa a tela preta. Você pode ver e mudar todos em [[nav.settings]], em [[shortcuts.title]].\nEles não funcionam enquanto você digita em um campo de texto.', 'teclas comando passador clicker personalizar espaço enter'],
  phone: ['Como controlo os slides pelo celular?', '- Em [[nav.devices]], ligue [[remote.enable]].\n- Leia o QR code com a câmera do celular.\nNão precisa instalar nada. O celular e o computador têm que estar no mesmo Wi-Fi, mesmo que ele não tenha internet.', 'remoto controlar telefone qr android iphone controle distância'],
  phoneFail: ['O celular não conecta. O que faço?', '- Confirme que os dois estão no mesmo Wi-Fi. Redes de convidados costumam impedir a conexão.\n- Se o computador perguntar se o Beamly pode receber conexões, permita.\n- O código dura 2 minutos: gere outro em [[remote.refresh]].\n- Em [[nav.devices]], abra [[remote.diag]] e verifique a conexão.', 'qr não funciona não abre erro firewall rede wifi sem conexão código expirado telefone'],
  stage: ['Como mostro a letra para os músicos ou para o pastor?', 'Com outro monitor ligado ao computador: em [[nav.devices]], escolha [[screens.role.band]] ou [[screens.role.pastor]] nesse monitor.\nCom um tablet: ligue o controle pela rede e leia o código em [[stage.pairTitle]].\nEssas telas só mostram. As cifras que você escrever na letra só aparecem para os músicos.', 'palco retorno banda cifra acordes tablet monitor orador próximo'],
  message: ['Como envio um recado para o palco sem o público ver?', 'Com o culto aberto, abra [[stage.msgTitle]], embaixo das telas, escreva e envie. Só aparece nos monitores de palco.', 'mensagem aviso banda pastor silenciosa recado'],
  outline: ['O pastor pode ver o esboço dele?', 'Sim. Em [[nav.devices]], escreva em [[outline.title]] e escolha [[screens.role.pastor]] na tela dele. Separe as páginas com uma linha em branco. O público nunca vê.', 'notas sermão pregação anotações orador texto páginas'],
  offline: ['Funciona sem internet?', 'Sim. Depois de ativado, o culto, as letras, a Bíblia, os fundos salvos e o controle pelo celular funcionam sem internet.\nVocê só precisa dela para ativar, baixar fundos novos e obter novas versões.', 'rede wifi conexão cair desligada online'],
  locked: ['Por que não consigo apagar nem mudar configurações?', 'O [[safe.off]] está ligado. Ele se liga sozinho enquanto há algo na tela, para evitar acidentes.\nClique em [[live.stop]] e, se você ligou à mão, desligue na barra lateral.', 'bloqueado cadeado modo seguro excluir cinza desativado'],
  crash: ['E se o computador desligar no meio do culto?', 'Abra o Beamly de novo. Ele mostra o que estava no ar e pergunta se você quer retomar. A tela fica preta até você decidir, e nada do que foi salvo se perde.', 'fechou travou falhou recuperar reiniciar luz energia retomar'],
  data: ['Onde ficam os meus dados? Como faço uma cópia?', 'Tudo fica neste computador, na [[set.data]] indicada em [[nav.settings]]. Para fazer uma cópia de segurança, feche o Beamly e copie essa pasta para um pen drive ou HD externo.', 'backup salvar cópia segurança pasta privacidade trocar computador'],
  update: ['Como atualizo o Beamly?', 'Quando houver uma versão nova, aparece uma janela de aviso: clique no botão para atualizar. Também pode baixá-la em beamly.live e instalar por cima. A sua versão está em [[nav.settings]]. Os cultos, as letras e as configurações continuam.', 'versão nova atualização instalar baixar'],
  language: ['Como mudo o idioma?', 'Em [[nav.settings]], escolha em [[set.language]]. Há português do Brasil e de Portugal, inglês e espanhol.', 'língua português inglês espanhol brasil traduzir'],
};

const en: Texts = {
  first: ['How do I prepare my first service?', '- In [[nav.services]], click [[svc.new]] and give it a name.\n- In [[slide.add]], pick the kind of slide, type the text and click [[slide.addToService]].\n- Click [[proj.open]] to open the projection.\n- Pick a slide and click [[live.take]].', 'start begin create new first time steps use'],
  activation: ['Why can’t I show anything on the screen?', 'A new installation can only project once it is activated. You can prepare everything while you wait.\n- In the bar at the top, click [[act.ask]] and fill in the form.\n- Once the request is accepted, the app activates itself within a few minutes. To avoid waiting, click [[act.check]].\nYou only need the internet to activate. If it is already active, see "The projector shows nothing".', 'activate activation licence license request blocked accepted key register project'],
  modes: ['What is the difference between Volunteer and Operator?', '[[mode.volunteer]] shows only what is needed to run the screen: previous, next and blank. [[mode.operator]] shows everything, including editing.\nSwitch at the bottom of the sidebar. It is not a password: anyone can change it.', 'mode simple menus missing buttons hidden permissions'],
  program: ['Can I import the programme from PDF or Word?', '- In [[nav.services]], click [[prog.open]].\n- Choose a PDF, Word (.docx) or text file, or paste the text.\n- Check what was recognised and create it.\nA scanned document is only a picture: paste the text instead.', 'import program file document docx order schedule bulletin'],
  reuse: ['How do I reuse one I already made?', 'In [[nav.services]], hover over it in the list and click the [[svc.duplicate]] icon. You get a copy to change, and the original stays the same.', 'duplicate copy repeat last week template service'],
  lyrics: ['How do I add song lyrics?', '- Open the service and click [[panel.label]], then the [[slide.add]] tab.\n- Type the name and paste the lyrics, with a blank line between verses. Each verse becomes a slide.\n- Tick [[slide.saveToLibrary]] to use it again.\n- Click [[slide.addToService]].', 'hymn insert write verse chorus paste words'],
  songs: ['How do I use a song from the library?', '- With the service open, go to [[nav.library]] and pick the song.\n- Choose the arrangement and the lines per slide.\n- Click [[song.insert]].\nThe arrangement is the order you sing in: repeat the chorus as often as you like.', 'saved arrangement chorus repeat search find'],
  importSongs: ['How do I import many songs at once?', '- In [[nav.library]], click [[song.import]].\n- Choose files, a folder or a ZIP. OpenLyrics (.xml) and text (.txt) are accepted.\n- Tick the ones you want and import. You can undo the last import.\nOnly import lyrics you have the right to use.', 'openlp batch zip folder txt xml files bring'],
  verse: ['How do I add a Bible verse?', '- With the service open, go to [[nav.bible]].\n- Type the reference, for example John 3:16, or words from the verse.\n- Click [[bible.addToService]].', 'passage scripture chapter reference text'],
  quickBible: ['How do I show a verse on the spot?', 'Click [[qb.nav]] in the sidebar, type the reference and press Enter. The verse appears on top of the programme, which stays where it was.\nThe ↓ and ↑ arrows change verse. Esc closes the window, and another Esc goes back.', 'bible quick pastor sermon sudden extra unplanned'],
  bibles: ['How do I install another Bible translation?', 'In [[nav.bible]], open the installed translations and click [[bible.import]]. Choose a Beamly .json or Zefania .xml file and confirm the licence.\nMany translations are copyrighted: only use those you have the right to use.', 'version kjv niv esv translation file'],
  background: ['How do I change the slide background?', '- With the service open, click [[bg.title]].\n- Choose where to apply it: this slide only or everything.\n- Pick your own image or video, or one from [[px.tab]].\nYou can also drag an image onto the page. Downloading new backgrounds needs the internet; the ones you saved do not.', 'image video photo picture wallpaper nature pexels motion'],
  theme: ['How do I change the font and colours?', 'Edit a slide and choose a [[theme.label]]: the font and colours come with it. To make everything match, click [[theme.applyAll]].', 'size color look style design appearance bigger text'],
  logo: ['How do I add our logo?', 'In [[nav.profile]], click [[profile.addLogo]]. It shows on the projection when nothing else is on screen. You can also tick the option to show it in a corner of the slides.', 'church brand image symbol name'],
  order: ['How do I change the order of the slides?', 'Drag the slide to its new place in the list. If you organised by moments, use the arrows in the [[flow.tab]] tab of the panel.', 'reorder move swap position sequence drag organise'],
  fix: ['How do I fix a mistake while we are live?', '- Click the pencil on the slide and correct the text. It saves by itself.\n- The audience still sees the old text. Click [[live.take]] to update it.', 'edit typo wrong lyrics change text during update service'],
  projector: ['How do I connect the projector or TV?', '- Plug in the cable. On Windows, press Windows + P and choose Extend. On a Mac, turn off mirroring in the display settings.\n- In [[nav.devices]], choose [[screens.role.public]] for that screen.\n- Click [[proj.open]].\nUse [[screens.identify]] to tell them apart.', 'hdmi television second monitor cable plug projection'],
  noImage: ['The projector shows nothing. What do I do?', '- Check that [[proj.open]] has changed to [[proj.close]]. If not, click it.\n- Check whether the screen is blanked: the button then says [[live.unblank]].\n- Pick a slide and click [[live.take]].\n- In [[nav.devices]], make sure the projector is set to [[screens.role.public]].\n- If it is not in the list, check the cable and that the computer is set to Extend.', 'black empty no image not showing not working projection tv signal'],
  wrongScreen: ['The projection opened on the wrong screen.', 'Press Esc on the projection window to close it. In [[nav.devices]], use [[screens.identify]] to see which is which, set the projector to [[screens.role.public]] and yours to [[screens.role.off]].', 'monitor swapped covered my computer close switch'],
  preview: ['What is the difference between Preview and Live?', '[[live.preview]] is only for you: it shows what you picked. [[live.live]] is what the audience sees. Clicking a slide takes it to Preview, and it only goes to the screen with [[live.take]].\nTo send it as soon as you click, tick [[live.direct]].', 'green red send show select on air direct'],
  black: ['How do I hide what is on the screen?', 'Click [[live.blank]] to hide it for a moment and [[live.unblank]] to come back to the same place. [[live.stop]] takes the slide off air and leaves your logo, if you have one.', 'black clear stop remove hide off'],
  cut: ['The text is cut off at the edges.', 'Some projectors crop the picture. In [[nav.settings]], raise the [[set.margin]] until the text fits. You can do it with the projection open.', 'margin border outside zoom crop overscan sides'],
  long: ['The text does not fit on the slide.', 'When it is too long, a warning appears below the Preview. Split it into two slides. For library songs, choose fewer lines per slide when adding them.', 'big split lines small size'],
  timer: ['How do I show a countdown?', '- Open the panel and the [[tm.tab]] tab.\n- Create one with its duration and start it.\n- Click [[tm.project]] if the audience should see it.', 'timer stopwatch clock time minutes counter start'],
  keys: ['Which keyboard shortcuts are there?', 'Space or → goes forward, ← goes back, Enter shows on screen and B blanks it. See and change them all in [[nav.settings]], under [[shortcuts.title]].\nThey do not work while you are typing in a text field.', 'keys clicker presenter customise space enter hotkeys'],
  phone: ['How do I control the slides from my phone?', '- In [[nav.devices]], turn on [[remote.enable]].\n- Scan the QR code with the phone camera.\nThere is nothing to install. The phone and the computer must be on the same Wi-Fi, even if it has no internet.', 'remote mobile qr android iphone distance'],
  phoneFail: ['My phone won’t connect. What do I do?', '- Make sure both are on the same Wi-Fi. Guest networks often block the connection.\n- If the computer asks whether Beamly may accept connections, allow it.\n- The code lasts 2 minutes: get another with [[remote.refresh]].\n- In [[nav.devices]], open [[remote.diag]] and check the connection.', 'qr not working does not open error firewall network wifi offline expired code mobile'],
  stage: ['How do I show the lyrics to the band or the speaker?', 'With another monitor on this computer: in [[nav.devices]], choose [[screens.role.band]] or [[screens.role.pastor]] for it.\nWith a tablet: turn on network control and scan the code under [[stage.pairTitle]].\nThese screens only display. Chords you write in the lyrics are shown to the musicians only.', 'stage monitor musicians chords tablet pastor next confidence'],
  message: ['How do I send a note to the stage without the audience seeing it?', 'With the service open, open [[stage.msgTitle]] below the screens, type it and send. It only appears on the stage monitors.', 'message band pastor silent notice'],
  outline: ['Can the speaker see their outline?', 'Yes. In [[nav.devices]], write it in [[outline.title]] and choose [[screens.role.pastor]] for their screen. Separate pages with a blank line. The audience never sees it.', 'notes sermon pastor text pages'],
  offline: ['Does it work without the internet?', 'Yes. Once activated, your slides, lyrics, Bible, saved backgrounds and phone control all work offline.\nYou only need the internet to activate, download new backgrounds and get new versions.', 'network wifi connection drop online'],
  locked: ['Why can’t I delete things or change settings?', '[[safe.off]] is on. It turns on by itself while something is on screen, to avoid accidents.\nClick [[live.stop]] and, if you turned it on yourself, turn it off in the sidebar.', 'blocked padlock safe mode remove grey disabled'],
  crash: ['What if the computer shuts down halfway through?', 'Open Beamly again. It shows what was on air and asks whether to resume. The screen stays black until you decide, and nothing you saved is lost.', 'closed froze failed recover restart power resume crash'],
  data: ['Where is my data? How do I back it up?', 'Everything stays on this computer, in the [[set.data]] shown in [[nav.settings]]. To back it up, close Beamly and copy that folder to a USB stick or external drive.', 'backup save copy folder privacy move new computer'],
  update: ['How do I update Beamly?', 'See your version in [[nav.settings]]. Download the latest one from beamly.live, close the app and install over it. Your slides, lyrics and settings are kept.', 'version new upgrade install download'],
  language: ['How do I change the language?', 'In [[nav.settings]], choose it under [[set.language]]. Portuguese (Portugal and Brazil), English and Spanish are available.', 'portuguese english spanish translate'],
};

const es: Texts = {
  first: ['¿Cómo preparo el primer culto?', '- En [[nav.services]], haga clic en [[svc.new]] y póngale un nombre.\n- En [[slide.add]], elija el tipo de diapositiva, escriba el texto y haga clic en [[slide.addToService]].\n- Haga clic en [[proj.open]] para abrir la proyección.\n- Elija una diapositiva y haga clic en [[live.take]].', 'empezar crear iniciar nuevo primera vez pasos usar'],
  activation: ['¿Por qué no puedo proyectar?', 'Una instalación nueva solo proyecta después de activarla. Puede preparar todo mientras espera.\n- En la barra superior, haga clic en [[act.ask]] y rellene los datos.\n- Cuando se acepte la solicitud, la app se activa sola en pocos minutos. Para no esperar, haga clic en [[act.check]].\nSolo necesita internet para activar. Si ya está activada, vea "El proyector no muestra nada".', 'activar activación licencia solicitud bloqueado aceptada clave registro'],
  modes: ['¿Qué diferencia hay entre Voluntario y Operador?', '[[mode.volunteer]] muestra solo lo esencial para conducir: anterior, avanzar y pantalla negra. [[mode.operator]] muestra todo, incluida la edición.\nSe cambia al final de la barra lateral. No es una contraseña: cualquiera puede cambiarlo.', 'modo sencillo menús desaparecieron faltan botones ocultar permisos'],
  program: ['¿Puedo importar el programa en PDF o Word?', '- En [[nav.services]], haga clic en [[prog.open]].\n- Elija un PDF, un Word (.docx) o un archivo de texto, o pegue el texto.\n- Revise lo que se reconoció y créelo.\nUn documento escaneado es solo una imagen: en ese caso, pegue el texto.', 'importar archivo documento docx orden boletín'],
  reuse: ['¿Cómo reutilizo un culto que ya hice?', 'En [[nav.services]], pase el ratón por encima en la lista y haga clic en el icono [[svc.duplicate]]. Tendrá una copia para cambiar, y el original queda igual.', 'duplicar copiar repetir semana pasada plantilla'],
  lyrics: ['¿Cómo añado la letra de una canción?', '- Abra el culto y haga clic en [[panel.label]], pestaña [[slide.add]].\n- Escriba el nombre y pegue la letra, con una línea en blanco entre estrofas. Cada estrofa queda en una diapositiva.\n- Marque [[slide.saveToLibrary]] si quiere volver a usarla.\n- Haga clic en [[slide.addToService]].', 'alabanza himno poner insertar escribir estrofa coro pegar'],
  songs: ['¿Cómo uso una canción de la biblioteca?', '- Con el culto abierto, vaya a [[nav.library]] y elija la canción.\n- Elija el arreglo y las líneas por diapositiva.\n- Haga clic en [[song.insert]].\nEl arreglo es el orden en que se canta: puede repetir el coro las veces que quiera.', 'alabanza guardada arreglo coro repetir buscar'],
  importSongs: ['¿Cómo importo muchas canciones a la vez?', '- En [[nav.library]], haga clic en [[song.import]].\n- Elija archivos, una carpeta o un ZIP. Se aceptan OpenLyrics (.xml) y texto (.txt).\n- Marque las que quiera e importe. Puede deshacer la última importación.\nImporte solo letras que tenga derecho a usar.', 'alabanzas openlp lote zip carpeta txt xml archivos traer'],
  verse: ['¿Cómo pongo un versículo en el culto?', '- Con el culto abierto, vaya a [[nav.bible]].\n- Escriba la referencia, por ejemplo Juan 3:16, o palabras del versículo.\n- Haga clic en [[bible.addToService]].', 'biblia pasaje texto bíblico capítulo referencia escritura'],
  quickBible: ['¿Cómo muestro un versículo improvisado?', 'Haga clic en [[qb.nav]] en la barra lateral, escriba la referencia y pulse Intro. El versículo aparece encima del programa, que se queda donde estaba.\nCon las flechas ↓ y ↑ cambia de versículo. Esc cierra la ventana, y otro Esc vuelve al culto.', 'biblia rápida pastor predicación momento repente extra'],
  bibles: ['¿Cómo instalo otra traducción de la Biblia?', 'En [[nav.bible]], abra las traducciones instaladas y haga clic en [[bible.import]]. Elija un archivo .json de Beamly o Zefania .xml y confirme la licencia.\nMuchas traducciones tienen derechos de autor: use solo las que tenga derecho a usar.', 'versión reina valera nvi traducción archivo'],
  background: ['¿Cómo cambio el fondo de las diapositivas?', '- Con el culto abierto, haga clic en [[bg.title]].\n- Elija dónde aplicarlo: solo en esta diapositiva o en todo el culto.\n- Elija una imagen o un vídeo suyo, o uno de [[px.tab]].\nTambién puede arrastrar una imagen encima. Descargar fondos nuevos necesita internet; los que ya guardó no.', 'imagen vídeo foto naturaleza pexels animado movimiento'],
  theme: ['¿Cómo cambio la fuente y los colores?', 'Edite una diapositiva y elija un [[theme.label]]: la fuente y los colores vienen con él. Para que todo quede igual, haga clic en [[theme.applyAll]].', 'letra tamaño color aspecto estilo diseño apariencia aumentar'],
  logo: ['¿Cómo pongo el logotipo de la iglesia?', 'En [[nav.profile]], haga clic en [[profile.addLogo]]. Aparece en la proyección cuando no hay nada en pantalla. Si quiere, marque la opción para mostrarlo también en una esquina de las diapositivas.', 'logo marca imagen símbolo nombre'],
  order: ['¿Cómo cambio el orden de las diapositivas?', 'Arrastre la diapositiva a su nuevo lugar en la lista. Si organizó por momentos, use las flechas de la pestaña [[flow.tab]] del panel.', 'reordenar mover cambiar posición secuencia arrastrar organizar'],
  fix: ['¿Cómo corrijo un error durante el culto?', '- Haga clic en el lápiz de la diapositiva y corrija el texto. Se guarda solo.\n- El público sigue viendo el texto antiguo. Haga clic en [[live.take]] para actualizarlo.', 'editar errata letra equivocada cambiar texto actualizar'],
  projector: ['¿Cómo conecto el proyector o la televisión?', '- Conecte el cable. En Windows, pulse Windows + P y elija Extender. En Mac, desactive la duplicación en los ajustes de pantallas.\n- En [[nav.devices]], elija [[screens.role.public]] en esa pantalla.\n- Haga clic en [[proj.open]].\nUse [[screens.identify]] para saber cuál es cuál.', 'hdmi tv segundo monitor cable conectar proyección'],
  noImage: ['El proyector no muestra nada. ¿Qué hago?', '- Vea si [[proj.open]] ya cambió a [[proj.close]]. Si no, haga clic en él.\n- Vea si la pantalla negra está activada: en ese caso el botón dice [[live.unblank]].\n- Elija una diapositiva y haga clic en [[live.take]].\n- En [[nav.devices]], confirme que el proyector está como [[screens.role.public]].\n- Si no aparece en la lista, revise el cable y que el equipo esté en Extender.', 'negro vacío sin imagen no aparece no funciona apagado proyección tv señal'],
  wrongScreen: ['La proyección se abrió en la pantalla equivocada.', 'Pulse Esc en la ventana de la proyección para cerrarla. En [[nav.devices]], use [[screens.identify]] para ver cuál es cada pantalla, ponga la del proyector en [[screens.role.public]] y la suya en [[screens.role.off]].', 'monitor cambiado tapó cubierto mi ordenador cerrar'],
  preview: ['¿Qué diferencia hay entre Vista previa y En vivo?', '[[live.preview]] es solo para usted: muestra lo que eligió. [[live.live]] es lo que ve el público. Al hacer clic en una diapositiva va a la vista previa, y solo sale en pantalla con [[live.take]].\nSi prefiere enviarla al hacer clic, marque [[live.direct]].', 'verde rojo enviar mostrar seleccionar al aire directo'],
  black: ['¿Cómo oculto lo que está en pantalla?', 'Haga clic en [[live.blank]] para apagar un instante y en [[live.unblank]] para volver al mismo punto. [[live.stop]] quita la diapositiva y deja el logotipo, si tiene uno.', 'pantalla negra limpiar parar apagar quitar esconder'],
  cut: ['El texto aparece cortado en los bordes.', 'Algunos proyectores recortan la imagen. En [[nav.settings]], aumente el [[set.margin]] hasta que quepa el texto. Puede hacerlo con la proyección abierta.', 'margen borde fuera zoom corta overscan lados'],
  long: ['El texto no cabe en la diapositiva.', 'Cuando es demasiado largo, aparece un aviso debajo de la vista previa. Divídalo en dos diapositivas. En las canciones de la biblioteca, elija menos líneas por diapositiva al añadirlas.', 'grande dividir líneas pequeño letra tamaño'],
  timer: ['¿Cómo muestro una cuenta atrás?', '- Abra el panel y la pestaña [[tm.tab]].\n- Cree uno con la duración e inícielo.\n- Haga clic en [[tm.project]] si el público debe verla.', 'cronómetro reloj tiempo minutos contador inicio regresiva'],
  keys: ['¿Qué atajos de teclado hay?', 'Espacio o → avanza, ← retrocede, Intro muestra en pantalla y B la pone en negro. Puede verlos y cambiarlos en [[nav.settings]], en [[shortcuts.title]].\nNo funcionan mientras escribe en un campo de texto.', 'teclas mando pasador clicker personalizar espacio enter'],
  phone: ['¿Cómo controlo las diapositivas con el móvil?', '- En [[nav.devices]], active [[remote.enable]].\n- Escanee el código QR con la cámara del móvil.\nNo hay que instalar nada. El móvil y el equipo deben estar en la misma Wi-Fi, aunque no tenga internet.', 'remoto celular teléfono qr android iphone mando distancia'],
  phoneFail: ['El móvil no se conecta. ¿Qué hago?', '- Confirme que los dos están en la misma Wi-Fi. Las redes de invitados suelen impedir la conexión.\n- Si el equipo pregunta si Beamly puede recibir conexiones, permítalo.\n- El código dura 2 minutos: genere otro en [[remote.refresh]].\n- En [[nav.devices]], abra [[remote.diag]] y compruebe la conexión.', 'qr no funciona no abre error firewall red wifi sin conexión código caducado celular teléfono'],
  stage: ['¿Cómo muestro la letra a los músicos o al pastor?', 'Con otro monitor conectado al equipo: en [[nav.devices]], elija [[screens.role.band]] o [[screens.role.pastor]] en ese monitor.\nCon una tableta: active el control por la red y escanee el código en [[stage.pairTitle]].\nEstas pantallas solo muestran. Los acordes que escriba en la letra solo los ven los músicos.', 'escenario banda acordes cifrado tableta monitor orador siguiente'],
  message: ['¿Cómo envío un aviso al escenario sin que lo vea el público?', 'Con el culto abierto, abra [[stage.msgTitle]], debajo de las pantallas, escriba y envíe. Solo aparece en los monitores de escenario.', 'mensaje banda pastor silencioso recado'],
  outline: ['¿El pastor puede ver su bosquejo?', 'Sí. En [[nav.devices]], escríbalo en [[outline.title]] y elija [[screens.role.pastor]] en su pantalla. Separe las páginas con una línea en blanco. El público nunca lo ve.', 'notas sermón predicación apuntes orador texto páginas'],
  offline: ['¿Funciona sin internet?', 'Sí. Una vez activado, el culto, las letras, la Biblia, los fondos guardados y el control desde el móvil funcionan sin internet.\nSolo la necesita para activar, descargar fondos nuevos y obtener nuevas versiones.', 'red wifi conexión caída desconectado online'],
  locked: ['¿Por qué no puedo borrar ni cambiar ajustes?', 'El [[safe.off]] está activado. Se activa solo mientras hay algo en pantalla, para evitar accidentes.\nHaga clic en [[live.stop]] y, si lo activó a mano, desactívelo en la barra lateral.', 'bloqueado candado modo seguro eliminar gris desactivado'],
  crash: ['¿Y si el equipo se apaga a mitad del culto?', 'Abra Beamly otra vez. Muestra lo que estaba en pantalla y pregunta si quiere reanudar. La pantalla queda en negro hasta que decida, y no se pierde nada de lo guardado.', 'cerró bloqueó falló recuperar reiniciar luz energía reanudar'],
  data: ['¿Dónde están mis datos? ¿Cómo hago una copia?', 'Todo queda en este equipo, en la [[set.data]] indicada en [[nav.settings]]. Para hacer una copia de seguridad, cierre Beamly y copie esa carpeta a una memoria USB o un disco externo.', 'backup guardar copia seguridad carpeta privacidad cambiar ordenador'],
  update: ['¿Cómo actualizo Beamly?', 'Vea su versión en [[nav.settings]]. Descargue la más reciente en beamly.live, cierre la app e instálela encima. Los cultos, las letras y los ajustes se conservan.', 'versión nueva actualización instalar descargar'],
  language: ['¿Cómo cambio el idioma?', 'En [[nav.settings]], elíjalo en [[set.language]]. Hay portugués de Portugal y de Brasil, inglés y español.', 'lengua portugués inglés español traducir'],
};

const TEXTS: Record<Locale, Texts> = { 'pt-PT': ptPT, 'pt-BR': ptBR, en, es };

export interface HelpArticle {
  id: string;
  topic: HelpTopic;
  view: HelpView | null;
  question: string;
  /** linhas; as que começam por "- " são passos; **nome** marca botões e separadores */
  answer: string;
  keywords: string;
}

/** Os artigos no idioma e no vocabulário certos. Sem Bíblia (modo evento), os dela não aparecem. */
export function helpArticles(locale: Locale, audience: Audience = 'church', bible = true): HelpArticle[] {
  const say = (s: string) => {
    const full = s.replace(/\[\[([\w.]+)\]\]/g, (_, key: string) => `**${translate(locale, key as MessageKey)}**`);
    return audience === 'event' ? forEvent(full, locale) : full;
  };
  return ARTICLES.filter((a) => bible || !('bible' in a)).map((a) => {
    const [question, answer, keywords] = TEXTS[locale][a.id];
    return { id: a.id, topic: a.topic, view: 'view' in a ? a.view : null, question: say(question), answer: say(answer), keywords: say(keywords) };
  });
}

// ───────────── Pesquisa ─────────────
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);
/** Palavras que não dizem nada sobre a dúvida ("como faço para…"). */
const STOP = new Set(words(`a o as os um uma uns umas de do da dos das e em no na nos nas ao aos por pelo pela para pra com sem que qual quais como onde quando
  porque se eu me meu minha meus minhas seu sua ele ela isto isso este esta esse essa nao faco fazer faz posso pode consigo quero queria preciso tem ter ha ser estar esta esto sao mais muito ja so
  el la los las un unos unas del al y lo mi mis su sus cual donde cuando por hago hacer puedo quiero necesito hay es son mas muy ya solo no
  the an of to in on at for with and or is are it this that my your i do does can could how what which where when why want need have be from not dont cant wont`));

/** Diferem numa letra (trocada, a mais ou a menos) ou em duas seguidas trocadas? */
function almost(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
function match(token: string, word: string): number {
  if (token === word) return 1;
  if (token.length >= 2 && word.startsWith(token)) return 0.85;
  // flexões: "projetores"/"projetor", "ligar"/"ligo"
  let same = 0;
  while (same < token.length && token[same] === word[same]) same++;
  if (same >= 4 && same >= token.length - 3 && same >= word.length - 3) return 0.65;
  return token.length >= 4 && word.length >= 4 && (almost(token, word) || (token.length >= 5 && word.length > token.length && almost(token, word.slice(0, token.length)))) ? 0.5 : 0;
}

export type HelpSearch = (query: string, limit?: number) => HelpArticle[];

/** Prepara a pesquisa uma vez; depois cada tecla custa uma fração de milissegundo. Tolera acentos, erros e frases inteiras. */
export function createHelpSearch(articles: readonly HelpArticle[]): HelpSearch {
  const index = articles.map((a) => ({ a, fields: [[new Set(words(a.question)), 6], [new Set(words(a.keywords)), 5], [new Set(words(a.answer)), 1.5]] as Array<[Set<string>, number]> }));
  return (query, limit = 8) => {
    const all = words(query);
    const useful = all.filter((w) => !STOP.has(w));
    const tokens = useful.length ? useful : all;
    if (!tokens.length) return [];
    const scores = index.map(() => ({ score: 0, matched: 0 }));
    for (const tok of tokens) {
      const best = index.map(({ fields }) => {
        let top = 0;
        for (const [set, weight] of fields) for (const w of set) if (!STOP.has(w) || !useful.length) top = Math.max(top, match(tok, w) * weight);
        return top;
      });
      // uma palavra rara (que está em poucos artigos) pesa mais do que uma comum
      const rarity = Math.log(1 + index.length / (1 + best.filter((b) => b > 0).length));
      best.forEach((b, i) => { if (b > 0) { scores[i]!.score += b * rarity; scores[i]!.matched++; } });
    }
    const ranked = scores.map((s, i) => ({ a: index[i]!.a, score: s.score * (s.matched / tokens.length) })).filter((r) => r.score > 0).sort((x, y) => y.score - x.score);
    const floor = (ranked[0]?.score ?? 0) * 0.25;
    return ranked.filter((r) => r.score >= floor).slice(0, limit).map((r) => r.a);
  };
}
