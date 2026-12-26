'use strict';
/* global DEMO, sb, state, render, h, card, empty, ago, OS */
/* Separador "Pedidos": aceitar ou negar a ativação. Os dados vêm de quem pede: entram só como texto. */

const DECISIONS = { pending: 'Por decidir', approved: 'Aceite', denied: 'Negado' };
let requestNote = '';

async function loadRequests() {
  if (DEMO) {
    if (state.requests) return state.requests;
    const make = (id, church_name, city, contact_name, status, hours, platform) => ({ id, church_name, city, contact_name, contact_email: 'exemplo@example.org', contact_phone: '000 000 000', app_version: '0.14.0', platform, status,
      requested_at: new Date(Date.now() - hours * 36e5).toISOString(), decided_at: status === 'pending' ? null : new Date(Date.now() - (hours - 1) * 36e5).toISOString() });
    return [make('demo-a', 'Igreja Exemplo da Ria', 'Olhão', 'Pessoa de exemplo', 'pending', 0.4, 'win32'), make('demo-b', 'Comunidade Exemplo do Sul', 'Faro', 'Outra pessoa', 'pending', 20, 'darwin'),
      make('11110000-demo-0000-0000-000000000000', 'Igreja Exemplo Central', 'Lisboa', 'Contacto de exemplo', 'approved', 90, 'darwin'), make('demo-c', 'Pedido sem sentido', 'x', 'x', 'denied', 60, 'win32')];
  }
  const { data, error } = await sb.from('activation_requests').select('*').order('requested_at', { ascending: false }).limit(1000);
  return error ? null : data; // sem a migração, o resto do painel continua a funcionar
}

async function decide(r, status) {
  if (status === 'denied' && !confirm(`Negar o pedido de ${r.church_name}?`)) return;
  if (!DEMO) {
    const { data, error } = await sb.from('activation_requests').update({ status }).eq('id', r.id).select().maybeSingle();
    if (error || !data) { requestNote = 'Não foi possível guardar. O pedido pode ter sido apagado pela igreja.'; return render(); }
    Object.assign(r, data);
  } else Object.assign(r, { status, decided_at: new Date().toISOString() });
  requestNote = status === 'approved' ? `${r.church_name} foi aceite. A app ativa-se em poucos minutos, se tiver internet.` : `O pedido de ${r.church_name} foi negado.`;
  render();
}
async function eraseRequest(r) {
  if (!confirm(`Apagar os dados do pedido de ${r.church_name}?`)) return;
  if (!DEMO) {
    const { error } = await sb.from('activation_requests').delete().eq('id', r.id);
    if (error) { requestNote = 'Não foi possível apagar.'; return render(); }
  }
  state.requests = state.requests.filter((x) => x !== r);
  requestNote = 'Pedido apagado.';
  render();
}

const button = (text, onclick, kind = '') => h('button', { className: `btn ${kind}`, type: 'button', onclick }, text);
const contact = (r) => [h('span', {}, r.contact_name), h('small', {}, [r.contact_email, r.contact_phone].filter(Boolean).join(' · '))];

function requestsView() {
  if (!state.requests) return [card('Falta preparar o Supabase', empty('Execute a migração 20261228000000_ativacao.sql no SQL Editor.'))];
  const pending = state.requests.filter((r) => r.status === 'pending');
  const denied = state.requests.filter((r) => r.status === 'denied');
  const item = (r) => h('li', {},
    h('div', { className: 'pedido-quem' }, h('b', {}, r.church_name), h('small', {}, `${r.city} · ${OS[r.platform] || r.platform || '—'} · ${ago(r.requested_at)}`)),
    h('div', { className: 'pedido-quem' }, contact(r)),
    h('div', { className: 'acoes' }, button('Aceitar', () => decide(r, 'approved'), 'primary'), button('Negar', () => decide(r, 'denied'))));
  return [
    requestNote ? h('p', { className: 'aviso', role: 'status' }, requestNote) : null,
    card(`Por decidir (${pending.length})`, pending.length ? h('ul', { className: 'pedidos' }, pending.map(item)) : empty('Nenhum pedido à espera. Quando uma igreja pedir a ativação, recebe um email e o pedido aparece aqui.')),
    denied.length ? card(`Negados (${denied.length})`, h('ul', { className: 'pedidos' }, denied.map((r) => h('li', {},
      h('div', { className: 'pedido-quem' }, h('b', {}, r.church_name), h('small', {}, `${r.city} · ${DECISIONS[r.status]} em ${when(r.decided_at || r.requested_at)}`)),
      h('div', { className: 'pedido-quem' }, contact(r)),
      h('div', { className: 'acoes' }, button('Aceitar', () => decide(r, 'approved')), button('Apagar', () => eraseRequest(r), 'danger')))))) : null,
  ].filter(Boolean);
}

