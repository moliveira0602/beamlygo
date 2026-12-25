'use strict';
const cfg = window.BEAMLY_SUPABASE || {};
// Exemplo, apenas neste computador (…/cliente/?demo).
const DEMO = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('demo');
const sb = !DEMO && cfg.url ? window.supabase.createClient(cfg.url, cfg.publishableKey) : null;
const $ = (id) => document.getElementById(id);
const PLANS = { teste: 'Teste' };
const SYSTEMS = { windows: ['Windows', 'Windows 10 ou 11, 64 bits. Versão em testes.'], mac: ['Mac', 'macOS com Apple Silicon.'] };

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children);
  return el;
}
const say = (text) => { $('msg').textContent = text; $('msg').className = text ? 'erro' : ''; };
const leave = () => location.replace('../entrar.html');

async function token() {
  const { data } = await sb.auth.getSession(); // renova o token se estiver a expirar
  return data.session?.access_token;
}

function card(build) {
  const [title, note] = SYSTEMS[build.os];
  const button = h('button', { type: 'submit', className: 'btn primary' }, `Descarregar para ${title}`);
  const secret = h('input', { type: 'hidden', name: 'token' });
  const form = h('form', { method: 'post', action: '../download.php' },
    secret, h('input', { type: 'hidden', name: 'file', value: build.file }), button);
  // o token vai no corpo do pedido (nunca no endereço) e é pedido no momento do clique
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (DEMO) return say('Modo de exemplo: não há ficheiro para descarregar.');
    secret.value = await token();
    if (!secret.value) return leave();
    form.submit();
  });
  return h('section', { className: 'card' }, h('h2', {}, title), h('p', { className: 'muted' }, note),
    h('p', { className: 'muted small' }, `Versão ${build.version} · ${Math.round(build.size / 1048576)} MB`), form);
}

async function builds() {
  if (DEMO) return [{ os: 'windows', version: '0.12.1', file: 'x', size: 125766001 }, { os: 'mac', version: '0.12.1', file: 'y', size: 126231525 }];
  const res = await fetch('../download.php', { method: 'POST', body: new URLSearchParams({ token: await token() }) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

async function start() {
  let client = { church_name: 'Igreja Exemplo', plan: 'teste', active: true };
  if (!DEMO) {
    if (!sb) return leave();
    const { data } = await sb.auth.getSession();
    if (!data.session) return leave();
    $('quem').textContent = data.session.user.email;
    const { data: row, error } = await sb.from('clients').select('church_name, plan, active').eq('user_id', data.session.user.id).maybeSingle();
    if (error) return say('Não foi possível carregar a sua conta. Tente mais tarde.');
    client = row;
    sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') leave(); });
  }
  if (!client) return say('Esta conta ainda não tem um plano. Escreva para ola@beamly.live.');
  $('ola').textContent = client.church_name || 'A minha conta';
  $('plano').textContent = `Plano ${PLANS[client.plan] || client.plan}`;
  if (!client.active) return say('O acesso está suspenso. Escreva para ola@beamly.live.');
  try {
    const list = await builds();
    $('downloads').replaceChildren(...(list.length ? list.map(card) : [h('p', { className: 'muted' }, 'Ainda não há instaladores disponíveis.')]));
    $('ajuda').hidden = !list.length;
  } catch { say('Não foi possível obter os instaladores. Tente mais tarde.'); }
}
$('sair').addEventListener('click', () => (sb ? sb.auth.signOut().then(leave) : leave()));
void start();
