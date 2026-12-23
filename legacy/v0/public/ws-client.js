// Cliente WebSocket compartilhado por projecao.js e controle.js.
// Reconecta automaticamente se a conexão cair (ex: notebook hiberna,
// operador troca de rede Wi-Fi por engano) para nunca deixar a tela
// travada sem sincronizar de novo.
function connectBeamly({ onState }) {
  let socket;

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${protocol}://${location.host}`);

    socket.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'state') onState(msg.state);
    });

    socket.addEventListener('close', () => {
      setTimeout(connect, 1000); // tenta reconectar a cada 1s
    });

    socket.addEventListener('error', () => socket.close());
  }

  connect();

  return {
    send(msg) {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(msg));
      }
    },
  };
}
