# Changelog

## 0.17.5 — 2026-12-26

- **Mac:** a app descarregada deixa de aparecer como "danificada". Continua sem assinatura da Apple, por isso o macOS pede "Abrir mesmo assim" na primeira vez.

## 0.17.4 — 2026-12-26

- **Aviso de atualização:** passa a ser uma janela ao centro. Não aparece com conteúdo no ecrã.

## 0.17.3 — 2026-12-26

- Versão sem alterações de funcionalidades, para testar a atualização silenciosa no Windows.

## 0.17.2 — 2026-12-26

- **Bloqueio total:** uma instalação bloqueada mostra apenas o ecrã de bloqueio; o servidor local recusa alterações e comandos. Nada é apagado.
- **Atualização no Windows:** instala sem janelas e volta a abrir sozinha (a partir da atualização seguinte a esta).

## 0.17.1 — 2026-12-26

- Versão sem alterações de funcionalidades, para testar a atualização a partir da app.

## 0.17.0 — 2026-12-26

- **Aviso de atualização:** quando há uma versão nova, aparece uma faixa no topo da app. No Windows, **Atualizar** descarrega o instalador, confirma o ficheiro e abre-o; no Mac, abre o download. Nunca com conteúdo no ecrã.
- **Privacidade:** a política explica a consulta de versões ao beamly.live.

## 0.16.1 — 2026-12-26

- **Bloqueio imediato:** a app confirma o acesso a cada 15 segundos e, se for bloqueada, limpa o ecrã mesmo a meio de um culto.
- **Painel:** ao bloquear, avisa se a versão instalada não obedece.

## 0.16.0 — 2026-12-26

- **Painel:** botão **Bloquear** e **Desbloquear** nas igrejas ativadas e na ficha de cada instalação.
- **App:** uma instalação bloqueada continua a abrir e a preparar cultos, mas não projeta. Um culto em curso nunca é interrompido.
- **Privacidade:** a política explica a confirmação periódica de acesso.

## 0.15.0 — 2026-12-26

- **Visita guiada:** no primeiro acesso de uma instalação nova, sete passos curtos mostram onde está cada coisa. Pode saltar-se e voltar a ver-se pela Ajuda.
- **Ajuda:** o ícone **?** no canto superior direito abre as dúvidas de utilização por tema, com pesquisa enquanto escreve, em quatro idiomas e sem internet.
- **Hora:** a hora atual aparece no canto superior direito.

## 0.14.0 — 2026-12-26

- **Ativação:** uma instalação nova pede a ativação na primeira abertura. Enquanto espera, prepara cultos, letras e Bíblia; projetar fica disponível quando o pedido for aceite. Depois de ativada, funciona sem internet e não volta a bloquear. As instalações já em uso continuam ativas sem pedir nada.
- **Site:** download para Windows e Mac na página inicial, sem conta.
- **Painel:** separador **Pedidos**, com Aceitar e Negar, e aviso por email em cada pedido novo. As igrejas aceites aparecem em **Clientes**.
- **Privacidade:** a política explica os dados do pedido e o estado técnico enviado depois da ativação.

## 0.13.2 — 2026-12-25

### Segurança

- Bíblias, louvores, programas e PDF preparados para isso já não bloqueiam a aplicação.
- Mais limites no emparelhamento, nas ligações dos telemóveis e nos ficheiros descarregados; os fundos importados não podem apontar para a rede interna.
- "Apagar os meus dados" já não é anulado por um envio em curso.
- Site e Supabase: lista de instaladores só para quem tem acesso, limites no formulário, nos registos e nos downloads, confirmação da conta ao abrir um convite.

## 0.13.1 — 2026-12-25

### Segurança

- Um `.docx` preparado para isso já não bloqueia o servidor ao importar o programa.
- Um telemóvel ou ecrã com a sessão expirada ou revogada deixa de comandar e de receber, mesmo com a ligação aberta.
- Sem emparelhar, já não é possível enviar corpos grandes para o servidor; só o envio de multimédia aceita até 60 MB.
- A integração contínua usa a ação do pnpm fixada num commit.

