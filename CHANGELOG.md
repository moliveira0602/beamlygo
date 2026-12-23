# Changelog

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
