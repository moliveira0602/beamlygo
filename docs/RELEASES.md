# Releases e distribuição

## Estado real
| Artefacto | Estado |
|---|---|
| `Beamly-0.16.1-arm64.dmg` (macOS Apple Silicon) | ✅ gerado, montado, e2e a passar no binário instalado. **NÃO assinado nem notarizado.** |
| macOS x64 / universal | ⬜ não gerado |
| Windows NSIS x64 (`Beamly-X.Y.Z-x64.exe`) | 🟢 **gerado** (cross-build a partir do macOS com `pnpm dist:win`; último: 0.16.1, com o conteúdo do `app.asar` igual ao compilado) e **validado num PC Windows real** em 2026-12-26 (0.15.0: instalação, ativação, projeção, comando pelo telemóvel, vídeo de fundo, fechar/reabrir e desligar o cabo). Testado num só computador. **NÃO assinado**: o SmartScreen avisa ("Mais informações" → "Executar mesmo assim") e o Firewall pergunta ao ligar o Remote na rede. |
| Atualizações automáticas (`electron-updater`) | ⬜ não implementado |
| CI/CD | 🟡 `.github/workflows/ci.yml` reescrito (checks em Linux e Windows, e2e, instaladores macOS e Windows, Release em tags `v*`). Validado com uma cópia limpa do repositório em macOS (apanhou erros de tipos que já estão corrigidos), **mas ainda nunca correu no GitHub Actions** |

## Assinatura (bloqueado por credenciais externas)
`codesign --verify` no `.app` do `.dmg` falha ("code has no resources but signature indicates they must be present"): o Electron traz assinatura ad-hoc que o empacotamento invalida. Localmente abre; **descarregado da internet, o Gatekeeper vai bloquear**. É preciso:
1. Apple Developer Program + certificado *Developer ID Application* → assinar e notarizar (`notarytool`).
2. Certificado Authenticode para Windows (ou Azure Trusted Signing).
Segredos só no CI. Nunca no repositório.

## Regras já decididas (a implementar na Fase 4)
Canais stable/beta/internal; nunca instalar/reiniciar com projeção ativa (guarda na máquina de estados); metadados de release como fonte única para site e updater; rollout progressivo; suspensão de release; migrações de BD testadas por versão; sem downgrade automático (a app recusa BD mais recente).
