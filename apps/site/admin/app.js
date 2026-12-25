'use strict';
/* Painel do Beamly. Tudo o que vem das instalações é texto de terceiros: entra na página só por textContent. */

const cfg = window.BEAMLY_SUPABASE || {};
// Dados de exemplo, apenas neste computador (…/admin/?demo), para ver o painel sem Supabase.
const DEMO = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('demo');
const sb = !DEMO && cfg.url ? window.supabase.createClient(cfg.url, cfg.publishableKey) : null;

const ISSUES = {
  db_integrity: ['Base de dados com problema de integridade', 'Pedir para não usar no culto e restaurar uma cópia de segurança.'],
  disk_critical: ['Disco quase cheio (menos de 1 GB)', 'Libertar espaço antes do próximo culto.'],
  disk_low: ['Pouco espaço em disco (menos de 5 GB)', 'Sugerir libertar espaço.'],
  media_missing: ['Ficheiros de fundo em falta', 'Adicionar de novo os fundos na Multimédia.'],
  recovery_pending: ['Um culto terminou de forma inesperada', 'Perguntar o que aconteceu e confirmar a versão.'],
};
const HEALTH = { ok: 'Saudável', attention: 'Atenção', critical: 'Crítico' };
const PRESENCE = { online: 'Ligada agora', recent: 'Últimos 7 dias', idle: 'Últimos 30 dias', inactive: 'Sem sinal há 30+ dias' };
const OS = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
const TITLES = { geral: 'Visão geral', instalacoes: 'Instalações', alertas: 'Alertas', atividade: 'Atividade' };

const state = { list: [], daily: [], events: [], filters: { q: '', health: '', presence: '', platform: '', archived: false }, sort: ['last_seen', -1] };
const $ = (id) => document.getElementById(id);

