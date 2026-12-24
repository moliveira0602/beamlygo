# Beamly — Roadmap

Legenda: ✅ feito e verificado · 🟡 em curso · ⬜ por fazer. Só marcamos ✅ com evidência (testes ou artefactos reais).

## Fase 0 — Auditoria e arquitetura  🟡
- ✅ Leitura integral do projeto e inventário (`AUDIT.md`)
- ✅ Backup (`~/Projetos/beamly-backup-pre-v2-20261222.tar.gz`)
- ✅ Repositório Git independente (`git init` em `beamly/`; pai não tocado)
- ✅ Proposta de arquitetura, modelo de ameaças (`ARCHITECTURE.md`, `SECURITY.md`)
- ✅ Decisões abertas aprovadas pelo utilizador (legacy/v0; spike)
- ✅ Spike técnico: `node:sqlite` dentro do Electron 45 + `.dmg` arm64 aberto e testado (`ARCHITECTURE.md` §10)
- ⬜ Design system: tokens, tipografia, logótipo preliminar (Fase 0b)

### Spike obrigatório antes da Fase 1
1. Escolher driver SQLite que empacote sem toolchain no cliente (better-sqlite3 vs `node:sqlite`).
2. Gerar um `.dmg` arm64 de uma app Electron mínima com servidor Fastify embutido e abri-lo. (Windows só poderá ser validado numa máquina/runner Windows real — **não disponível neste Mac**; será feito no CI com runner `windows-latest` e testado manualmente por ti ou numa VM.)
3. Confirmar compatibilidade das versões da tabela §4 da arquitetura.

## Fase 1 — Desktop Core ✅ (com ressalvas abaixo)
Feito e verificado: monorepo pnpm ✅ · Electron seguro (contextIsolation, sandbox, IPC validado, CSP, sessão sem rede externa) ✅ · SQLite + migrações + backup pré-migração ✅ · Studio (cultos, slides, biblioteca, media, dispositivos, definições) ✅ · Display com crossfade/auto-fit/margem/teste ✅ · estado ao vivo durável + recuperação ✅ · atalhos ✅ · importador v0 ✅ · i18n 4 idiomas ✅ · typecheck + lint + 56 testes + e2e (dev e `.dmg`) ✅ · `.dmg` arm64 gerado e testado ✅.
**Ressalvas:** `.dmg` sem assinatura/notarização · Windows nunca construído · CI nunca executado · sem soak de 3 h · multi-monitor só com 1 ecrã testado · sem Quick Find (Fase 2) · Display ainda sem temas/fontes.
Plano original: Monorepo pnpm · Electron seguro · SQLite + migrações · Studio básico (cultos, apresentações) · Display com crossfade · estado ao vivo durável · atalhos · importador do v0 · CI (lint, tsc, vitest, playwright).

## Fase 2 — Operação profissional 🟡
- ✅ Preview/Live (Fase 1) · ✅ media store por hash (Fase 1)
- ✅ **Beamly Remote por QR** (2026-12-22): listener de rede opcional, emparelhamento por QR/código, app mobile-first, sessões com expiração, revogação, diagnóstico. Detalhe e limites abaixo.
- ✅ **Beamly Ready Check** (2026-12-22): verificação pré-culto no Studio. Detalhe e limites abaixo.
- ✅ **Beamly Safe Mode** (2026-12-22): proteção operacional durante o culto. Detalhe e limites abaixo.
- ✅ **Beamly Quick Find** (2026-12-22): pesquisa universal no Studio (Ctrl/⌘+K). Detalhe e limites abaixo.
- ✅ **Beamly Flow** (2026-12-22): momentos do culto. Detalhe e limites abaixo.
- ✅ **Beamly Stage** (2026-12-23): monitor de palco. Detalhe e limites abaixo.

