const path = require('path');
const os = require('os');
const express = require('express');
const { WebSocketServer } = require('ws');
const store = require('./store');
const live = require('./live');
const { searchBackgrounds } = require('./backgrounds');
require('./env').loadEnv();

const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// --- API REST: gerenciamento de sessões e biblioteca (CRUD, sem tempo real) ---
// Fica separado do WebSocket de propósito: montar/editar uma sessão no Painel
// de Preparação não precisa de sincronização instantânea entre clientes, só
// de ler/gravar dados — HTTP simples resolve isso sem sobrecarregar o canal
// que sincroniza o culto ao vivo.

app.get('/api/sessions', (req, res) => {
  res.json(store.listSessions());
});

app.get('/api/sessions/:id', (req, res) => {
  const session = store.getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Sessão não encontrada' });
  res.json(session);
});

app.post('/api/sessions', (req, res) => {
  const session = store.saveSession({ name: req.body.name, slides: req.body.slides || [] });
  res.status(201).json(session);
});

app.put('/api/sessions/:id', (req, res) => {
  const session = store.saveSession({ id: req.params.id, name: req.body.name, slides: req.body.slides });
  res.json(session);
});

app.delete('/api/sessions/:id', (req, res) => {
  store.deleteSession(req.params.id);
  res.status(204).end();
});

app.get('/api/library', (req, res) => {
  res.json(store.listLibrary());
});

app.post('/api/library', (req, res) => {
  res.status(201).json(store.saveLibraryItem(req.body));
});

app.delete('/api/library/:id', (req, res) => {
  store.deleteLibraryItem(req.params.id);
  res.status(204).end();
});

app.get('/api/backgrounds/search', async (req, res) => {
  const query = String(req.query.q || '').trim();
  if (!query) return res.status(400).json({ error: 'Parâmetro "q" é obrigatório' });

  try {
    const resultados = await searchBackgrounds(query);
    res.json(resultados);
  } catch (err) {
    const status = err.code === 'MISSING_API_KEY' ? 501 : 502;
    res.status(status).json({ error: err.message, code: err.code });
  }
});

// Redirects de conveniência para as 3 telas do produto.
app.get('/', (req, res) => res.redirect('/projecao.html'));
app.get('/apresentador', (req, res) => res.redirect('/apresentador.html'));
app.get('/preparacao', (req, res) => res.redirect('/preparacao.html'));
app.get('/controle', (req, res) => res.redirect('/apresentador.html')); // rota antiga, agora é o mesmo painel

const server = app.listen(PORT, () => {
  const ips = getLocalIps();
  console.log(`\nBeamly rodando na porta ${PORT}`);
  console.log(`  Projeção (notebook/datashow): http://localhost:${PORT}/`);
  console.log(`  Preparação - montar a sessão (antes do culto):`);
  ips.forEach((ip) => console.log(`    http://${ip}:${PORT}/preparacao`));
  console.log(`  Apresentador - quem ministra controla sozinho:`);
  ips.forEach((ip) => console.log(`    http://${ip}:${PORT}/apresentador`));
  console.log('');
});

// --- WebSocket: sincroniza o estado AO VIVO (sessão atual, slide atual,
// branco, notas) entre a Projeção e qualquer Painel do Apresentador aberto.
// Mesmo mecanismo de antes: cliente manda uma ação, servidor atualiza o
// estado único em memória (server/live.js) e faz broadcast pra todo mundo.
const wss = new WebSocketServer({ server });

function broadcastLiveState() {
  const payload = JSON.stringify({ type: 'state', state: live.getLiveState() });
  wss.clients.forEach((client) => {
    if (client.readyState === client.OPEN) client.send(payload);
  });
}

wss.on('connection', (socket) => {
  socket.send(JSON.stringify({ type: 'state', state: live.getLiveState() }));

  socket.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    switch (msg.type) {
      case 'load_session':
        live.loadSession(String(msg.id));
        break;
      case 'go_to_slide':
        live.goToSlide(Number(msg.index));
        break;
      case 'next':
        live.nextSlide();
        break;
      case 'prev':
        live.prevSlide();
        break;
      case 'toggle_blank':
        live.toggleBlank();
        break;
      case 'update_note':
        live.updateNote(Number(msg.index), String(msg.note || ''));
        break;
      default:
        return;
    }

    broadcastLiveState();
  });
});

function getLocalIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips.length ? ips : ['127.0.0.1'];
}
