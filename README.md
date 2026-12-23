<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Beamly-Brandkit/01-Logotipos/SVG/beamly-logo-branco.svg">
    <img src="Beamly-Brandkit/01-Logotipos/SVG/beamly-logo-preto.svg" alt="Beamly" width="320">
  </picture>
</p>

<h3 align="center">Prepare, projete e conduza o culto com segurança.</h3>

<p align="center">
  Software de apresentação para igrejas, feito para o domingo de manhã:<br>
  rápido, estável e que <b>funciona sem internet</b>.
</p>

<p align="center">
  <img alt="versão" src="https://img.shields.io/badge/versão-0.3.10-399777">
  <img alt="estado" src="https://img.shields.io/badge/fase-2%20·%20operação%20profissional-28765F">
  <img alt="plataforma" src="https://img.shields.io/badge/macOS-arm64-lightgrey">
  <img alt="offline" src="https://img.shields.io/badge/offline-first-399777">
</p>

---

## Porquê o Beamly

Quem opera a projeção de um culto não pode ter surpresas. O Beamly foi desenhado em torno de três ideias:

- **Nunca falha em público.** O que está no ar é independente do que se edita; após uma falha o ecrã fica preto e o Studio mostra exatamente o que seria retomado.
- **Tudo local.** Servidor, base de dados e multimédia vivem no computador da igreja. Sem conta, sem nuvem, sem Wi-Fi para o essencial.
- **O operador manda.** Preparar é livre; ir para o ar é sempre um gesto deliberado (Preview → Take).

## O que já tem

| | |
|---|---|
| **Studio** | Cultos, slides (música, versículo, tópico, aviso), biblioteca, multimédia por hash, dispositivos e definições. PT-PT, PT-BR, EN e ES. |
| **Display** | Janela de projeção por monitor, crossfade sem flash, ajuste automático do texto, margem de segurança e padrão de teste. |
| **Remote** | Controle seguinte, anterior, preto e enviar pelo telemóvel, por QR, na mesma rede. Desligado por omissão; nunca edita conteúdo. |
| **Stage** | Monitor de palco (janela ou tablet) com 4 layouts: pastor, líder de louvor, músicos, apresentador. |
| **Flow** | O culto organizado em momentos (boas-vindas, louvor, pregação…), com responsável, duração prevista e notas privadas. |
| **Ready Check** | Selo Pronto / Atenção / Problemas antes do culto: fundos em falta, disco, base de dados, ecrã de projeção. Nunca bloqueia. |
| **Safe Mode** | Com conteúdo no ar, bloqueia apagar e alterar definições, para não estragar nada por engano. |
| **Quick Find** | `Ctrl/⌘ + K`: pesquisa offline de cultos, slides, músicas, multimédia e ações. Nada vai ao ar sem confirmação. |
| **Bíblia** | Motor offline por referência ou palavras e comparação de traduções. **Não inclui nenhuma tradução** (direitos de autor): importa-se um ficheiro próprio. |

> O que ainda **não** existe (contas, nuvem, atualizações automáticas, instalador Windows verificado, temas) está listado com honestidade em [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Instalar

Por agora o Beamly gera-se a partir do código (macOS, Apple Silicon):

```bash
pnpm install
pnpm dist:mac        # gera apps/desktop/release/Beamly-<versão>-arm64.dmg
```

O `.dmg` ainda **não está assinado nem notarizado**: no primeiro arranque, clique com o botão direito e escolha *Abrir*.

## Desenvolver

Requisitos: **Node ≥ 22.13** e **pnpm 10**.

```bash
pnpm install
pnpm dev                          # compila e abre o Studio
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e                     # Playwright sobre o Electron real
```

Os dados do utilizador ficam em `~/Library/Application Support/Beamly`, nunca na pasta de instalação.
Variáveis úteis: `BEAMLY_DATA_DIR`, `BEAMLY_PORT` (0 = porta livre), `BEAMLY_SPLASH_MS`.

## Como está organizado

```
apps/desktop          Electron: processo principal, preload e Studio (React + Tailwind)
apps/display          Página de projeção
apps/remote           App móvel do Remote
apps/stage            Monitor de palco
packages/protocol     Esquemas, papéis e comandos
packages/core         Máquina de estados ao vivo (pura e testada)
packages/database     SQLite (node:sqlite) e migrações
packages/rendering    Ajuste de texto, divisão de letras, margens
packages/ui           Componentes partilhados, cliente WebSocket, fontes
packages/i18n         Catálogos de tradução
services/local-server Servidor local (Fastify + WebSocket)
Beamly-Brandkit       Logótipos, ícones e design system
legacy/v0             Protótipo original, congelado
```

## Documentação

[Arquitetura](docs/ARCHITECTURE.md) · [Segurança](docs/SECURITY.md) · [Testes](docs/TESTING.md) · [Offline](docs/OFFLINE.md) · [Marca](docs/BRAND.md) · [Lançamentos](docs/RELEASES.md) · [Roadmap](docs/ROADMAP.md) · [Auditoria](docs/AUDIT.md) · [Changelog](CHANGELOG.md)

## Licença

Ainda por definir. Até lá, todos os direitos reservados.
