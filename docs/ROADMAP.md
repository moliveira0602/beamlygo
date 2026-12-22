# Beamly — Roadmap

Legenda: ✅ feito e verificado · 🟡 em curso · ⬜ por fazer. Só marcamos ✅ com evidência (testes ou artefactos reais).

## Fase 0 — Auditoria e arquitetura  🟡
- ✅ Leitura integral do projeto e inventário (`AUDIT.md`)
- ✅ Backup (`~/Projetos/beamly-backup-pre-v2-20261222.tar.gz`)
- ✅ Repositório Git independente (`git init` em `beamly/`; pai não tocado)
- ✅ Proposta de arquitetura, modelo de ameaças (`ARCHITECTURE.md`, `SECURITY.md`)
- ⬜ Aprovação das decisões abertas (`ARCHITECTURE.md` §9)
- ⬜ Spike técnico: Electron + SQLite empacotado (ver abaixo)
- ⬜ Design system: tokens, tipografia, logótipo preliminar (Fase 0b)

### Spike obrigatório antes da Fase 1
1. Escolher driver SQLite que empacote sem toolchain no cliente (better-sqlite3 vs `node:sqlite`).
2. Gerar um `.dmg` arm64 de uma app Electron mínima com servidor Fastify embutido e abri-lo. (Windows só poderá ser validado numa máquina/runner Windows real — **não disponível neste Mac**; será feito no CI com runner `windows-latest` e testado manualmente por ti ou numa VM.)
3. Confirmar compatibilidade das versões da tabela §4 da arquitetura.

## Fase 1 — Desktop Core ⬜
Monorepo pnpm · Electron seguro · SQLite + migrações · Studio básico (cultos, apresentações) · Display com crossfade · estado ao vivo durável · atalhos · importador do v0 · CI (lint, tsc, vitest, playwright).

## Fase 2 — Operação profissional ⬜
Preview/Live · media store por hash · Remote (PWA, QR) · Stage · Beamly Flow · Ready Check · Safe Mode · Quick Find.

## Fase 3 — Comercialização ⬜
Supabase Auth/organizações/RLS · licença assinada · entitlements · Stripe (test mode) · dispositivos · portal.

## Fase 4 — Distribuição ⬜
Assinatura Windows/macOS + notarização · CI de release · electron-updater (stable/beta/internal) · website + downloads a partir do mesmo manifesto.

## Fase 5 — Colaboração e expansão ⬜
Sync/outbox · backups cloud · equipas · multi-campus · motor bíblico avançado · OBS/MIDI/Stream Deck.

## Fase 6 — Lançamento ⬜
Soak test ≥3 h · beta com igrejas · documentação · onboarding · monitorização.

## Dependências externas (precisam de ti)
Contas Supabase e Stripe · Apple Developer Program · certificado de assinatura Windows · domínio · revisão jurídica · licenças de Bíblias/letras · verificação de marca.
