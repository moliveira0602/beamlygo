# Beamly — Auditoria do projeto existente (v0.1)

Data: 2026-12-22 · Âmbito: tudo o que existe em `beamly/` (≈2 260 linhas, sem node_modules).
Método: leitura integral do código (servidor, três frontends, CSS/HTML, README), verificação do estado do Git e dos dados. Nenhum teste automatizado existia; os comportamentos abaixo vêm da leitura do código e de chamadas HTTP ao servidor em execução (rotas respondem 200).

## 1. Fronteiras do repositório e dados

| Verificação | Resultado |
|---|---|
| Repositório Git pai | `/Users/certideal` (contém dezenas de outros projetos, com alterações pendentes não relacionadas). |
| Ficheiros do Beamly rastreados pelo pai | **Nenhum** (`git ls-files` vazio; aparece só como `??`). |
| Ação tomada | `git init` em `beamly/` → repositório próprio. Nenhum ficheiro fora de `beamly/` foi alterado. |
| Dados de utilizador | `data/sessions.json` e `data/library.json` contêm `[]` (vazios). Nada a migrar hoje. |
| Backup | `~/Projetos/beamly-backup-pre-v2-20261222.tar.gz` (sem `node_modules`). |
| Segredos | `.env` não existe; `.env.example` só tem `PEXELS_API_KEY=` vazio. A chave Pexels responde 200 no servidor ⇒ vem do ambiente do shell (por confirmar). |

## 2. Funcionalidades existentes (inventário)

| Área | Estado | Onde |
|---|---|---|
| Projeção fullscreen com fade e fundo | Funciona | `public/projecao.*` |
| Apresentador (preview atual/próximo, miniaturas, swipe, branco, nota) | Funciona | `public/apresentador.*` |
| Preparação (4 tipos de slide, drag-and-drop, biblioteca, fundos Pexels) | Funciona | `public/preparacao.*` |
| Sincronização WS (estado completo em cada ação) | Funciona | `server/index.js`, `server/live.js` |
| Persistência JSON de sessões e biblioteca | Funciona, frágil | `server/store.js` |
| Divisão automática de letras em blocos | Reutilizável | `preparacao.js` |

**Reutilizável como especificação, não como código:** modelo `Slide`/`Session`, divisão de letras por linha em branco, estado ao vivo "completo em cada mensagem" (simples e robusto), reconexão automática do cliente WS. O código será reescrito em TypeScript dentro do novo monorepo.

## 3. Os 10 problemas apontados — diagnóstico confirmado

| # | Problema | Causa concreta | Gravidade |
|---|---|---|---|
| 1 | Sem autenticação | Nenhuma rota REST nem mensagem WS é autenticada. **Agravante:** o WebSocket não valida `Origin`, logo qualquer página aberta no browser do operador pode ligar-se a `ws://localhost:3000` e controlar a projeção (cross-site WebSocket hijacking). | Crítica |
| 2 | Estado ao vivo perdido ao reiniciar | `live.js` guarda tudo numa variável em memória. | Alta |
| 3 | Notas privadas perdidas | `updateNote` altera só a cópia em memória; nunca grava. | Alta |
| 4 | Fundo perdido ao inserir da biblioteca | `inserirDaBiblioteca` não copia `backgroundImage` (e a biblioteca nem o guarda). | Média |
| 5 | Edição de sessão ativa inconsistente | `live.session` é um *snapshot* copiado em `loadSession`; editar/guardar a sessão não o atualiza, e vice-versa. Sem versionamento. | Alta |
| 6 | Escritas concorrentes em JSON | `store.js` lê tudo → altera → reescreve sincronamente, sem *lock* nem escrita atómica (sem temp+rename). Crash a meio da escrita corrompe o ficheiro; `readAll` devolve `[]` em erro de parse e **o próximo save apaga tudo**. | Alta |
| 7 | Dependência de CDN em cultos | Fundos referenciam URLs `images.pexels.com` diretamente; nada é descarregado. Sem internet ⇒ fundo desaparece. | Alta |
| 8 | Sem testes | Zero testes, zero CI, zero lint. | Alta |
| 9 | Sem atalhos de teclado | Nem projeção nem apresentador têm handlers de teclado. | Média |
| 10 | Sem isolamento do Git | Resolvido nesta fase (ver §1). | Resolvido |

## 4. Outras vulnerabilidades e dívida técnica encontradas

