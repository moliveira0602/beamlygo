# Offline-first

- Tudo corre no PC do culto: servidor local (`127.0.0.1`), SQLite em `userData`, media em `userData/media/<hash>`.
- **Sem CDNs**: o Display e o Studio só pedem recursos à origem local. A sessão do Electron **cancela** qualquer pedido para fora (`lockDownSession`). Fundos só podem ser `backgroundMediaId` (hash SHA-256 local); URLs externos são rejeitados pela validação Zod (testado).
- **Estado ao vivo** é gravado a cada comando (tabela `live_state` + `live_event`). Após reinício → modo de recuperação (Display preto até o operador confirmar).
- **Cópia de segurança antes de migrar**: `VACUUM INTO` para `backups/pre-migration-v<N>-<data>.db`; se a migração falhar faz rollback; uma BD de versão futura nunca é aberta.
- Desinstalar/atualizar não toca em `userData` (`deleteAppDataOnUninstall: false`).

Por fazer: sincronização cloud e fila durável (Fase 5), cópia de segurança automática periódica, Ready Check (valida media em falta).
