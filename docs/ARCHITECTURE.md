# Beamly — Arquitetura (proposta v1, Fase 0)

Estado: **proposta para aprovação**. Nada abaixo está implementado ainda, exceto o que o `ROADMAP.md` marcar como concluído.

## 1. Princípios

1. **O PC do culto é a autoridade operacional.** A projeção, o Remote e o Stage falam com o servidor local; a cloud nunca está no caminho crítico de um culto.
2. **Offline-first.** Tudo o que o licenciamento permitir funciona sem internet. Media é descarregada e endereçada por hash.
3. **Um só instalador.** Planos = entitlements assinados, nunca builds diferentes.
4. **Estado ao vivo é um documento durável**, não uma variável em memória.
5. **Sem complexidade prematura.** Um monólito local (Electron + servidor local no mesmo pacote) e um backend cloud mínimo (Supabase). Sem microserviços.

## 2. Visão geral

```
                          ┌──────────────── Beamly Cloud (Supabase) ────────────────┐
                          │ Auth · Postgres+RLS · Storage · Edge Functions · Stripe │
                          │ webhooks · licença assinada (Ed25519) · releases        │
                          └──────▲───────────────▲──────────────────▲───────────────┘
                       HTTPS (quando há net)   │                    │
 ┌────────────────────────── PC do culto (Beamly Studio, Electron) ─┴────────────────────┐
 │ Main process ──supervisiona──▶ Local Server (Fastify + WS, 127.0.0.1/LAN)            │
 │      │                              │  SQLite (WAL) · media store (hash) · licença    │
 │      ├─ janela Studio (renderer, React)                                              │
 │      └─ janelas Display (1 por saída)  ◀── mesmo protocolo WS ──▶ Stage / Remote     │
 └───────────────────────────────────────────────────────────────────────────────────────┘
                  ▲ LAN (token de emparelhamento)           ▲ LAN
          Beamly Remote (PWA, telemóvel)             Beamly Stage (browser/monitor)
```

- **Studio, Display, Stage e Remote** são clientes do mesmo servidor local através de `packages/protocol` (esquemas Zod partilhados). O Display do Studio é apenas mais um cliente — por isso um Display em outro PC ou num browser (OBS Browser Source) é a mesma coisa.
- **O servidor local** é a única escrita na SQLite. O renderer do Studio não toca em ficheiros nem na BD diretamente: usa o protocolo via preload com IPC validado.

## 3. Estrutura do monorepo (pnpm workspaces)

Criada de forma incremental; pastas só existem quando têm código.

```
apps/        desktop (Electron+React) · remote (PWA) · display · stage · website · portal · admin
packages/    protocol · core (domínio, máquina de estados ao vivo) · database (schema+migrações SQLite)
             rendering (layout/auto-fit de texto) · licensing (verificação offline) · ui · i18n · billing · sync · auth
services/    local-server (Fastify) · cloud (migrações Supabase, Edge Functions)
legacy/v0/   código atual, congelado até haver paridade
docs/ scripts/ tests/ infrastructure/
```

Fase 1 cria só: `apps/desktop`, `apps/display`, `packages/{protocol,core,database,rendering,i18n}`, `services/local-server`. `remote`/`stage` entram na Fase 2; o resto nas Fases 3–4.

## 4. Stack e validação de versões

Versões estáveis publicadas no registo npm em 2026-12-22 (`npm view`). **Registo ≠ compatibilidade comprovada**: cada linha tem um critério de aceitação que será verificado com instalação real na Fase 1 antes de fixar versões no lockfile.

| Componente | Versão no registo | A validar na Fase 1 |
|---|---|---|
| Electron | 45.8.2 | Versão do Node/Chromium embutidos; compatível com electron-builder e electron-updater. |
| electron-builder / electron-updater | 26.18.0 / 6.8.11 | Gera `.exe`, `.dmg` arm64/x64; `latest.yml`/`latest-mac.yml`; canais stable/beta. |
| React / Vite / Tailwind | 19.3.1 / 8.4.5 / 4.3.5 | Build do renderer; Tailwind v4 com Vite. |
| TypeScript | 7.1.2 | Compatibilidade com ESLint/Vitest/tsx; se houver atrito, fixar a última 5.x/6.x. |
| Fastify / Zod | 5.12.10 / 4.6.7 | `fastify-type-provider-zod` suporta Zod 4; plugin `@fastify/websocket`. |
| SQLite driver | better-sqlite3 13.2.0 | **Decisão aberta (spike):** better-sqlite3 exige binário nativo por ABI do Electron (`electron-rebuild`/prebuilds, asar-unpack). Alternativa: `node:sqlite` embutido se o Node do Electron 45 o incluir estável. Escolher o que empacotar sem toolchain no cliente. |
| Zustand / Radix | 5.1.1 / 1.3.x | — |
| Vitest / Playwright | 5.1.2 / 1.66.1 | Playwright com `_electron` para e2e do Studio. |
| Next.js | 16.5.3 | Para website/portal/admin (Fase 3–4). |
| Supabase JS / Stripe | 2.121.0 / 23.4.0 | Fase 3, com sandbox/test mode. |

Regra: nenhuma biblioteca entra sem uma necessidade documentada (ex.: não há ORM; SQL com migrações versionadas e testadas).

## 5. Modelo de dados local (esboço, SQLite)