## 0.13.0 — 2026-12-25

- **Importar louvores:** ignora ficheiros que não são letras (licenças, LEIA-ME, áudios do WhatsApp), mostra as primeiras linhas de cada um, não marca o que não parece uma letra e permite **desfazer a última importação**.

## 0.12.1 — 2026-12-25

Sem alterações na aplicação em relação à 0.12.0.

### Corrigido

- Um teste da importação de ZIP dependia do programa `zip`, que o Windows do GitHub não tem; por isso a 0.12.0 falhou na integração contínua.

## 0.12.0 — 2026-12-25
- **Importar louvores:** aceita uma **pasta** ou um **ZIP**, mostra a lista com pesquisa e grava só os escolhidos (até 1000 de cada vez). Ficheiros antigos do Windows são lidos com os acentos certos.

## 0.11.0 — 2026-12-25
- **Estado da instalação (opcional):** com autorização da igreja, a app envia o estado técnico para o Supabase. Desligado por omissão; nunca envia conteúdo dos cultos.
- **Painel de administração:** `beamly.live/entrar.html` e `/admin/`, com visão geral, instalações, alertas, atividade e gestão.

## 0.10.2 — 2026-12-25

- **Textos:** o aviso de que não há ecrã de projeção ligado e a instrução para emparelhar o monitor de palco já indicam a **Central**, em vez do antigo nome "Dispositivos".
- **Documentação:** guião de teste para Windows (`docs/GUIAO-TESTE-WINDOWS.md`).

## 0.10.1 — 2026-12-24

- **Janelas pequenas (portáteis, Windows com escala de 125%):** o painel lateral já não se sobrepõe ao "Ao vivo" nem ao botão da mensagem para o palco; a lista de cultos e a de slides encolhem para lhe dar lugar.

## 0.10.0 — 2026-12-24

- Central: cada monitor aberto mostra uma miniatura ao vivo do que está no ecrã.
- Central: os tablets e computadores emparelhados aparecem na mesma tela, com o estado da ligação e a escolha do que mostram (a escolha fica guardada).

## 0.9.0 — 2026-12-24
- **Central de telas** (antigo Dispositivos): cada monitor mostra o que se escolher — público, pastor, músicos, relógio e contagem, ou desligada. Identificar, ligar e desligar todas; a escolha fica guardada.
- **Esboço da pregação** na tela do pastor, página a página e à parte do que o público vê (no computador, no próprio ecrã por toque ou teclas).
- **Cifras para os músicos:** acordes por cima da letra ou no formato [G] no louvor; aparecem só nas telas dos músicos e do líder de louvor, nunca na projeção.

## 0.8.0 — 2026-12-24
- **Igreja ou evento:** nos primeiros passos (e no perfil) escolhe-se o uso. No modo evento a app fala de eventos, organização e músicas, e esconde a Bíblia e o Sense (podem ligar-se no perfil).
- **Perfil da igreja:** logótipo, nome, cidade, responsável e contactos, guardados neste computador. O nome e o logótipo aparecem no menu; o logótipo fica na projeção quando não há nada no ar e, se quiser, num canto dos slides. A tela preta continua preta.

## 0.7.1 — 2026-12-24
- **Bíblia rápida com o fundo do culto:** o versículo avulso aparece sobre o mesmo fundo e tema do slide que está no ar, em vez de fundo preto.
- **Procurar o versículo pelas palavras:** na Bíblia rápida e no Sense, escreva um trecho ("Deus amou o mundo") e aparecem as passagens, procuradas em todas as traduções instaladas.
- **Enter age no Sense:** mostra a passagem destacada (Shift+Enter muda de linha); ↑ ↓ escolhem entre as propostas.

