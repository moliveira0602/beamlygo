'use strict';
/* global DEMO, sb, state, render, h, card, empty, activatedCard */
/* Separador "Clientes". Usa as peças de app.js (h, card, empty, when…), chamadas só depois de tudo carregado. */

const PLAN_NAMES = { teste: 'Teste' };
const invite = { email: '', churchName: '', contactName: '', link: '', note: '' };

async function loadClients() {
  if (DEMO) {
    return [{ user_id: 'demo-1', email: 'exemplo@example.org', church_name: 'Igreja Exemplo Central', contact_name: 'Contacto de exemplo', plan: 'teste', active: true, created_at: new Date(Date.now() - 6e8).toISOString(), last_download: new Date(Date.now() - 8e7).toISOString() },
      { user_id: 'demo-2', email: 'outra@example.org', church_name: 'Comunidade Exemplo', contact_name: '', plan: 'teste', active: false, created_at: new Date(Date.now() - 9e8).toISOString(), last_download: null }];
  }
  const [clients, downloads] = await Promise.all([
    sb.from('clients').select('*').order('created_at', { ascending: false }),
    sb.from('downloads').select('user_id, at').order('at', { ascending: false }).limit(1000),
  ]);
  // sem a segunda migração o resto do painel continua a funcionar
  if (clients.error || downloads.error) return null;
  return clients.data.map((c) => ({ ...c, last_download: downloads.data.find((d) => d.user_id === c.user_id)?.at ?? null }));
}

const FAILURES = { email: 'Email inválido.', email_exists: 'Já existe uma conta com este email.', forbidden: 'Esta conta não é de administrador.', is_admin: 'Essa conta é de administrador.' };
async function access(body) {
  if (DEMO) return { link: 'https://beamly.live/entrar.html#acesso=exemplo&tipo=invite' };
  const { data, error } = await sb.functions.invoke('client-access', { body });
  if (!error) return data;
  const code = await error.context?.json?.().then((j) => j.error).catch(() => null);
  throw new Error(FAILURES[code] || 'Não foi possível concluir. Confirme que a função client-access está publicada no Supabase.');
}

async function reload() { state.clients = await loadClients(); render(); }

async function act(body, done) {
  invite.note = 'A tratar…'; invite.link = ''; render();
  try {
    const result = await access(body);
    invite.link = result.link || '';
    invite.note = done;
    if (body.action === 'invite') Object.assign(invite, { email: '', churchName: '', contactName: '' });
  } catch (e) { invite.note = e.message; }
  await reload();
}

function clientsView() {
  if (!state.clients) return [activatedCard(), card('Falta preparar o Supabase', empty('Execute a migração 20261226000000_area_cliente.sql no SQL Editor.'))];
  const field = (key, label, type = 'text') => h('label', {}, label,
    h('input', { type, value: invite[key], required: key === 'email', maxLength: key === 'contactName' ? 80 : 120, oninput: (e) => { invite[key] = e.target.value; } }));
  const form = h('form', { className: 'convite', onsubmit: (e) => { e.preventDefault(); void act({ action: 'invite', email: invite.email, churchName: invite.churchName, contactName: invite.contactName }, 'Convite criado. Envie esta ligação à igreja:'); } },
    field('churchName', 'Igreja'), field('contactName', 'Responsável'), field('email', 'Email', 'email'),
    h('button', { className: 'btn primary', type: 'submit' }, 'Criar convite'));
  const link = h('input', { readOnly: true, value: invite.link, 'aria-label': 'Ligação de acesso', onfocus: (e) => e.target.select() });
  const result = invite.note && h('div', { className: 'ligacao', role: 'status' }, h('p', {}, invite.note),
    invite.link && h('div', { className: 'ligacao' }, link,
      h('div', { className: 'acoes' }, h('button', { className: 'btn', type: 'button', onclick: (e) => navigator.clipboard.writeText(invite.link).then(() => { e.target.textContent = 'Copiada'; }, () => link.select()) }, 'Copiar ligação')),
      h('p', { className: 'muted small' }, 'Só funciona uma vez e expira. Quem a tiver entra na conta: envie-a apenas à pessoa certa.')));

  const toggle = async (c) => {
    if (!DEMO) {
      const { error } = await sb.from('clients').update({ active: !c.active }).eq('user_id', c.user_id);
      if (error) { invite.note = 'Não foi possível guardar.'; return render(); }
    }
    c.active = !c.active; render();
  };
  const actions = (c) => h('div', { className: 'acoes' },
    h('button', { className: 'btn', type: 'button', onclick: () => act({ action: 'link', userId: c.user_id }, `Nova ligação para ${c.email}:`) }, 'Nova ligação'),
    h('button', { className: 'btn', type: 'button', onclick: () => toggle(c) }, c.active ? 'Suspender' : 'Reativar'),
    h('button', { className: 'btn danger', type: 'button', onclick: () => { if (confirm(`Remover a conta de ${c.email}?`)) void act({ action: 'remove', userId: c.user_id }, 'Conta removida.'); } }, 'Remover'));
  // data-rotulo: no telemóvel cada linha vira um cartão e o nome da coluna aparece junto do valor
  const rows = state.clients.map((c) => h('tr', {},
    h('td', {}, h('b', {}, c.church_name || '—'), h('small', {}, c.email)),
    h('td', { 'data-rotulo': 'Plano' }, PLAN_NAMES[c.plan] || c.plan),
    h('td', { 'data-rotulo': 'Acesso' }, h('span', { className: `badge ${c.active ? 'ok' : 'attention'}` }, c.active ? 'Ativo' : 'Suspenso')),
    h('td', { 'data-rotulo': 'Último download' }, c.last_download ? when(c.last_download) : 'ainda não'),
    h('td', {}, actions(c))));
  return [activatedCard(), card('Convidar uma igreja', form, result || null),
    card(`Contas no site (${state.clients.length})`, rows.length ? h('div', { className: 'scroll' }, h('table', { className: 'cartoes' },
      h('thead', {}, h('tr', {}, ['Igreja', 'Plano', 'Acesso', 'Último download', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows))) : empty('Ainda não há clientes. Crie o primeiro convite acima.'))];
}