// ───────── Bloqueio de acesso ─────────
async function loadBlocks() {
  if (DEMO) return state.blocked || new Set();
  const { data, error } = await sb.from('blocked_installations').select('id');
  return error ? null : new Set(data.map((b) => b.id)); // sem a migração não há botões
}
const isBlocked = (id) => !!state.blocked?.has(id);
const blockedBadge = (id) => (isBlocked(id) ? h('span', { className: 'badge critical' }, 'Bloqueada') : null);

/** Botão que bloqueia e desbloqueia; atualiza-se sozinho, também dentro da ficha. */
function blockButton(id, who) {
  if (!state.blocked) return null;
  const el = button('', async () => {
    const block = !isBlocked(id);
    const version = state.list.find((i) => i.id === id)?.app_version;
    const old = version && version.localeCompare('0.16.1', undefined, { numeric: true }) < 0;
    if (block && !confirm(`Bloquear o acesso de ${who}?\n\nO ecrã é limpo em segundos, mesmo a meio de um culto, se o computador tiver internet.${old ? `\n\nATENÇÃO: esta app está na versão ${version}. O bloqueio só é imediato a partir da 0.16.1; antes da 0.16.0 não há bloqueio.` : ''}`)) return;
    if (!DEMO) {
      const table = sb.from('blocked_installations');
      const { error } = await (block ? table.insert({ id }) : table.delete().eq('id', id));
      if (error && error.code !== '23505') { alert('Não foi possível guardar.'); return; } // 23505: já estava bloqueada
    }
    state.blocked[block ? 'add' : 'delete'](id);
    paint();
    render();
  });
  const paint = () => { el.textContent = isBlocked(id) ? 'Desbloquear' : 'Bloquear'; el.className = `btn ${isBlocked(id) ? '' : 'danger'}`; };
  paint();
  return el;
}

/** No separador "Clientes": as igrejas aceites, com o contacto e a ficha da instalação. */
function activatedCard() {
  const rows = (state.requests || []).filter((r) => r.status === 'approved').map((r) => {
    const installed = state.list.find((i) => i.id === r.id);
    return h('tr', {},
      h('td', {}, h('b', {}, r.church_name), ' ', blockedBadge(r.id), h('small', {}, r.city)),
      h('td', {}, contact(r)),
      h('td', { 'data-rotulo': 'Ativada' }, when(r.decided_at || r.requested_at)),
      h('td', { 'data-rotulo': 'Último sinal' }, installed ? ago(installed.last_seen) : 'ainda não'),
      h('td', {}, h('div', { className: 'acoes' }, installed ? button('Ver ficha', () => open(r.id)) : null, blockButton(r.id, r.church_name), button('Apagar', () => eraseRequest(r), 'danger'))));
  });
  return card(`Igrejas ativadas (${rows.length})`, rows.length ? h('div', { className: 'scroll' }, h('table', { className: 'cartoes' },
    h('thead', {}, h('tr', {}, ['Igreja', 'Contacto', 'Ativada', 'Último sinal', ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, rows))) : empty('Ainda não há. Aparecem aqui quando aceitar um pedido.'));
}