## 0.7.0 — 2026-12-24
- **Vídeos de natureza da Pexels como fundo:** alterne entre **Fotos** e **Vídeos** onde já havia as fotos. O vídeo (MP4 até 1920 de largura, máx. 60 MB) é descarregado e fica disponível sem internet, com o crédito do autor.

## 0.6.1 — 2026-12-24
- **Fundos da Pexels na janela Fundo:** as fotos de natureza aparecem logo ali, por categoria; um clique descarrega a foto e aplica-a (no slide, no momento ou no culto todo). O editor e a janela de novo slide ganham o botão **Fundos de natureza**.
- **Correção:** a prévia (e o projetor) podiam ficar pretos quando o conteúdo chegava logo após o monitor aparecer.
- **Texto longo:** mais espaço em cima e embaixo do texto projetado (10% da altura em vez de 5%).
- **Correção:** um fundo aplicado pela janela **Fundo** com o editor aberto já não é apagado pela edição seguinte.

## 0.6.0 — 2026-12-24
- **Fundos:** botão **Fundo** na barra do culto para escolher a imagem ou o vídeo e aplicar só no slide, no momento ou no culto todo. **Adicionar imagem** envia direto do computador (também no editor), e pode arrastar-se o ficheiro para cima do culto.
- **Modo Voluntário:** o botão grande **Avançar** mostra sempre o que está em **A seguir**; tocar na lista escolhe o que vem a seguir sem mexer no ecrã. A lista mostra os momentos, a coluna de cultos sai (há um seletor quando há vários) e "Mostrar na tela" deixa de ser um botão à parte.
- **Modo Operador:** os monitores cabem em ecrãs de 1280 px; a mensagem para o palco fica recolhida até ser precisa; com apenas o projetor por ligar aparece "Projetor desligado" em vez de "Problemas"; "Enviar" passa a "Mostrar no ecrã".

## 0.5.1 — 2026-12-24
- **Projeção:** o texto ganha um respiro nas bordas, mesmo com a margem de segurança em zero (no tema Noturno colava à esquerda).
- **Recuperação:** o aviso ao reabrir já não diz que a aplicação "fechou inesperadamente" quando foi fechada normalmente com conteúdo no ecrã.

## 0.5.0 — 2026-12-24
- **Importar programação:** na aba Cultos (e no guia inicial), o botão **Importar programação** lê um PDF, Word (.docx), ficheiro de texto ou texto colado e propõe os momentos do culto (tipo, responsável, duração), os louvores, as referências bíblicas, o tema e os avisos. Revê e corrige antes de criar; nada é gravado até **Criar culto**. Os louvores da biblioteca entram com a letra (os outros ficam só com o título, assinalados) e as referências entram com o texto da Bíblia escolhida. As linhas que não foram reconhecidas são mostradas.
- **Só neste computador:** o documento é lido em memória, sem internet nem IA, e não é guardado.
- **Limites:** reconhece por regras (nomes de momentos em português, inglês e espanhol); um PDF digitalizado (imagem) não tem texto, o `.doc` antigo não é suportado e PDFs a duas colunas podem sair baralhados.

## 0.4.2 — 2026-12-24
- **Testes:** o arranque dos testes e2e já não rebenta quando uma janela (o splash) fecha enquanto se procura o Studio, e o teste da Projeção deixa de contar janelas já fechadas. No CI, um teste que falhe é repetido até 2 vezes, com rasto, e aparece como "flaky" em vez de esconder o problema. Sem alterações ao código do app.

## 0.4.1 — 2026-12-24
- **Interface:** todas as abas (Biblioteca, Bíblia, Multimédia, Dispositivos e Configurações) seguem o mesmo padrão: cabeçalho igual, com o título, os separadores e as ações à direita, e o conteúdo em largura total, com os cartões em grelha em vez de colunas estreitas à esquerda. Dispositivos passa a duas colunas equilibradas e os estados vazios ficam centrados.