- **Sem validação de input** na API: `PUT /api/sessions/:id` aceita qualquer `slides`; `POST /api/library` grava o corpo inteiro (inclui campos arbitrários e `id` escolhido pelo cliente).
- **CSS injection** possível em `backgroundImage`: o URL é interpolado em `url("${…}")` sem validação (`projecao.js`, `apresentador.js`, `preparacao.js`). Mitigação: só aceitar caminhos de media locais gerados pelo servidor.
- **Sem limites**: sem rate limiting, sem limite de clientes WS, sem limite de tamanho por mensagem WS, sem heartbeat/ping (ligações mortas ficam abertas).
- **Sem CORS/CSP/headers de segurança**; servidor escuta em todas as interfaces (`*:3000`).
- **`loadSession` com id inexistente** devolve silenciosamente o estado antigo; sem erro ao cliente.
- **Sem versionamento de esquema**: JSON sem `schemaVersion` ⇒ migrações impossíveis de testar.
- **Fonte de verdade duplicada**: o ecrã de seleção do apresentador recarrega a lista a cada mensagem de estado.
- **Acessibilidade/i18n**: textos em pt-BR *hardcoded* nos HTML/JS; sem i18n.
- **Projeção**: tamanho de texto só por `clamp()`; versículos longos transbordam; `html, body {overflow:hidden}` esconde o transbordo em vez de o tratar.
- **`.kilo/` e `.vscode/`** presentes (configuração de ferramentas externas) — ignorar no Git.

## 5. Fluxos de dados atuais

```
Preparação ──HTTP CRUD──▶ store.js ──▶ data/*.json
Apresentador ──WS (load/next/prev/go/blank/note)──▶ live.js (memória) ──WS state──▶ Projeção + Apresentadores
Preparação ──HTTP──▶ Pexels (via servidor)    Projeção/Preparação ──HTTPS──▶ CDN Pexels (imagens)
```

## 6. Plano de migração

1. **Hoje:** backup feito; repositório isolado; código atual preservado tal como está (continua a correr com `npm start`) até existir substituto equivalente.
2. **Fase 1:** o código atual passa para `legacy/v0/` (movido com `git mv` após um commit-base) e deixa de receber funcionalidades. O novo modelo de dados em SQLite inclui um importador único de `data/*.json` (idempotente, só lê, nunca apaga). Como os ficheiros estão vazios hoje, o importador é testado com *fixtures* sintéticas.
3. **Corte:** `legacy/v0` só é removido quando os critérios de paridade (sessões, biblioteca, projeção, apresentador, branco, notas, fundos) forem cobertos por testes e2e no novo stack.

## 7. Correções-alvo por fase

| Problema | Resolvido por | Fase |
|---|---|---|
| 1 Auth | Tokens de emparelhamento + sessão local; validação de `Origin` no WS; auth cloud (Supabase) | 1 (local) / 3 (cloud) |
| 2 Estado ao vivo | Estado ao vivo em SQLite (WAL), restaurado com ecrã de confirmação | 1 |
| 3 Notas | Notas são colunas da apresentação, gravadas com transação | 1 |
| 4 Fundo | Biblioteca guarda o slide completo (incl. media) | 1 |
| 5 Edição ativa | Revisões por slide; slide no ar é imutável até confirmação | 1–2 |
| 6 Concorrência | SQLite com transações (fim do JSON) | 1 |
| 7 CDN | Media descarregada para o disco e referenciada por hash; Ready Check | 1–2 |
| 8 Testes | Vitest + Playwright + CI desde a Fase 1 | 1 |
| 9 Atalhos | Mapa de atalhos centralizado no Studio e no Display | 1 |
| 10 Git | Concluído | 0 |

## 8. Estado das correções (atualizado na Fase 1, 2026-12-22)

| # | Problema | Estado | Prova |
|---|---|---|---|
| 1 | Auth | ✅ local (tokens + papéis + Host/Origin); cloud na Fase 3 | `services/local-server/test` |
| 2 | Estado ao vivo | ✅ | teste de recuperação + e2e |
| 3 | Notas | ✅ | `db.test` + `server.test` |
| 4 | Fundo na biblioteca | ✅ | `db.test` |
| 5 | Edição ativa | ✅ revisões imutáveis; Preview acompanha, ao vivo não | `server.test`, `core` |
| 6 | JSON concorrente | ✅ SQLite transacional | `db.test` |
| 7 | CDN | ✅ media por hash; pedidos externos bloqueados na sessão | `server.test`; **bloqueio Electron sem teste automático dedicado** |
| 8 | Testes | ✅ 56 + e2e | `pnpm test`, `pnpm test:e2e` |
| 9 | Atalhos | ✅ Studio e janelas de projeção | e2e (Enter, Space, B) |
| 10 | Git | ✅ repositório próprio | — |
