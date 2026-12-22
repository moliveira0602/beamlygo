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

## 4. Vulnerabilidades conhecidas do código atual (v0)

Ver `AUDIT.md` §3–4. As críticas (sem autenticação, WS sem `Origin`, escrita JSON não atómica) **não serão corrigidas no `legacy/v0`**: serão eliminadas pela reescrita. Até lá o v0 deve correr apenas em redes de confiança.