## 0.4.0 — 2026-12-24
- **Beamly Sense (referências bíblicas):** na Bíblia rápida (⌘B) o botão **Sense** analisa o que foi dito ou escrito («abram em João três dezasseis») e propõe as passagens com confiança alta, média ou baixa, confirmadas na tradução instalada e com pré-visualização. Entende números por extenso (pt-PT e pt-BR), livros numerados («primeira de Coríntios»), intervalos, listas e várias referências por frase; só aceita nomes completos de livros. Só sugere: quem projeta é o operador, com Enter. O que a tradução não tem fica «não existe» e não se pode usar. A transcrição nunca é guardada; o histórico da sessão só tem referências, em memória.
- **Ainda não há voz:** o microfone e o reconhecimento local (offline) ficam para a segunda ronda.

## 0.3.12 — 2026-12-24
- **Configurações:** o ecrã ocupa a largura toda, com o idioma e a margem ao lado da versão e da pasta de dados, e os atalhos de teclado em duas colunas ("Durante o culto" e "Gerais"). Em janelas estreitas as colunas empilham.

## 0.3.11 — 2026-12-23
- **Testes:** o e2e do Esc na janela de projeção espera que a página esteja montada e repete a tecla até a janela fechar; no runner macOS do GitHub, lento e sem foco, a primeira tecla perdia-se. Sem alterações ao código do app.

## 0.3.10 — 2026-12-23
- **CI:** o push no `main` corre só `checks` e `audit`; os e2e, os instaladores e a Release só correm em tags `v*`, para não compilar duas vezes cada versão. Sem alterações ao código do app.

## 0.3.9 — 2026-12-23
- **CI:** os testes e2e fixam o idioma em pt-PT (o runner do GitHub está em inglês e dois testes falhavam por isso). Sem alterações ao código do app.

## 0.3.8 — 2026-12-23
- **Base de dados:** se a abertura falha (base de uma versão futura ou migração que falha), a ligação ao ficheiro é fechada em vez de ficar aberta. No Windows um ficheiro aberto não se apaga nem restaura.
- **CI:** prazo largo nos testes das Bíblias incluídas, que num runner Windows demoram vários segundos.

## 0.3.7 — 2026-12-23
- **CI no Windows:** os testes da base de dados fecham as ligações antes de apagar os ficheiros temporários (EBUSY) e o teste das Bíblias incluídas usa um caminho de ficheiro válido em Windows. Sem alterações ao código do app.

## 0.3.6 — 2026-12-23
- **Windows:** instalador NSIS x64 (`pnpm dist:win`), gerado por cross-build; ainda por validar num Windows real e sem assinatura.
- **CI:** workflow reescrito (tipos, lint e testes em Linux e Windows; e2e e instaladores em macOS e Windows; Release no GitHub nas tags `v*`).
- **Correções:** erros de tipos revelados por uma cópia limpa do repositório; prazos do teste e2e do Palco; `.gitattributes` com fins de linha LF.

## 0.3.5 — 2026-12-23

- Atalhos de teclado personalizáveis (Configurações): várias teclas por ação, conflitos recusados, letras configuráveis para a Pesquisa rápida, a Bíblia rápida e o atalho global de projeção, e repor. As dicas dos botões seguem os atalhos escolhidos.

## 0.3.4 — 2026-12-23

- Cronómetros livres: contagem decrescente e cronómetro (até 8), com iniciar, pausar e repor no Studio e no Remote, pastilhas na barra de controlo, tempos no Palco e contagem em ecrã inteiro no Display. Sobrevivem a reinícios.
- A chave da Pexels pode vir embutida na build (ficheiro local fora do Git).

## 0.3.3 — 2026-12-23

- Fundos de natureza da Pexels em Mídia: 12 categorias fixas, sem pessoas nem objetos (filtro por descrição, não é infalível), com crédito do fotógrafo. Precisa da chave gratuita da Pexels, guardada só neste computador.
- Corrigido o encerramento do servidor local com ligações abertas.