Entidades principais: `organization`, `device`, `service` (culto), `service_item` (momento do Flow), `presentation`, `slide` (com `revision`), `song`, `song_section`, `bible_translation`, `bible_verse`, `media_asset` (hash SHA-256, caminho, estado), `theme`, `live_state` (singleton), `live_event` (journal), `outbox` (sincronização), `settings`, `license_manifest`.

- `PRAGMA journal_mode=WAL`, `foreign_keys=ON`, migrações numeradas com `schema_version` e teste de migração para cada versão.
- Cada linha sincronizável tem `id` (UUIDv7), `rev`, `updated_at`, `deleted_at` (soft delete), `origin_device`.
- **Estado ao vivo**: tabela `live_state` + `live_event` (append-only). Após falha, o Studio mostra «Retomar culto» com o slide exato que irá para o ar antes de qualquer projeção.
- **Slide no ar é imutável**: o `live_state` aponta para `(slide_id, rev)`. Edições remotas criam nova `rev`; o operador decide quando aplicar.

## 6. Protocolo local (`packages/protocol`)

- WebSocket JSON com envelope `{v, id, type, payload}`; todos os payloads validados com Zod; limite de tamanho; heartbeat; `id` de comando para **idempotência** (comandos duplicados do Remote são descartados).
- Papéis por token: `operator`, `remote`, `stage`, `display`, `viewer` — cada um só pode enviar um subconjunto de comandos.
- O servidor emite `state` completo no connect e deltas versionados depois (com `seq`); cliente que detete salto de `seq` pede ressincronização.

## 7. Estados do Studio (máquina de estados)

`Idle → Preparing → Live(Safe Mode) → …` com a sobreposição de atualização: `UpdateAvailable → Downloading → ReadyToInstall`. Transição `ReadyToInstall → installing` **só** é permitida em `Idle/Preparing` e com confirmação; em `Live` o instalador está bloqueado por construção (guarda na máquina de estados, testada).

## 8. Licenciamento (resumo; detalhes em `LICENSING.md`)

Manifesto de entitlements JSON assinado com Ed25519 na cloud; chave privada nunca sai da cloud; o desktop embute só a chave pública (com `kid` para rotação). Tolerância offline configurável (30 dias propostos). Expiração nunca interrompe um culto em curso. Verificação **na execução** da funcionalidade (serviço `entitlements.can('feature.key')` no servidor local), não só na UI.

## 9. Decisões a confirmar contigo (bloqueiam o início da Fase 1)

1. **Pasta e história Git:** mover o código atual para `legacy/v0/` já na Fase 1 (recomendado) ou manter lado a lado até haver paridade?
2. **Idioma da documentação interna:** pt-PT (como a especificação) — confirmado por omissão.
3. **Contas externas:** Supabase, Stripe, Apple Developer ID, certificado de assinatura Windows e domínio **só serão usados com a tua autorização explícita** e credenciais fornecidas por ti. Até lá: desenvolvimento local com Supabase CLI local e Stripe em test mode.
4. **Nome/marca:** «Beamly» mantém-se provisório; verificação de marca registada e domínio fica para a Fase 0b (não consigo garantir disponibilidade jurídica; precisa de pesquisa INPI/EUIPO/USPTO por profissional).
5. **Licenças de conteúdo** (Bíblia/letras): começar apenas com traduções de domínio público ou importação pelo utilizador.

## 10. Decisões tomadas na Fase 1 (com evidência)

| Decisão | Porquê / evidência |
|---|---|
| **SQLite via `node:sqlite`**, não better-sqlite3 | Spike: Electron 45.8.2 embute Node 24.24; `node:sqlite` funciona com WAL, FTS5, transações e rollback, **sem módulo nativo** (sem `electron-rebuild`, sem ABI). Risco: API marcada experimental no Node 22 (aviso) → isolada atrás de `BeamlyDb`; trocar de driver é local. |
| **TypeScript 6.0.3**, não 7.1.2 | `typescript-eslint` 8.77 recusa TS 7 ("does not support TS 7.0"). `tsc` 7 funcionava, mas sem lint não há qualidade. Rever quando houver suporte. |
| Servidor num **utilityProcess** supervisionado | Falha do servidor não derruba a janela; reinicia com backoff; estado em disco ⇒ recuperação. |
| **Auth por cookie httpOnly** definido pelo processo principal | O renderer nunca vê o token (testado no e2e). Sessão separada e em memória para o Display. |
| Studio e Display **servidos pelo servidor local** (`/studio/`, `/display/`) | Mesma origem ⇒ CSP restrita, cookies e WS simples; o Display serve igualmente um browser/OBS (Fase 2). |
| **Slide no ar = (slide, revisão)** | Edições criam revisão nova; só `Take` explícito muda o Display. |
| Bundle esbuild único; **sem node_modules** na app empacotada | Instalador mais pequeno e sem dependências nativas. |
| Ícone provisório gerado por script | Marca ainda por definir (Fase 0b). |

Compatibilidade verificada de facto na Fase 1: Electron 45.8.2 + electron-builder 26.18.0 (gera `.dmg` arm64), Vite 8.4.5 + React 19.3.1 + Tailwind 4.3.5, Fastify 5.12.10 + plugins 11.x, Zod 4.6.7, Vitest 5.1.2, Playwright 1.66.1.