### Stage — o que existe
App `apps/stage` servida em `/stage/` (papel `stage`, **só leitura**), com 4 layouts (`?layout=`): **Pastor** (momento, tempo restante, relógio, nota, próximo momento), **Líder de louvor** (letra atual + próxima, nota, momento), **Músicos** (letra atual + próxima + nota, sem distrações) e **Apresentador** (tudo). Mostra **letra atual e próxima** (maiores possível, mesmo ajuste de texto do Display), **momento** (título e responsável), **tempo decorrido/restante do momento** face à duração prevista (amarelo no último minuto, vermelho se excedido), **relógio**, **nota para o palco** (campo próprio no Editor, separado da nota privada), **próximo momento** e **mensagens silenciosas** do operador (faixa amarela, ficam até o operador limpar). Com o Display a preto a letra continua visível no palco, com aviso.
Dois modos de uso: **janela neste computador** (Dispositivos → Monitor de palco → abrir; escolhe-se o layout, pode ir para um 2.º monitor) e **tablet por QR** (reutiliza o listener de rede do Remote; o QR leva o layout). O tempo usa o relógio do servidor (corrige tablets com hora errada) e o ecrã do tablet tenta ficar ligado (Wake Lock).

### Stage — o que NÃO faz (ainda)
- **Sem cronómetros livres** (contagem decrescente própria): só existe o tempo do *momento* a partir da duração prevista. Após reiniciar o Beamly o início do momento é **desconhecido** e o palco mostra "tempo desconhecido" (não inventa).
- O relógio do momento é **por sessão do servidor**: passar por um slide *sem momento* e voltar **não** o reinicia, mas passar para **outro momento** e voltar **reinicia-o** desse momento.
- **Wake Lock só em contexto seguro** (https/localhost): em HTTP na rede local o tablet pode adormecer — desligar o bloqueio automático do tablet ou usar "Acesso guiado"/modo quiosque.
- Os layouts são fixos (não há editor de layouts nem tamanho de letra configurável); a mensagem silenciosa **não é guardada** (desaparece ao reiniciar, de propósito).
- Não verificado num tablet/monitor de palco real (só janela Electron e janela Chromium simulada), nem com vários palcos em simultâneo, nem em Windows.
- HTTP simples na rede local (mesmo risco do Remote, ver `docs/SECURITY.md` §3b): o palco só lê, mas vê letras e a nota de palco.

### Flow — o que existe
Momentos por culto (tipos: boas-vindas, oração, louvor, avisos, oferta, pregação, personalizado, encerramento) com **título, responsável, duração prevista, notas privadas e estado** (pendente, preparado, em curso, concluído, ignorado) · "fluxo padrão" de 7 momentos com um clique · cada slide pertence a um momento ou a nenhum; **a ordem do culto continua a ser uma só lista**: é a concatenação dos momentos (pela ordem deles) e depois os slides sem momento, garantido na base de dados, por isso a projeção, o Remote e os atalhos não mudam · reordenar momentos arrasta os seus slides · largar um slide noutro momento passa-o para esse momento; arrastar dentro do mesmo momento é livre; um slide **não atravessa** a fronteira por arrasto · lista de slides agrupada com cabeçalhos clicáveis (clicar = Preview do primeiro slide do momento) · painel **Fluxo** (reordenar, editar, estado, apagar) · **"em curso" deriva** de haver um slide do momento no ar (não é guardado: não fica preso após um fecho inesperado) · ao passar de um momento para **outro**, o anterior fica "concluído" (feito no servidor; voltar atrás não o reabre; um ignorado continua ignorado) · apagar um momento **nunca apaga slides** (ficam "sem momento"; em Safe Mode é bloqueado) · duplicar um culto copia momentos, atribuições e **notas privadas** (defeito anterior: as notas perdiam-se) · notas dos momentos só chegam ao operador local (Remote 403; nada no Display) · migração v3 testada a partir de uma BD v2 com dados (com cópia de segurança).

### Flow — o que NÃO faz (ainda)
- **Navegação livre** é a de sempre (qualquer slide a qualquer momento); não há "modo sequencial" imposto.
- **Cronómetros e tempo decorrido**: só existe a duração *prevista*; não há relógio a contar, nem alerta de atraso, nem alerta de atraso. O Stage mostra o tempo do momento face à duração prevista, mas continua a não haver cronómetros livres.
- **Itens além de slides**: vídeos como momento, instruções e cronómetros como itens próprios não existem; um vídeo só entra como fundo de slide.
- O Remote ainda **não mostra os momentos** (só a lista plana de slides); alterar a ordem do culto a partir do telemóvel não existe.
- "Aprovações", comentários e edição colaborativa dependem do Team (Fase 5).
- Arrastar um slide entre momentos coloca-o sempre no **fim** do momento de destino.
- Sem desfazer/refazer.