## 0.3.2 — Primeiros passos em largura total — 2026-12-23
### Alterado
- **Primeiros passos** ocupam a largura toda ao lado da barra lateral: três cartões lado a lado e a escolha Voluntário/Operador em duas colunas. A lista de cultos (vazia) fica escondida enquanto não há nenhum culto. Em janelas estreitas os cartões empilham.

## 0.3.1 — Biblioteca musical, Modo Voluntário, Bíblias incluídas e projeção — 2026-12-23
### Novo
- **Biblioteca musical**: louvor com autores, tom, direitos, licença (CCLI) e temas; letra em secções (verso, refrão, ponte…) com **arranjos**; favoritos; histórico de uso por culto; pesquisa sem acentos por título, autor ou letra; deteção de duplicados; inserir no culto pelo arranjo (também no painel do culto e no Quick Find). Importação em lote de **OpenLyrics** e texto simples. Migração de BD v6 (os louvores antigos são convertidos uma vez).
- **Onboard e Modo Voluntário**: guia de primeiros passos, estados vazios com ação, indicador de gravação no editor e um modo simples (programação, ecrã, prévia, Anterior/Seguinte, Mostrar, Ecrã preto). O modo é de complexidade, não uma permissão.
- **Bíblia rápida** (⌘B): projetar versículos avulsos por cima do culto, com faixa "Extra no ar" no Studio e no Remote.
- **Bíblias**: Almeida 1911 e Bíblia Livre (CC BY 4.0) incluídas; importação de Bíblias SQLite (OpenLP) com declaração de direitos.
- **Display**: 5 temas visuais com fontes embutidas.
- **Projeção**: fechar com um clique, ⌥⌘P, Esc ou botão no ecrã de projeção.
- **Interface**: ícones Lucide, barra lateral refeita, produção com o ar em destaque e painel recolhível, textos em português revistos, escala tipográfica.
### Corrigido
- Contagem de slides na lista de cultos ("0 slides").
- Erros de gravação do editor deixaram de ser silenciosos.

