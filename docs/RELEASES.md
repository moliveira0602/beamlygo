# Releases e distribuição

## Estado real
| Artefacto | Estado |
|---|---|
| `Beamly-0.3.0-arm64.dmg` (macOS Apple Silicon) | ✅ gerado, montado, e2e a passar no binário instalado. **NÃO assinado nem notarizado.** |
| macOS x64 / universal | ⬜ não gerado |
| Windows NSIS x64 | ⬜ configurado em `electron-builder.yml`, **nunca construído nem testado** (precisa de runner/VM Windows) |
| Atualizações automáticas (`electron-updater`) | ⬜ não implementado |
| CI/CD | 🟡 `.github/workflows/ci.yml` escrito, nunca executado |

## Assinatura (bloqueado por credenciais externas)
`codesign --verify` no `.app` do `.dmg` falha ("code has no resources but signature indicates they must be present"): o Electron traz assinatura ad-hoc que o empacotamento invalida. Localmente abre; **descarregado da internet, o Gatekeeper vai bloquear**. É preciso:
1. Apple Developer Program + certificado *Developer ID Application* → assinar e notarizar (`notarytool`).
2. Certificado Authenticode para Windows (ou Azure Trusted Signing).
Segredos só no CI. Nunca no repositório.

## Regras já decididas (a implementar na Fase 4)
Canais stable/beta/internal; nunca instalar/reiniciar com projeção ativa (guarda na máquina de estados); metadados de release como fonte única para site e updater; rollout progressivo; suspensão de release; migrações de BD testadas por versão; sem downgrade automático (a app recusa BD mais recente).
