# Testes

| Camada | Ferramenta | O que cobre | Estado |
|---|---|---|---|
| Unitários | Vitest | máquina de estados ao vivo, ajuste de texto, i18n | ✅ |
| Integração | Vitest + servidor real + `ws` | auth, Host/Origin (DNS rebinding, CSRF, CSWSH), RBAC, idempotência, notas privadas, imutabilidade do slide no ar, recuperação, media (magic bytes, SVG recusado, ranges), limites WS | ✅ 22 testes (+ Remote abaixo) |
| Base de dados | Vitest | migrações, rollback, cópia de segurança antes de migrar, versão futura recusada, revisões, soft-delete, pairing de uso único, importador v0 | ✅ |
| Ready Check | Vitest (lógica pura em `@beamly/core` + servidor real) | 10 testes da avaliação (limites de disco, media em falta/corrompida, ordenação, estados) + 3 de integração (sem Display = crítico; ficheiro em falta; **corrupção com o mesmo tamanho só detetada na verificação completa**; 403 para o telemóvel; 404) · e2e: crítico sem saída aberta, pronto com Display ligado | ✅ |
| Flow | Vitest (dados + lógica pura + servidor real) | 10 de dados (migração v2→v3 com dados e backup; atribuição e invariante de ordem; reordenar momentos arrasta slides; arrastar não atravessa fronteira; apagar nunca apaga slides; persistência; duplicar copia notas+momentos; **patch parcial não repõe campos — defeito que o teste apanhou**) + 3 de lógica + 6 de integração (validação 400/404, ordem, **notas privadas: Remote 403 e nada no Display**, Safe Mode 423, conclusão automática incl. ignorado/voltar atrás, duplicar) · e2e: fluxo padrão, agrupar, "em curso" no ar, nota não chega ao Display, conclusão após reinício | ✅ |
| Stage | Vitest (BD + lógica pura + servidor real + LAN) + e2e | 2 de BD (nota de palco separada da privada, persiste, copiada ao duplicar; migração v3→v4 com dados e backup) · 11 de lógica pura (relógio com correção de desfasamento, excedido, sem duração, início desconhecido/datas inválidas, layouts) · 6 de servidor (o palco recebe atual+próximo+momento+nota e acompanha cada mudança; **mensagem silenciosa nunca chega ao Display nem ao telemóvel** — contra-prova: limpar a mensagem e vazar a nota ao Display fazem os testes falhar; palco não envia comandos; Safe Mode não bloqueia mensagens) · 4 de rede (emparelhar `stage`, layout na query e código no fragmento, isolamento da API, comando recusado). E2E: monitor local com layouts, nota, mensagem, ecrã preto, isolamento e tablet por QR + revogação | ✅ |
| Bíblia | Vitest (lógica pura + BD + servidor real) + e2e | 18 do motor (parser de referências em pt/en/es, livros numerados, intervalos, importação JSON/Zefania, limites); 7 de BD (instalar atómico, substituir, apagar limpa FTS, intervalos, pesquisa sem injeção FTS, migração v4→v5); 11 de servidor (declaração obrigatória, token, 409/410, bilingue, não permitido na LAN, Safe Mode); e2e: importar com declaração, referência, adicionar ao culto sem ir ao ar, Quick Find, 423 em Safe Mode, remover. **Usa uma Bíblia sintética** | ✅ (só pt-BR; ficheiro escolhido por gancho de teste, não pelo diálogo nativo) |
| Quick Find | Vitest (lógica pura + servidor real) | 10 da pesquisa (acentos, prefixo vs meio, E, excerto da letra, bónus de fragmento contíguo — com contra-prova —, limite, desempenho) + 5 de integração (slides com contexto, cultos/biblioteca/multimédia, vazio, 403/401 e notas privadas fora do índice, 2000 slides < 500 ms) · e2e: Ctrl+K, achar sem acentos, Enter prepara no Preview **sem ir ao ar**, inserir da biblioteca, mensagem de vazio | ✅ |
| Layout/marca | e2e | logo abaixo da faixa dos botões da janela (regressão do macOS) e cor do botão primário = `#28765F` | ✅ (só macOS; Windows nunca testado) |
| Safe Mode | Vitest (lógica pura + servidor real) | 4 da lógica pura + 7 de integração: manual persiste; 423 em apagar culto/slide/biblioteca com corpo `{error, reason}` e **nada é apagado**; editar/criar continua possível; definições bloqueadas exceto margem e janela; no ar liga sozinho e limpar liberta; **revogar dispositivo continua permitido**; Remote só desliga fora de Safe Mode; telemóvel recebe 403 · e2e: manual, no ar, DELETE direto ao servidor recusado, interruptor do Remote desativado, revogação em Safe Mode | ✅ |
| Remote (rede) | Vitest + servidor real + interface de rede real | 19 testes: listener LAN, allowlist, token do operador recusado, RBAC, WS por IP da rede, idempotência, rate limit, Host/Origin, expiração, revogação, desligar/ligar, persistência, diagnóstico, CSP, logout. **Saltados automaticamente se a máquina não tiver IPv4 de rede.** | ✅ |
| E2E | Playwright `_electron` | segurança do renderer, criar culto, Preview vs. Take, Display real, preto, recuperação após reinício | ✅ em dev **e** no binário instalado do `.dmg` (`BEAMLY_APP_EXECUTABLE=…`) |

Comandos: `pnpm test` · `pnpm test:e2e` · `BEAMLY_APP_EXECUTABLE=/caminho/Beamly.app/Contents/MacOS/Beamly pnpm test:e2e`

## Lacunas do Remote (honestas)
- O "telemóvel" do e2e é uma **janela Chromium do próprio Electron** a abrir o URL do QR pelo IP da rede. Não foi testado com iPhone/Android, Safari, nem leitura real do QR pela câmara.
- Wi-Fi com isolamento de clientes, firewall do macOS/Windows e várias placas de rede: só descritos no diagnóstico, não reproduzidos.
- Sem testes de carga com vários telemóveis simultâneos.
- O QR é gerado pela biblioteca `qrcode`; foi verificado que aparece e que o URL leva o código, mas não decodificado automaticamente.

## Lacunas conhecidas (honestas)
- **Sem teste de soak ≥ 3 h** nem medições de memória/CPU/latência. Obrigatório antes do lançamento (Fase 6).
- **Windows:** nada foi executado nem instalado. O CI define o job, mas nunca correu.
- **SlideStage** (crossfade, auto-fit, esvaziar a camada escondida) só é exercitado indiretamente no e2e; faltam testes visuais. Não há teste de que um vídeo de fundo pare de tocar após o fade.
- Sem testes de acessibilidade nem de carga (vários clientes WS).
- Sem teste com 2+ monitores reais (a lógica de `Outputs` foi escrita mas só um ecrã foi exercitado).