### Quick Find — o que existe
Ctrl/⌘+K abre a paleta (também a partir de um campo de texto) · pesquisa **local e offline**, sem acentos nem maiúsculas, por início de palavra, com todas as palavras a casar em qualquer ordem e bónus para fragmento contíguo · procura em: cultos, texto e referência dos slides (com o nome do culto), biblioteca (música/versículo/tópico/aviso, por título e por letra, com excerto), multimédia (nome do ficheiro), **ações** (seguinte, anterior, Take, preto, limpar ecrã, Safe Mode) e **vistas** · navegação integral por teclado (↑↓ Enter Esc) · **Enter prepara no Preview e nunca coloca nada no ar**: culto abre-o; slide abre o culto e seleciona-o no Preview; item da biblioteca insere-o no culto aberto e deixa o novo slide no Preview · lista vazia diz honestamente que não há Bíblia integrada · só o operador local pesquisa; notas privadas nunca entram no índice · ~17 ms para 2000 slides no meu Mac (inclui o pedido HTTP; teste com teto de 500 ms).

### Quick Find — o que NÃO faz (ainda)
- **Versículos**: com uma tradução instalada, escrever uma referência ("jo 3:16") dá um resultado de Bíblia; Enter cria os slides no culto aberto e deixa o primeiro em Preview. Sem tradução instalada só se encontra o que já está na biblioteca ou num slide.
- **Modelos** (templates) não existem ainda, por isso não se pesquisam. Multimédia pesquisa-se só pelo nome do ficheiro.
- Sem correção de erros de escrita (fuzzy): "levnato" não encontra "levanto".
- O corpus é montado em memória a cada pesquisa; adequado a milhares de slides, não a centenas de milhares.
- Atalho só dentro do Studio (não é um atalho global do sistema).

### Safe Mode — o que existe
Ativo se o operador o liga (persistido) **ou** se há conteúdo no ar; o servidor decide e aplica, a interface só reflete (um cliente alterado não o contorna) · bloqueia com **423 `safe_mode`**: apagar culto, slide e item da biblioteca; alterar definições (exceto margem de segurança e posição da janela); desligar o Remote · na app: confirmação ao sair (também em modo manual) e importação do v0 bloqueada · botões e interruptores ficam desativados com a razão visível; o indicador está na barra lateral, em todas as vistas · com conteúdo no ar não se desliga à mão: limpa-se o ecrã (gesto deliberado) · **continua permitido**: preparar (editar, criar, reordenar), pré-visualizar, emparelhar telemóveis, **revogar um dispositivo** (medida de segurança: bloqueá-la seria pior com um telemóvel indevido ligado) · só o operador local o vê/altera (o telemóvel recebe 403).

### Safe Mode — o que NÃO faz (ainda)
- **"Bloqueia atualizações"**: o atualizador automático **ainda não existe** (Fase 4). O Safe Mode expõe o estado (`GET /api/safe`); o atualizador terá de o consultar e nunca instalar com `active` — isto fica por implementar e testar então.
- Sem notificações comerciais para suprimir (também não existem).
- Não "prioriza o motor de projeção" de forma medida: o Display já é um processo/janela independente, mas não há medição de CPU nem teste de carga.
- O modo de recuperação após falha é o da Fase 1 (Display preto, Studio mostra o que seria retomado); o Safe Mode não o altera.
- Não impede apagar ficheiros na pasta de dados fora da app, nem proteção contra quem tem acesso físico ao computador.

