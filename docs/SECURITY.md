# Beamly — Segurança e modelo de ameaças (v0, Fase 0)

Documento vivo. Lista requisitos e ameaças; **não** afirma que estejam implementados. Estado de implementação em `ROADMAP.md`.

## 1. Ativos a proteger

| Ativo | Porquê |
|---|---|
| Projeção pública | Conteúdo indevido no ecrã perante a congregação (dano reputacional imediato). |
| Notas privadas, mensagens de Stage | Confidenciais; nunca podem chegar ao Display. |
| Dados de organização/utilizadores | RGPD/LGPD. |
| Manifesto de licença e chave de assinatura | Fraude comercial. |
| Canal de atualizações | Execução de código nos PCs das igrejas. |
| Bibliotecas e media da igreja | Propriedade do cliente; perda = dano grave. |

## 2. Modelo de ameaças

| Ameaça | Cenário | Mitigação planeada |
|---|---|---|
| Wi-Fi de igreja aberto | Qualquer pessoa liga-se ao servidor local e muda slides. | Servidor local exige token de emparelhamento por dispositivo (QR, expiração, revogação); papéis; sem comandos sem token mesmo em LAN. |
| Cross-site WebSocket (situação **atual**) | Página maliciosa no browser do operador liga a `ws://localhost`. | Validar `Origin`; tokens não-ambientais (não cookies); bind a `127.0.0.1` para Studio/Display e à LAN só quando o Remote está ativo e emparelhado. |
| Dispositivo não autorizado | Telemóvel de visitante usa QR fotografado. | QR de uso único com TTL curto; confirmação no Studio; lista e revogação de dispositivos. |
| Roubo de tokens | Token do Remote copiado. | Tokens curtos e rotativos, ligados ao dispositivo; revogação imediata; sem tokens em URLs persistentes (usar troca única). |
| Manipulação de licença | Editar BD/relógio/executável. | Manifesto assinado Ed25519; verificação na execução; relógio monotónico + último `server_time` visto; **limitação documentada**: software no PC do cliente não pode impedir um atacante determinado — o objetivo é dissuasão e honestidade, não DRM. |
| Atualização adulterada | MITM/servidor de releases comprometido. | HTTPS; instaladores assinados (Authenticode / Developer ID + notarização); hashes em `latest*.yml`; chaves de assinatura apenas em CI com segredos protegidos; rollout progressivo e suspensão de release. |
| Acesso entre organizações (cloud) | Utilizador de A lê dados de B. | RLS por `org_id` em todas as tabelas; testes automáticos negativos de isolamento; sem service-role no cliente. |
| XSS / injeção no renderer | Letra/aviso importado com HTML/CSS. | Render só por texto; CSP restrita; URLs de media apenas `beamly-media://<hash>`; validação Zod de todos os inputs. |
| Escalada via Electron | Renderer compromete o SO. | `contextIsolation`, `sandbox`, `nodeIntegration:false`, preload mínimo, IPC com allowlist e validação, bloqueio de navegação/`window.open`, `webSecurity` ligado. |
| Webhooks Stripe forjados/repetidos | Ativar plano sem pagar. | Verificação de assinatura, tabela de eventos processados (idempotência), reconciliação periódica. |
| Perda de dados | Crash/disco/downgrade. | SQLite WAL com transações; backups locais rotativos antes de migrações; downgrade de plano nunca apaga conteúdo. |

## 3. Requisitos transversais

- Minimização: sem identificadores de hardware invasivos; `device_id` aleatório gerado na instalação.
- Telemetria/erros apenas com consentimento explícito, sem conteúdo de cultos.
- Segredos em gestor de segredos/CI; nada no executável além de chaves **públicas**. `.env` nunca no Git.
- Exportação e eliminação de dados da organização (RGPD art. 15/17/20) no portal.
- Os textos legais (termos, privacidade, DPA, política de reembolso) exigem **revisão jurídica** antes do lançamento; este repositório só guarda rascunhos técnicos.

## 3b. Remote na rede local (implementado — 2026-12-22)

