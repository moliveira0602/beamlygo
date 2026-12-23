# Beamly

Plataforma para preparar, apresentar e gerir cultos. Desktop-first, offline-first.

> Estado: **v0.2.0 — Fase 1 (Desktop Core)**. Ver `docs/ROADMAP.md` para o que existe e o que falta.
> O protótipo anterior está congelado em `legacy/v0/` (ver `docs/AUDIT.md`).

## O que já funciona (verificado por testes)

- **Beamly Studio** (Electron): cultos, slides (música/versículo/tópico/aviso), biblioteca, multimédia local, dispositivos, preview vs. ao vivo, modo direto, ecrã preto, atalhos de teclado, PT-PT/PT-BR/EN/ES.
- **Beamly Display**: janela de projeção por monitor, crossfade sem flash, ajuste automático do texto, margem de segurança, padrão de teste, recuperação de falhas, reabre ao voltar um monitor.
- **Servidor local** (Fastify + WebSocket + SQLite): único dono do estado ao vivo; autenticado por papéis; funciona sem internet.
- **Recuperação**: após falha ou reinício o ecrã fica preto e o Studio mostra exatamente o que seria retomado.
- **Beamly Remote por QR**: ligue o Remote em Dispositivos, leia o QR com o telemóvel (mesmo Wi-Fi) e controle seguinte/anterior/preto/enviar e a ordem do culto. Desligado por omissão; só telemóveis emparelhados; nunca edita conteúdo.
- **Ready Check**: selo Pronto/Atenção/Problemas no topo da produção; avisa de fundos em falta ou danificados, disco cheio, base de dados com problemas e ecrã de projeção desligado, e corrige o que pode. Não bloqueia o culto.
- **Flow**: planeie o culto por momentos (boas-vindas, louvor, pregação…) com responsável, duração prevista, notas privadas e estado; o momento passa a "em curso" quando há um slide seu no ar e fica "concluído" ao passar ao seguinte.
- **Stage**: monitor de palco (janela neste computador ou tablet por QR) com 4 layouts (pastor, líder de louvor, músicos, apresentador): letra atual e próxima, momento, tempo restante, relógio, nota para o palco e mensagens silenciosas do operador. Só lê; nunca controla nem aparece no Display.
- **Quick Find** (Ctrl/⌘+K): pesquisa instantânea e offline de cultos, slides, músicas (por título ou letra), multimédia, ações e ecrãs; Enter prepara no Preview, nunca vai direto ao ar.
- **Safe Mode**: durante o culto (ou quando o liga) bloqueia apagar e alterar definições, para não estragar nada por engano. Liga-se sozinho com conteúdo no ar.
- **Importador do v0**: `Beamly → Importar dados do Beamly v0…` (só lê, idempotente).

- **Bíblia (motor offline)**: pesquisa por referência ("jo 3:16-17", "1 co 13") e por palavras, comparação de duas traduções, slides de versículos no culto. **Não vem nenhuma tradução incluída** (direitos de autor): o utilizador importa um ficheiro (JSON `beamly-bible-1` ou Zefania XML) e declara que tem o direito de o usar. Fontes Manrope e Inter embutidas.

**Ainda não existe** (não está anunciado como pronto): Bíblia incluída de origem, temas, contas/cloud, licenciamento, pagamentos, atualizações automáticas, website, instalador Windows verificado. Ver `docs/ROADMAP.md`.

## Desenvolvimento

Requisitos: Node ≥ 22.13, pnpm 10.

```bash
pnpm install
pnpm dev            # compila e abre o Studio
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e       # Playwright sobre o Electron real
pnpm dist:mac       # gera apps/desktop/release/Beamly-<versão>-arm64.dmg
```

Dados do utilizador: `~/Library/Application Support/Beamly` (macOS). Nunca dentro da pasta de instalação.
Variáveis úteis: `BEAMLY_DATA_DIR`, `BEAMLY_PORT` (0 = livre).

## Estrutura

```
apps/desktop      Electron: main, preload, renderer do Studio (React+Tailwind)
apps/display      Página de projeção (servida pelo servidor local)
packages/protocol Esquemas Zod, papéis e comandos
packages/core     Máquina de estados ao vivo (pura, testada)
packages/database SQLite (node:sqlite), migrações, importador v0
packages/rendering Ajuste de texto, divisão de letras, margens
packages/ui       SlideStage, cliente WebSocket, atalhos
apps/stage        monitor de palco (/stage/)
packages/i18n     Catálogos pt-PT, pt-BR, en, es
services/local-server Fastify + WS
```
Documentação: `docs/ARCHITECTURE.md`, `SECURITY.md`, `TESTING.md`, `OFFLINE.md`, `RELEASES.md`, `ROADMAP.md`, `AUDIT.md`, `CHANGELOG.md`.