### Ready Check — o que existe
Selo no topo da produção (Pronto / Atenção / Problemas) que se atualiza sozinho ao abrir o culto, ao editar e a cada 20 s · relatório com itens ordenados do mais grave · verifica: culto sem slides, slides vazios, slides com muito texto, **ficheiros de fundo em falta ou danificados** (existência e tamanho; na verificação completa recalcula o SHA-256 de cada ficheiro), espaço livre em disco (atenção < 5 GB, crítico < 500 MB), integridade da base de dados (`PRAGMA quick_check`), **ecrã de projeção ligado**, recuperação pendente · informa (sem alterar o estado) Remote ligado e conteúdo no ar · correções diretas: remover fundos em falta, remover slides vazios, ver slide longo no Preview, abrir a saída de projeção · **nunca bloqueia o Take** · só o operador local o consulta (o telemóvel recebe 403).

### Ready Check — o que NÃO verifica (ainda)
Licença (não existe), fontes, traduções bíblicas, vídeos (só existe como fundo, e verifica-se como ficheiro, não a descodificação), monitor de palco (Stage não existe), dispositivos esperados. "Texto longo" é **heurística** (> 450 caracteres ou > 14 linhas): o overflow real vê-se no Preview. A verificação rápida confirma tamanho, não conteúdo; só a completa deteta corrupção com o mesmo tamanho.

### Remote — o que existe
Interruptor no Studio (desligado por omissão) · listener `0.0.0.0` só enquanto ligado · QR com URL `http://<ip>:<porta>/remote/#<código>` (código no fragmento) · código de 7 dígitos, uso único, 2 min · sessão do telemóvel de 12 h (cookie httpOnly/Strict) · revogar corta a ligação na hora · "desemparelhar" no telemóvel · controlos: seguinte/anterior (botões e swipe), preto, enviar, ordem do culto (toque = preview, duplo toque = ao vivo) · latência real e aviso de ligação perdida · ecrã sempre ligado (Wake Lock) · reconexão automática · comandos com id único (duplo toque não duplica) · limite de 15 cmd/s · PT-PT/PT-BR/EN/ES.
### Remote — o que NÃO existe ainda
Envio de notas ao operador · cronómetros · permissões por função (pastor/líder) · convites remotos · HTTPS na rede local · duração da sessão configurável na UI (existe só por API) · app instalável offline (sem service worker: precisa de contexto seguro) · teste com telemóvel real/Safari/iOS e com Wi-Fi com isolamento de clientes.