## 0.3.0 — Fase 2 (Remote por QR, Ready Check, Safe Mode, Quick Find, Flow, Stage) — 2026-12-23
### Novo
- **Splash** com tempo mínimo de 2,5 s (`BEAMLY_SPLASH_MS`) e acabamento tipográfico da Inter (dígitos tabulares, l com cauda).
- **Motor bíblico offline**: referências ("jo 3:16-17", "1 co 13", em pt/en/es), pesquisa por palavras (FTS5, sem acentos), comparação de duas traduções, ajuste por blocos de texto longo, slides de versículos no culto (Preview, nunca no ar), resultado "Bíblia" no Quick Find. **Sem texto incluído**: importação de JSON `beamly-bible-1` ou Zefania XML com declaração de direitos obrigatória e licença registada. Migração da BD v4→v5.
- **Fontes Manrope e Inter embutidas** (OFL), a funcionar offline em Studio, Remote e Stage.
- **Beamly Stage**: app `apps/stage` (`/stage/`), papel `stage` só de leitura, 4 layouts (pastor, líder de louvor, músicos, apresentador); janela local no Studio e tablet por QR (layout no QR); letra atual/próxima, momento, tempo restante/decorrido, relógio com correção de desfasamento, nota para o palco (campo novo no Editor, migração BD v4 `slide.stage_note`), próximo momento e mensagens silenciosas (`PUT /api/stage/message`, só em memória, fora do estado ao vivo). Pairing por papel (`POST /api/remote/pair` aceita `role: stage` e `layout`).
- **Preloader** ao abrir: janela de arranque com passos reais ("A iniciar o servidor local…") e preloader dentro do Studio até os dados chegarem.
- **Beamly Flow**: momentos do culto (título, responsável, duração prevista, notas privadas, estado), fluxo padrão, slides agrupados por momento com a ordem do culto garantida na BD, painel "Fluxo", "em curso" derivado do que está no ar, conclusão automática ao passar de momento. Migração de BD v3.
- **Quick Find** (Ctrl/⌘+K): pesquisa local de cultos, slides, biblioteca (por título e letra), multimédia, ações e vistas; Enter prepara no Preview sem ir ao ar. Endpoint `GET /api/search` (operador local).
- **Marca**: Beamly Brand Kit v1.0 aplicado — ícone da app (`.icns`/`.ico`/PNG) e do Remote PWA, logótipo na barra lateral, acento verde `#399777` (botões primários `#28765F`). O amarelo ficou só como cor de **aviso** (`--color-warn`). Ver `docs/BRAND.md`.
### Corrigido
- **Duplicar um culto perdia as notas privadas dos slides.** Agora copia notas, momentos e atribuições.
- **Janela no macOS**: os botões fechar/minimizar/maximizar ficavam por cima da logo (`hiddenInset` sem faixa reservada) e a janela não se arrastava. Agora há uma faixa de título de 44 px, arrastável, e a logo fica por baixo.
- `test-results/` deixou de ser versionado.
- **Safe Mode**: ativo manualmente ou sempre que há conteúdo no ar; o servidor recusa (423) apagar culto/slide/biblioteca, alterar definições (exceto margem e janela) e desligar o Remote; confirmação ao sair e importação bloqueada na app; indicador na barra lateral. Revogar dispositivos continua permitido. Endpoint `GET/PUT /api/safe` (operador local).
- **Ready Check**: selo e relatório pré-culto (slides, fundos em falta/danificados, disco, base de dados, ecrã de projeção ligado, recuperação pendente) com correções diretas e verificação completa por checksum; endpoint `GET /api/services/:id/ready` (operador local). Nunca bloqueia o Take.
### Corrigido
- **Display**: a camada escondida do crossfade é esvaziada depois do fade (antes mantinha texto antigo no DOM e um vídeo de fundo a tocar às escuras).
- **Isolamento de perfil**: com `BEAMLY_DATA_DIR` o perfil do Electron (cookies, bloqueio de instância única) vive dentro dessa pasta e já não colide com o perfil real do utilizador.
- Beamly Remote: app web mobile-first servida pelo servidor local; emparelhamento por QR/código; controlo de slides, preto, enviar, ordem do culto; latência, Wake Lock, reconexão.
- Listener de rede opcional com allowlist de rotas, operador só local, sessões com expiração, revogação imediata, logout do telemóvel, diagnóstico de ligação.
- Migração de BD v2 (`expires_at` em dispositivos).
- Limite de comandos por ligação; CSP com WebSocket explícito do host (Safari).
### Conhecido
HTTP simples na rede local (ver `docs/SECURITY.md` §3b); sem teste em telemóvel real; Stage/Flow/Quick Find por fazer. O Safe Mode ainda não bloqueia atualizações porque não existe atualizador. O Ready Check não verifica licença, fontes nem traduções bíblicas (ainda não existem).

## 0.2.0 — Fase 1 (Desktop Core) — 2026-12-22
### Novo
- Monorepo pnpm; Electron 45 + React 19 + Tailwind 4; servidor local Fastify 5 + WebSocket + SQLite (`node:sqlite`).
- Studio: cultos, slides, biblioteca, multimédia por hash, dispositivos, definições, atalhos, i18n (pt-PT, pt-BR, en, es).
- Display por monitor com crossfade, auto-fit, margem de segurança, padrão de teste.
- Estado ao vivo durável e recuperação assistida; slide no ar imutável por revisão.
- Autenticação por token (hash na BD), papéis, Host/Origin, CSP, rate limit no emparelhamento.
- Importador do protótipo v0.
### Corrigido (do v0)
Auth ausente · estado ao vivo perdido · notas perdidas · fundo perdido na biblioteca · edição de sessão ativa · escrita JSON concorrente · dependência de CDN · sem testes · sem atalhos · Git não isolado.
### Conhecido
Sem assinatura/notarização; Windows não verificado; ver `docs/RELEASES.md` e `docs/TESTING.md`.