| Controlo | Implementação (testada) |
|---|---|
| Superfície mínima | Servidor só em `127.0.0.1`. O listener de rede (`0.0.0.0`) só existe enquanto o operador liga o Remote; desligar fecha o socket e corta as ligações (4403). |
| Allowlist de rotas na rede | Pela rede só: `/remote/`, `/display/`, `/media/`, `/ws`, `/healthz`, `/api/me`, `/api/pair/redeem`, `/api/logout`, `GET /api/services[/:id/slides]`. O resto devolve 403 **mesmo com token válido** (testado: devices, library, media, settings, live, remote/*, POST services). |
| Operador só local | Um token de operador é recusado se vier da rede (401). |
| Papéis | `remote` só pode: preview.select, take, goto, next, prev, blank. `live.direct`, `service.load`, etc. → `forbidden`. |
| Emparelhamento | Código de 7 dígitos, uso único, 2 min, rate limit 8/min; no QR vai no **fragmento** (não chega ao servidor nem a Referer); removido do URL após uso. |
| Sessão | Cookie httpOnly + SameSite=Strict; token só em hash na BD; expira (12 h por omissão); revogável; telemóvel pode sair. |
| DNS rebinding / CSRF / CSWSH | Host tem de ser um IP desta máquina (421); Origin tem de coincidir com o Host (403) — também na rede. |
| Abuso | 30 comandos de rajada e 15/s por ligação; mensagens > 8 KB fecham a ligação (testado); máx. 32 ligações (implementado, **sem teste**). |
| Privacidade | O Remote nunca recebe notas privadas (API e WS). |

**Risco residual aceite (documentado, não resolvido):** a rede local usa **HTTP simples**. Em Wi-Fi sem palavra-passe ou partilhado com desconhecidos, alguém pode ler o cookie do Remote e controlar slides durante até 12 h (não pode editar conteúdo nem gerir dispositivos). Mitigações: usar WPA2/3, revogar, desligar o Remote fora do culto. HTTPS local com certificado confiável em telemóveis não é trivial (CA local ou domínio); fica para a Fase 3+.

## 3c. Monitor de palco (implementado — 2026-12-23)
- Papel `stage`: **sem comandos**, 403 em todas as rotas de edição/gestão; só recebe a `StageView` (letra atual e próxima, momento, nota de palco, mensagem silenciosa). Nunca recebe nota privada, preview, recuperação nem notas de momentos.
- A **nota de palco** e as **mensagens silenciosas** nunca chegam ao Display nem ao telemóvel de controlo (testado, com contra-prova). As mensagens vivem só em memória, fora do `LiveState` persistido.
- Emparelhamento do tablet igual ao Remote (código de 7 dígitos, 2 min, uso único, no fragmento do URL; layout na query). Mesmo risco residual: HTTP simples na rede local — o palco só lê, mas vê letras e notas de palco.
- O monitor local do Studio usa partição e token próprios (`Palco (local)`), com a mesma sessão bloqueada do Display.

## 3d. Importação de Bíblias (implementado — 2026-12-23)
- **Nenhum texto bíblico é distribuído com o Beamly.** O utilizador importa um ficheiro e tem de marcar uma declaração de direitos; o servidor recusa (400 `declaration_required`) sem `declared: true` literal. Fica registada a licença escolhida (domínio público / aberta / licenciada pelo utilizador) e a nota.
- O ficheiro é lido no processo principal (o renderer só recebe um resumo), analisado pelo servidor (limites: 64 MB, 40 000 versículos, 5000 caracteres por versículo; JSON ou Zefania XML sem resolver entidades externas) e só instala com um token de uso único (10 min). Texto é limpo de etiquetas e caracteres de controlo; é renderizado como texto (nunca HTML).
- Rotas da Bíblia **não estão na lista permitida da rede local** (o telemóvel não as lê nem altera). Apagar/instalar é bloqueado em Safe Mode (423); ler e adicionar versículos ao culto continuam permitidos.
- Traduções `user-licensed` ficam **só neste computador**: nunca devem ser sincronizadas para a cloud nem para bibliotecas partilhadas (regra a aplicar na Fase 5).
- A pesquisa de texto usa FTS5 com tokens sanitizados: a entrada nunca é interpretada como sintaxe FTS/SQL (testado).

## 4. Vulnerabilidades conhecidas do código atual (v0)

Ver `AUDIT.md` §3–4. As críticas (sem autenticação, WS sem `Origin`, escrita JSON não atómica) **não serão corrigidas no `legacy/v0`**: serão eliminadas pela reescrita. Até lá o v0 deve correr apenas em redes de confiança.
