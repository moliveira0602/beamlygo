import { PROTOCOL_VERSION, type Command, type ServerMessage } from '@beamly/protocol';

export type ConnStatus = 'connecting' | 'open' | 'closed';

export interface Connection {
  send(command: Command): string;
  close(): void;
}

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/**
 * Cliente WebSocket com reconexão automática (backoff até 5 s).
 * A autenticação é por cookie httpOnly (mesma origem); o servidor valida Origin e papel.
 */
export function connect(handlers: {
  onMessage(msg: ServerMessage): void;
  onStatus?(s: ConnStatus): void;
  /** parâmetros do endereço, relidos a cada (re)ligação */
  query?(): string;
}): Connection {
  let ws: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    handlers.onStatus?.('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws${handlers.query?.() ?? ''}`);
    ws.onopen = () => { attempt = 0; handlers.onStatus?.('open'); };
    ws.onmessage = (e) => {
      try { handlers.onMessage(JSON.parse(String(e.data)) as ServerMessage); } catch { /* ignora lixo */ }
    };
    ws.onclose = () => {
      handlers.onStatus?.('closed');
      if (stopped) return;
      attempt++;
      timer = setTimeout(open, Math.min(5000, 300 * 2 ** Math.min(attempt, 5)));
    };
    ws.onerror = () => ws?.close();
  };
  open();

  return {
    send(command) {
      const id = newId();
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ v: PROTOCOL_VERSION, id, command }));
      return id;
    },
    close() { stopped = true; clearTimeout(timer); ws?.close(); },
  };
}