## Fase A — Consolidação (evolução 2026-12) 🟡
- ✅ **Onboard** (2026-12-23): guia de primeiros passos quando não há cultos, estados vazios com ação (Biblioteca, Mídia), contagem de slides certa na lista de cultos, indicador "A guardar / Guardado / Falhou" no editor.
- ✅ **Modo Voluntário / Operador** (2026-12-23): interruptor na barra lateral, guardado neste computador. O Voluntário vê só a programação, o que está no ecrã, a prévia, Anterior/Seguinte, Mostrar e Ecrã preto, sem editar nem apagar nem opções técnicas. Aviso quando a projeção está fechada. **Não é uma permissão** (qualquer pessoa pode trocar de modo); o modo Profissional ainda não existe, por isso não é oferecido.
- ⬜ Falta validar o "voluntário aprende em 5 minutos" com voluntários reais.
- ✅ **Biblioteca musical** (2026-12-23): louvor com título, autores, tom, direitos, licença (CCLI) e temas; letra em secções (verso, refrão, ponte…) com **arranjos** (a ordem em que a igreja canta, com refrões repetidos); favoritos; **histórico de uso** (quando e em que culto); pesquisa por título, autor ou trecho da letra (sem acentos); deteção de **duplicados** (mesmo título, letra igual ou ≥85% parecida); inserir no culto pelo arranjo (divide por linhas, herda o tema); Quick Find e painel do culto também acham louvores. Os louvores antigos da biblioteca são convertidos uma vez.
- ✅ **Importação de louvores** (2026-12-23): em lote, **OpenLyrics** (.xml) e texto simples (.txt, com marcadores [Verso 1], [Refrão] ou por linhas em branco; um bloco repetido vira um refrão reutilizado). Relatório por ficheiro e duplicados saltados por defeito. O Beamly não inclui nenhuma letra.
- ⬜ Falta na biblioteca musical: **acordes e cifras** (só o tom é guardado), importadores de ProPresenter/EasyWorship/Holyrics (formatos binários, por documentar e testar), e a identificação de músicas por trecho cantado (Beamly Sense).
- ✅ **Fundos de natureza da Pexels** (2026-12-23): na Multimédia, 12 categorias fixas (paisagens, florestas, montanhas, mar…), miniaturas, "Usar como fundo" (a foto fica guardada e funciona sem internet) e crédito ao fotógrafo. Chave gratuita do utilizador, guardada só neste computador. Filtro pelo texto alternativo exclui pessoas, objetos, construções, veículos e animais domésticos; **não é uma garantia**, por isso o utilizador vê sempre a miniatura. Testado com respostas simuladas; **ainda não com a API real** (precisa de uma chave).
- ✅ **Cronómetros livres** e **atalhos personalizáveis** (2026-12-23), já entregues.
- 🟡 **Importar programação de PDF/Word/texto** (2026-12-24): rascunho por regras (momentos, responsáveis, durações, louvores, referências, tema, avisos), revisão obrigatória e criação do culto numa só transação; offline, o documento não é guardado. Testado com documentos de exemplo gerados no macOS; **falta experimentar com programações reais de igrejas** para afinar o reconhecimento. ⬜ Sem OCR (PDF digitalizado), sem `.doc` antigo, sem importar para um culto já existente.
- 🟡 **Beamly Sense — referências bíblicas** (2026-12-24): dentro da Bíblia rápida (⌘B, botão **Sense**) cola-se ou escreve-se o que foi dito («abram em João três dezasseis», «primeira de Coríntios treze quatro a sete») e o Sense propõe as passagens com **confiança alta/média/baixa**, confirma-as na tradução instalada e mostra uma pré-visualização. Entende números por extenso (pt-PT e pt-BR), livros numerados, intervalos, listas e várias referências por frase; só aceita nomes completos de livros. **Só sugere**: escolher uma proposta põe-na na pré-visualização e quem projeta é o operador, com Enter. O que a tradução não tem fica «não existe» e não se pode usar. A transcrição é analisada no momento e **nunca é guardada**; o histórico da sessão só tem referências, em memória. ⬜ Falta: **captação de voz** com consentimento e motor de reconhecimento **local** (decidido: offline, segunda ronda), pesquisa por linguagem natural/citações aproximadas, identificação de músicas por trecho cantado, histórico persistente, ajustes de confiança com uso real (medir a precisão com pregações reais).
- 🟡 **Windows e CI** (2026-12-23): instalador `.exe` gerado por cross-build e workflow do GitHub reescrito (Linux e Windows, e2e, instaladores, Release em tags). Falta **correr no GitHub** e **abrir o `.exe` num Windows real**; sem assinatura Authenticode.

## Fase 3 — Comercialização ⬜
Supabase Auth/organizações/RLS · licença assinada · entitlements · Stripe (test mode) · dispositivos · portal.

**Decisão (2026-12-23):** durante os testes reais **não há preços nem integração de pagamentos** (Stripe fica fora). O produto é testado sem custo; preços, planos e cobrança são decididos mais tarde pelo responsável. Por isso: não implementar checkout, faturação nem valores fixos; entitlements e licenças devem ser desenhados sem depender de um plano pago (tudo desbloqueado por defeito) e com ponto de ligação futuro para pagamentos.

## Fase 4 — Distribuição ⬜
Assinatura Windows/macOS + notarização · CI de release · electron-updater (stable/beta/internal) · website + downloads a partir do mesmo manifesto.

## Fase 5 — Colaboração e expansão ⬜
Sync/outbox · backups cloud · equipas · multi-campus · motor bíblico avançado · OBS/MIDI/Stream Deck.

## Fase 6 — Lançamento ⬜
Soak test ≥3 h · beta com igrejas · documentação · onboarding · monitorização.

## Dependências externas (precisam de ti)
Contas Supabase e Stripe · Apple Developer Program · certificado de assinatura Windows · domínio · revisão jurídica · licenças de Bíblias/letras · verificação de marca.