/** Cria um elemento. Texto entra sempre como nó de texto. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
function svg(tag, attrs, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

const ago = (iso) => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 90) return 'agora mesmo';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} d`;
};
const when = (iso) => new Date(iso).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });
const presence = (i) => { const d = (Date.now() - new Date(i.last_seen)) / 864e5; return d < 15 / 1440 ? 'online' : d < 7 ? 'recent' : d < 30 ? 'idle' : 'inactive'; };
const name = (i) => i.admin_label || i.church_name || `Instalação ${i.id.slice(0, 8)}`;
const byVersion = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const latest = () => state.list.map((i) => i.app_version).sort(byVersion).at(-1) || '';
const active = () => state.list.filter((i) => !i.archived);
const badge = (health) => h('span', { className: `badge ${health}` }, HEALTH[health] || health);
const say = (text) => { $('msg').textContent = text; $('msg').className = text ? 'erro' : ''; };

// ───────── Dados ─────────
async function all(table, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select('*').order(order, { ascending: false }).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
async function load() {
  if (DEMO) return demo();
  const [list, daily, events] = await Promise.all([
    all('installations', 'last_seen'),
    sb.rpc('daily_activity', { p_days: 30 }),
    sb.from('events').select('*').order('at', { ascending: false }).limit(100),
  ]);
  if (daily.error || events.error) throw daily.error || events.error;
  Object.assign(state, { list, daily: daily.data, events: events.data });
}
async function historyOf(id) {
  if (DEMO) return { reports: Array.from({ length: 12 }, (_, k) => ({ at: new Date(Date.now() - k * 6e5).toISOString(), health: 'ok', app_version: '0.10.2', metrics: { diskFreeGb: 40 } })), events: state.events.filter((e) => e.installation_id === id) };
  const [r, e] = await Promise.all([
    sb.from('reports').select('*').eq('installation_id', id).order('at', { ascending: false }).limit(50),
    sb.from('events').select('*').eq('installation_id', id).order('at', { ascending: false }).limit(30),
  ]);
  if (r.error || e.error) throw r.error || e.error;
  return { reports: r.data, events: e.data };
}

// ───────── Peças ─────────
const card = (title, ...body) => h('section', { className: 'card' }, h('h2', {}, title), ...body);
const kpi = (label, value, note, tone = '') => h('div', { className: `card kpi ${tone}` }, h('span', {}, label), h('strong', {}, String(value)), h('small', {}, note));
const empty = (text) => h('p', { className: 'muted' }, text);

function chart() {
  const max = Math.max(1, ...state.daily.map((d) => Number(d.active)));
  const bars = state.daily.flatMap((d, k) => {
    const x = k * 20 + 4;
    const a = (Number(d.active) / max) * 130;
    const p = (Number(d.with_problems) / max) * 130;
    const tip = svg('title', {}, `${d.day}: ${d.active} ativas, ${d.with_problems} com avisos`);
    return [svg('g', {}, tip, svg('rect', { x, y: 140 - a, width: 13, height: a, rx: 2, class: 'bar' }), svg('rect', { x, y: 140 - p, width: 13, height: p, rx: 2, class: 'bar warn' }))];
  });
  return svg('svg', { viewBox: `0 0 ${state.daily.length * 20 + 4} 142`, class: 'chart', role: 'img', 'aria-label': `Instalações ativas por dia; máximo ${max}` }, ...bars);
}
function distribution(key, label = (v) => v) {
  const count = new Map();
  for (const i of active()) count.set(i[key] || '—', (count.get(i[key] || '—') || 0) + 1);
  const total = active().length || 1;
  if (!count.size) return empty('Sem dados.');
  return h('ul', { className: 'dist' }, [...count].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([v, n]) =>
    h('li', {}, h('span', {}, label(v)), h('progress', { max: total, value: n }), h('b', {}, String(n)))));
}

function table(rows, columns, sortable = false) {
  return h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, columns.map(([title, , key]) => h('th', {}, sortable && key
      ? h('button', { className: 'link', type: 'button', onclick: () => { state.sort = [key, state.sort[0] === key ? -state.sort[1] : 1]; render(); } }, title + (state.sort[0] === key ? (state.sort[1] > 0 ? ' ↑' : ' ↓') : ''))
      : title)))),
    h('tbody', {}, rows.map((i) => h('tr', { onclick: () => open(i.id) }, columns.map(([, cell]) => h('td', {}, cell(i))))))));
}
const COLUMNS = [
  ['Instalação', (i) => [h('button', { className: 'link strong', type: 'button' }, name(i)), h('small', {}, i.city || i.id.slice(0, 8))], 'church_name'],
  ['Estado', (i) => badge(i.health), 'health'],
  ['Último sinal', (i) => [h('span', { className: `dot ${presence(i)}` }), ago(i.last_seen)], 'last_seen'],
  ['Versão', (i) => [i.app_version, i.app_version !== latest() && h('span', { className: 'badge old' }, 'antiga')], 'app_version'],
  ['Sistema', (i) => `${OS[i.platform] || i.platform} ${i.arch}`, 'platform'],
  ['Disco livre', (i) => (i.metrics.diskFreeGb === undefined ? '—' : `${i.metrics.diskFreeGb} GB`)],
];

// ───────── Vistas ─────────
function overview() {
  const list = active();
  const n = (fn) => list.filter(fn).length;
  const week = n((i) => Date.now() - new Date(i.first_seen) < 7 * 864e5);
  const problems = list.filter((i) => i.health !== 'ok').sort((a, b) => (b.health === 'critical') - (a.health === 'critical'));
  if (!state.list.length) return [card('Ainda não há instalações', empty('Aparecem aqui quando uma igreja aceitar partilhar o estado nas Configurações da app.'))];
  return [
    h('div', { className: 'kpis' },
      kpi('Instalações', list.length, `${week} ${week === 1 ? 'nova' : 'novas'} nos últimos 7 dias`),
      kpi('Ligadas agora', n((i) => presence(i) === 'online'), `${n((i) => ['online', 'recent'].includes(presence(i)))} ativas nos últimos 7 dias`),
      kpi('Saudáveis', list.length ? `${Math.round((n((i) => i.health === 'ok') / list.length) * 100)}%` : '—', `${n((i) => i.health === 'ok')} de ${list.length}`, 'good'),
      kpi('Com atenção', n((i) => i.health === 'attention'), 'no último envio', 'warn'),
      kpi('Críticas', n((i) => i.health === 'critical'), 'precisam de contacto', 'bad')),
    h('div', { className: 'grid' },
      card('Instalações ativas por dia (30 dias)', chart(), h('p', { className: 'muted small' }, 'Verde: ativas. Âmbar: com avisos.')),
      card('Versões em uso', distribution('app_version')),
      card('Sistemas', distribution('platform', (v) => OS[v] || v)),
      card('Idiomas', distribution('locale'))),
    card('A precisar de atenção', problems.length ? table(problems.slice(0, 8), COLUMNS) : empty('Nenhuma instalação com avisos.')),
  ];
}

function filtered() {
  const { q, health, presence: p, platform, archived } = state.filters;
  const [key, dir] = state.sort;
  const needle = q.trim().toLowerCase();
  return state.list.filter((i) => i.archived === archived && (!health || i.health === health) && (!p || presence(i) === p) && (!platform || i.platform === platform)
    && (!needle || [name(i), i.church_name, i.city, i.contact_name, i.contact_email, i.id, i.app_version].some((v) => String(v || '').toLowerCase().includes(needle))))
    .sort((a, b) => dir * byVersion(String((key === 'church_name' ? name(a) : a[key]) ?? ''), String((key === 'church_name' ? name(b) : b[key]) ?? '')));
}
function exportCsv() {
  // o prefixo ' impede que uma folha de cálculo execute texto vindo de uma instalação como fórmula
  const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`; };
  const rows = [['Instalação', 'Igreja', 'Cidade', 'Responsável', 'Email', 'Estado', 'Avisos', 'Versão', 'Sistema', 'Primeiro sinal', 'Último sinal', 'ID'],
    ...filtered().map((i) => [name(i), i.church_name, i.city, i.contact_name, i.contact_email, HEALTH[i.health], i.issues.join(' '), i.app_version, OS[i.platform] || i.platform, i.first_seen, i.last_seen, i.id])];
  const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv' })), download: 'beamly-instalacoes.csv' });
  a.click();
  URL.revokeObjectURL(a.href);
}
function installations() {
  const results = h('div');
  const paint = () => {
    const rows = filtered();
    results.replaceChildren(h('p', { className: 'muted small' }, `${rows.length} instalação(ões)`), rows.length ? table(rows, COLUMNS, true) : empty('Nada corresponde a estes filtros.'));
  };
  const select = (key, label, options) => h('select', { 'aria-label': label, onchange: (e) => { state.filters[key] = e.target.value; paint(); } },
    [['', label], ...options].map(([value, text]) => h('option', { value, selected: state.filters[key] === value }, text)));
  paint();
  return [card('Todas as instalações',
    h('div', { className: 'filtros' },
      h('input', { type: 'search', placeholder: 'Procurar igreja, cidade, email, versão…', value: state.filters.q, 'aria-label': 'Procurar', oninput: (e) => { state.filters.q = e.target.value; paint(); } }),
      select('health', 'Todos os estados', Object.entries(HEALTH)),
      select('presence', 'Qualquer atividade', Object.entries(PRESENCE)),
      select('platform', 'Todos os sistemas', Object.entries(OS)),
      h('label', {}, h('input', { type: 'checkbox', checked: state.filters.archived, onchange: (e) => { state.filters.archived = e.target.checked; paint(); } }), ' Arquivadas'),
      h('button', { className: 'btn', type: 'button', onclick: exportCsv }, 'Exportar CSV')),
    results)];
}

function alerts() {
  const groups = Object.entries(ISSUES).map(([code, info]) => [code, info, active().filter((i) => i.issues.includes(code))]).filter(([, , l]) => l.length);
  const silent = active().filter((i) => presence(i) === 'inactive');
  const out = groups.map(([, [title, action], list]) => card(`${title} (${list.length})`, h('p', { className: 'muted' }, `O que fazer: ${action}`), table(list, COLUMNS)));
  if (silent.length) out.push(card(`Sem sinal há 30 dias ou mais (${silent.length})`, h('p', { className: 'muted' }, 'O que fazer: perguntar se ainda usam o Beamly.'), table(silent, COLUMNS)));
  return out.length ? out : [card('Tudo em ordem', empty('Nenhum alerta neste momento.'))];
}

const describe = (e) => e.kind === 'registered' ? `Nova instalação (${e.detail.version || '?'})`
  : e.kind === 'version' ? `Atualizou de ${e.detail.from || '?'} para ${e.detail.to || '?'}`
    : `Estado: ${HEALTH[e.detail.from] || e.detail.from} → ${HEALTH[e.detail.to] || e.detail.to}`;
const timeline = (events, withName) => events.length ? h('ul', { className: 'timeline' }, events.map((e) => {
  const i = state.list.find((x) => x.id === e.installation_id);
  return h('li', {}, h('time', {}, when(e.at)), withName && i ? h('button', { className: 'link strong', type: 'button', onclick: () => open(i.id) }, name(i)) : null, h('span', {}, describe(e)));
})) : empty('Sem acontecimentos.');

const VIEWS = { geral: overview, instalacoes: installations, alertas: alerts, atividade: () => [card('Últimos 100 acontecimentos', timeline(state.events, true))] };
function render() {
  const view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'geral';
  $('titulo').textContent = TITLES[view];
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === `#${view}`);
  const count = active().filter((i) => i.health !== 'ok').length;
  $('n-alertas').hidden = !count;
  $('n-alertas').textContent = String(count);
  $('vista').replaceChildren(...VIEWS[view]());
}

// ───────── Detalhe ─────────
async function open(id) {
  const i = state.list.find((x) => x.id === id);
  const dialog = $('detalhe');
  if (!i) return;
  const hist = h('div', {}, empty('A carregar histórico…'));
  const note = h('p', { role: 'status', className: 'muted small' });
  const label = h('input', { value: i.admin_label || '', maxLength: 120, placeholder: i.church_name || 'Nome para reconhecer esta instalação' });
  const notes = h('textarea', { value: i.admin_notes || '', maxLength: 4000, rows: 4, placeholder: 'Contactos feitos, combinado, pendentes…' });
  const save = async (patch) => {
    if (!DEMO) {
      const { error } = await sb.from('installations').update(patch).eq('id', id);
      if (error) { note.textContent = 'Não foi possível guardar.'; return; }
    }
    Object.assign(i, patch);
    note.textContent = 'Guardado.';
    render();
  };
  const remove = async () => {
    if (!confirm(`Apagar "${name(i)}" e todo o seu histórico? Se a app continuar ligada, volta a registar-se.`)) return;
    if (!DEMO) {
      const { error } = await sb.from('installations').delete().eq('id', id);
      if (error) { note.textContent = 'Não foi possível apagar.'; return; }
    }
    state.list = state.list.filter((x) => x.id !== id);
    dialog.close();
    render();
  };
  const facts = (pairs) => h('dl', {}, pairs.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v === undefined || v === null || v === '' ? '—' : String(v))]));
  const m = i.metrics;
  dialog.replaceChildren(
    h('header', {}, h('div', {}, h('h2', {}, name(i)), badge(i.health), ' ', h('span', { className: `dot ${presence(i)}` }), ago(i.last_seen)), h('button', { className: 'btn', type: 'button', onclick: () => dialog.close() }, 'Fechar')),
    card('Diagnóstico', i.issues.length ? h('ul', { className: 'issues' }, i.issues.map((c) => h('li', {}, h('b', {}, ISSUES[c]?.[0] || c), h('span', {}, ISSUES[c]?.[1] || '')))) : empty('Sem problemas no último envio.')),
    card('Igreja', facts([['Nome', i.church_name], ['Cidade', i.city], ['Responsável', i.contact_name], ['Email', i.contact_email]])),
    card('Equipamento', facts([['Versão', i.app_version], ['Sistema', `${OS[i.platform] || i.platform} ${i.os_release} ${i.arch}`], ['Idioma', i.locale], ['Modo', i.usage_mode], ['Primeiro sinal', when(i.first_seen)], ['Último sinal', when(i.last_seen)], ['ID', i.id]])),
    card('Utilização', facts([['Cultos', m.services], ['Músicas', m.songs], ['Ficheiros', m.media], ['Ficheiros em falta', m.mediaMissing], ['Disco livre (GB)', m.diskFreeGb], ['Ecrãs ligados', m.displays], ['Telemóveis ligados', m.remoteClients], ['Aberta há (min)', m.uptimeMinutes]])),
    card('Gestão', h('label', {}, 'Nome no painel', label), h('label', {}, 'Notas internas', notes),
      h('div', { className: 'acoes' },
        h('button', { className: 'btn primary', type: 'button', onclick: () => save({ admin_label: label.value.trim() || null, admin_notes: notes.value.trim() || null }) }, 'Guardar'),
        h('button', { className: 'btn', type: 'button', onclick: () => save({ archived: !i.archived }).then(() => dialog.close()) }, i.archived ? 'Repor' : 'Arquivar'),
        h('button', { className: 'btn danger', type: 'button', onclick: remove }, 'Apagar')), note),
    card('Histórico', hist));
  dialog.showModal();
  try {
    const { reports, events } = await historyOf(id);
    hist.replaceChildren(timeline(events, false), h('h3', {}, 'Últimos envios'), reports.length ? h('div', { className: 'scroll' }, h('table', {},
      h('tbody', {}, reports.map((r) => h('tr', {}, h('td', {}, when(r.at)), h('td', {}, badge(r.health)), h('td', {}, r.app_version), h('td', {}, `${r.metrics.diskFreeGb ?? '—'} GB`)))))) : empty('Sem envios guardados.'));
  } catch { hist.replaceChildren(empty('Não foi possível carregar o histórico.')); }
}

// ───────── Arranque ─────────
function demo() {
  const make = (k, church, city, health, issues, minutes, version, platform) => ({
    id: `${k}${k}${k}${k}0000-demo-0000-0000-000000000000`, church_name: church, city, contact_name: 'Contacto de exemplo', contact_email: 'exemplo@example.org', app_version: version, platform, os_release: platform === 'win32' ? '10.0.26100' : '25.0', arch: platform === 'win32' ? 'x64' : 'arm64', locale: k % 2 ? 'pt-BR' : 'pt-PT', usage_mode: 'church', health, issues,
    metrics: { services: 4 + k, songs: 30 * k, media: 12, mediaMissing: issues.includes('media_missing') ? 2 : 0, diskFreeGb: issues.includes('disk_low') ? 3.2 : 84, displays: minutes < 15 ? 1 : 0, remoteClients: 0, uptimeMinutes: 42 },
    first_seen: new Date(Date.now() - k * 4 * 864e5).toISOString(), last_seen: new Date(Date.now() - minutes * 6e4).toISOString(), admin_label: null, admin_notes: null, archived: false,
  });
  state.list = [
    make(1, 'Igreja Exemplo Central', 'Lisboa', 'ok', [], 3, '0.10.2', 'darwin'), make(2, 'Comunidade Exemplo', 'Porto', 'attention', ['disk_low'], 200, '0.10.2', 'win32'),
    make(3, 'Igreja Exemplo do Vale', 'Braga', 'critical', ['db_integrity'], 1500, '0.10.1', 'win32'), make(4, null, null, 'ok', [], 8, '0.10.2', 'win32'),
    make(5, 'Igreja Exemplo Norte', 'Recife', 'attention', ['media_missing'], 9000, '0.10.1', 'darwin'), make(6, 'Congregação Exemplo', 'Coimbra', 'ok', [], 60000, '0.9.0', 'darwin'),
  ];
  state.daily = Array.from({ length: 30 }, (_, k) => ({ day: new Date(Date.now() - (29 - k) * 864e5).toISOString().slice(0, 10), active: (k % 7 === 6 ? 5 : 1 + (k % 3)), with_problems: k % 7 === 6 ? 2 : 0 }));
  state.events = state.list.map((i, k) => ({ installation_id: i.id, at: new Date(Date.now() - k * 5e7).toISOString(), kind: k % 2 ? 'health' : 'registered', detail: k % 2 ? { from: 'ok', to: i.health } : { version: i.app_version } }));
}

async function refresh() {
  try {
    await load();
    say('');
    $('atualizado').textContent = `${DEMO ? 'DADOS DE EXEMPLO · ' : ''}Atualizado às ${new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`;
    render();
  } catch { say('Não foi possível ler os dados. Confirme a ligação e se o SQL foi aplicado no Supabase.'); }
}

async function start() {
  if (!DEMO) {
    if (!sb) return location.replace('../entrar.html');
    const { data } = await sb.auth.getSession();
    if (!data.session) return location.replace('../entrar.html');
    const { data: admin } = await sb.from('admins').select('user_id').eq('user_id', data.session.user.id).maybeSingle();
    if (!admin) {
      $('vista').replaceChildren(card('Sem acesso', empty('Esta conta não é de administrador.')));
      $('sair').addEventListener('click', () => sb.auth.signOut().then(() => location.replace('../entrar.html')));
      return;
    }
    $('quem').textContent = data.session.user.email;
    sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') location.replace('../entrar.html'); });
  }
  $('sair').addEventListener('click', () => (sb ? sb.auth.signOut() : location.replace('../entrar.html')));
  $('atualizar').addEventListener('click', refresh);
  addEventListener('hashchange', render);
  await refresh();
  // atualiza sozinho, sem interromper quem está a escrever num filtro ou num detalhe
  setInterval(() => { if (!document.hidden && !$('detalhe').open && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) void refresh(); }, 60_000);
}
void start();
