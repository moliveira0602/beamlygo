'use strict';
/* global loadClients, clientsView, loadRequests, requestsView, loadBlocks, blockButton, blockedBadge */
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
const TITLES = { geral: 'Visão geral', pedidos: 'Pedidos', instalacoes: 'Instalações', alertas: 'Alertas', atividade: 'Atividade', clientes: 'Clientes' };

const state = { list: [], daily: [], events: [], clients: null, requests: null, blocked: null, filters: { q: '', health: '', presence: '', platform: '', archived: false }, sort: ['last_seen', -1] };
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
  [state.clients, state.requests, state.blocked] = await Promise.all([loadClients(), loadRequests(), loadBlocks()]);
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
const empty = (text) => h('p', { className: 'muted' }, text);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let entering = false; // só a entrada numa vista anima; a atualização automática não repete nada

/** Número que conta até ao valor quando a vista entra. */
function figure(value, suffix = '') {
  const el = h('strong', {}, `${value}${suffix}`);
  if (entering && !still() && value > 0) {
    let start;
    const step = (now) => {
      start ??= now;
      const t = Math.min(1, (now - start) / 900);
      el.textContent = `${Math.round(value * (1 - (1 - t) ** 4))}${suffix}`;
      if (t < 1) requestAnimationFrame(step);
    };
    el.textContent = `0${suffix}`;
    requestAnimationFrame(step);
  }
  return el;
}

const goTo = (filters) => { Object.assign(state.filters, { q: '', health: '', presence: '', platform: '', archived: false }, filters); location.hash = '#instalacoes'; };

/** Anel do estado das instalações: cada fatia leva à lista já filtrada. */
function healthRing(list) {
  const counts = Object.keys(HEALTH).map((k) => [k, list.filter((i) => i.health === k).length]);
  const total = list.length || 1;
  const R = 62;
  const C = 2 * Math.PI * R;
  const gap = counts.filter(([, n]) => n).length > 1 ? 4 : 0;
  let offset = 0;
  const arcs = counts.filter(([, n]) => n).map(([k, n]) => {
    const len = (n / total) * C;
    const arc = svg('circle', { cx: 80, cy: 80, r: R, class: `arc ${k}`, 'stroke-dasharray': `${Math.max(1, len - gap)} ${C}`, 'stroke-dashoffset': -offset }, svg('title', {}, `${HEALTH[k]}: ${n}`));
    offset += len;
    return arc;
  });
  const healthy = Math.round((counts[0][1] / total) * 100);
  return h('div', { className: 'ring-wrap' },
    h('div', { className: 'ring' },
      svg('svg', { viewBox: '0 0 160 160', role: 'img', 'aria-label': counts.map(([k, n]) => `${HEALTH[k]}: ${n}`).join(', ') },
        svg('circle', { cx: 80, cy: 80, r: R, class: 'track' }), svg('g', { transform: 'rotate(-90 80 80)' }, ...arcs)),
      h('div', { className: 'ring-value' }, figure(healthy, '%'), h('span', {}, 'saudáveis'))),
    h('ul', { className: 'legend' }, counts.map(([k, n]) => h('li', {}, h('button', { type: 'button', onclick: () => goTo({ health: k }) },
      h('i', { className: `key ${k}` }), h('span', {}, HEALTH[k]), h('b', {}, String(n)))))));
}

const initials = (text) => {
  const words = text.split(/\s+/).filter((w) => !/^(igreja|instalação|comunidade|congregação|de|da|do)$/i.test(w));
  return (words.length > 1 ? words[0][0] + words.at(-1)[0] : (words[0] || text).slice(0, 2)).toUpperCase();
};

/** Todas as instalações de relance: a cor é o estado, o pulso é "ligada agora". */
function fleet(list) {
  return h('div', { className: 'fleet' }, list.slice(0, 200).map((i, k) => {
    const el = h('button', { type: 'button', className: `node ${i.health} ${presence(i)}`, onclick: () => open(i.id),
      'aria-label': `${name(i)}: ${HEALTH[i.health]}, ${PRESENCE[presence(i)]}` },
      h('span', { className: 'initials' }, initials(name(i))),
      h('span', { className: 'tip' }, h('b', {}, name(i)), h('small', {}, `${HEALTH[i.health]} · ${ago(i.last_seen)}`)));
    el.style.setProperty('--n', String(Math.min(k, 24)));
    return el;
  }));
}

function hero(list) {
  const n = (fn) => list.filter(fn).length;
  const online = n((i) => presence(i) === 'online');
  const stat = (label, value, live) => h('div', { className: 'stat' }, figure(value), h('span', {}, live && value > 0 ? h('i', { className: 'live' }) : null, label));
  return h('section', { className: 'card hero' }, healthRing(list),
    h('div', { className: 'hero-main' },
      h('div', { className: 'stats' },
        stat(list.length === 1 ? 'instalação' : 'instalações', list.length),
        stat('ligadas agora', online, true),
        stat('ativas em 7 dias', n((i) => ['online', 'recent'].includes(presence(i)))),
        stat('novas em 7 dias', n((i) => Date.now() - new Date(i.first_seen) < 7 * 864e5))),
      h('h2', {}, 'Cada instalação'), fleet(list)));
}

/** Barras empilhadas por dia, com leitura ao passar o rato ou com as setas, e tabela. */
function chart() {
  const days = state.daily.map((d) => ({ day: d.day, bad: Number(d.with_problems), ok: Number(d.active) - Number(d.with_problems) }));
  if (!days.length) return empty('Sem dados.');
  const top = Math.max(4, Math.ceil(Math.max(...days.map((d) => d.ok + d.bad)) / 4) * 4);
  const W = 600, H = 190, left = 26, base = 164, step = (W - left) / days.length, bw = Math.max(4, step - 5);
  const y = (v) => (v / top) * 150;
  const date = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' });
  const bar = (x, from, size, cls, round) => {
    const yTop = base - from - size, r = round ? Math.min(4, size, bw / 2) : 0;
    return svg('path', { class: cls, d: `M${x} ${yTop + size}V${yTop + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${yTop + size}Z` });
  };
  const grid = [0, 1, 2, 3, 4].flatMap((k) => {
    const gy = base - (150 * k) / 4;
    return [svg('line', { x1: left, x2: W, y1: gy, y2: gy, class: 'gridline' }), svg('text', { x: 0, y: gy + 3 }, String((top * k) / 4))];
  });
  const cols = days.map((d, k) => {
    const x = left + k * step + (step - bw) / 2;
    const g = svg('g', { class: 'col' });
    if (d.ok) g.append(bar(x, 0, y(d.ok), 'ok', !d.bad));
    if (d.bad) g.append(bar(x, y(d.ok) + (d.ok ? 2 : 0), Math.max(2, y(d.bad) - (d.ok ? 2 : 0)), 'attention', true));
    g.style.setProperty('--n', String(k));
    return g;
  });
  const ticks = [0, Math.floor(days.length / 2), days.length - 1].map((k, j) => svg('text', { x: left + k * step + step / 2, y: H - 6, 'text-anchor': ['start', 'middle', 'end'][j] }, date(days[k].day)));
  const tip = h('div', { className: 'chart-tip', hidden: true });
  const el = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', tabindex: '0', role: 'img', 'aria-label': 'Instalações ativas por dia. Use as setas para ler cada dia.' }, ...grid, ...cols, ...ticks);
  let at = days.length - 1;
  const show = (k) => {
    at = Math.max(0, Math.min(days.length - 1, k));
    const d = days[at];
    cols.forEach((c, j) => c.classList.toggle('dim', j !== at));
    tip.replaceChildren(h('b', {}, date(d.day)), h('span', {}, h('i', { className: 'key ok' }), `${d.ok} sem avisos`), h('span', {}, h('i', { className: 'key attention' }), `${d.bad} com avisos`));
    tip.hidden = false;
    tip.style.left = `${((left + at * step + step / 2) / W) * 100}%`;
    tip.classList.toggle('flip', at > days.length / 2);
  };
  const hide = () => { tip.hidden = true; cols.forEach((c) => c.classList.remove('dim')); };
  el.addEventListener('pointermove', (e) => { const box = el.getBoundingClientRect(); show(Math.floor((((e.clientX - box.left) / box.width) * W - left) / step)); });
  el.addEventListener('pointerleave', hide);
  el.addEventListener('focus', () => show(at));
  el.addEventListener('blur', hide);
  el.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(at + (e.key === 'ArrowLeft' ? -1 : 1)); } });
  return h('div', {}, h('div', { className: 'chart-box' }, el, tip),
    h('div', { className: 'chart-foot' }, h('span', {}, h('i', { className: 'key ok' }), 'Sem avisos'), h('span', {}, h('i', { className: 'key attention' }), 'Com avisos')),
    h('details', {}, h('summary', {}, 'Ver em tabela'), h('div', { className: 'scroll short' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Dia', 'Sem avisos', 'Com avisos'].map((t) => h('th', {}, t)))),
      h('tbody', {}, [...days].reverse().map((d) => h('tr', {}, h('td', {}, date(d.day)), h('td', {}, String(d.ok)), h('td', {}, String(d.bad)))))))));
}

function distribution(key, label = (v) => v) {
  const count = new Map();
  for (const i of active()) count.set(i[key] || '—', (count.get(i[key] || '—') || 0) + 1);
  const total = active().length || 1;
  if (!count.size) return empty('Sem dados.');
  return h('ul', { className: 'dist' }, [...count].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([v, n], k) => {
    const fill = h('i');
    fill.style.setProperty('--w', String(n / total));
    fill.style.setProperty('--n', String(k));
    return h('li', {}, h('span', {}, label(v)), h('div', { className: 'meter' }, fill), h('b', {}, String(n)), h('small', {}, `${Math.round((n / total) * 100)}%`));
  }));
}

function table(rows, columns, sortable = false) {
  return h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, columns.map(([title, , key]) => h('th', {}, sortable && key
      ? h('button', { className: 'link', type: 'button', onclick: () => { state.sort = [key, state.sort[0] === key ? -state.sort[1] : 1]; render(); } }, title + (state.sort[0] === key ? (state.sort[1] > 0 ? ' ↑' : ' ↓') : ''))
      : title)))),
    h('tbody', {}, rows.map((i, k) => {
      const tr = h('tr', { onclick: () => open(i.id) }, columns.map(([, cell]) => h('td', {}, cell(i))));
      tr.style.setProperty('--n', String(Math.min(k, 12)));
      return tr;
    }))));
}
const COLUMNS = [
  ['Instalação', (i) => [h('button', { className: 'link strong', type: 'button' }, name(i)), h('small', {}, i.city || i.id.slice(0, 8))], 'church_name'],
  ['Estado', (i) => [badge(i.health), ' ', blockedBadge(i.id)], 'health'],
  ['Último sinal', (i) => [h('span', { className: `dot ${presence(i)}` }), ago(i.last_seen)], 'last_seen'],
  ['Versão', (i) => [i.app_version, i.app_version !== latest() && h('span', { className: 'badge old' }, 'antiga')], 'app_version'],
  ['Sistema', (i) => `${OS[i.platform] || i.platform} ${i.arch}`, 'platform'],
  ['Disco livre', (i) => (i.metrics.diskFreeGb === undefined ? '—' : `${i.metrics.diskFreeGb} GB`)],
];

// ───────── Vistas ─────────
function overview() {
  const list = active();
  if (!state.list.length) return [card('Ainda não há instalações', empty('Aparecem aqui quando uma igreja aceitar partilhar o estado nas Configurações da app.'))];
  const rank = { critical: 0, attention: 1 };
  const problems = list.filter((i) => i.health !== 'ok').sort((a, b) => rank[a.health] - rank[b.health]);
  return [
    hero(list),
    h('div', { className: 'split' },
      card('Atividade nos últimos 30 dias', chart()),
      card('Acabou de acontecer', timeline(state.events.slice(0, 5), true))),
    h('div', { className: 'trio' },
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
  // também depois de um separador dentro do valor: há folhas de cálculo que partem a célula por aí
  const cell = (v) => {
    const s = String(v ?? '').replace(/([,;\t\r\n] *)(?=[=+\-@])/g, "$1'");
    return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`;
  };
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

const VIEWS = { pedidos: () => requestsView(), clientes: () => clientsView(), geral: overview, instalacoes: installations, alertas: alerts, atividade: () => [card('Últimos 100 acontecimentos', timeline(state.events, true))] };
let settle;
function moveMarker() {
  const link = document.querySelector('nav a[aria-current]');
  const marker = $('marcador');
  if (!link || !marker) return;
  marker.style.transform = `translate(${link.offsetLeft}px, ${link.offsetTop}px)`;
  marker.style.width = `${link.offsetWidth}px`;
  marker.style.height = `${link.offsetHeight}px`;
}
function render(animate = false) {
  const view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'geral';
  $('titulo').textContent = TITLES[view];
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === `#${view}`);
  moveMarker();
  const count = active().filter((i) => i.health !== 'ok').length;
  $('n-alertas').hidden = !count;
  $('n-alertas').textContent = String(count);
  const waiting = (state.requests || []).filter((r) => r.status === 'pending').length;
  $('n-pedidos').hidden = !waiting;
  $('n-pedidos').textContent = String(waiting);
  entering = animate;
  if (animate) {
    clearTimeout(settle);
    document.body.classList.add('anima');
    settle = setTimeout(() => document.body.classList.remove('anima'), 1600);
  }
  const blocks = VIEWS[view]();
  blocks.forEach((b, k) => b.style.setProperty('--n', String(k)));
  $('vista').replaceChildren(...blocks);
  entering = false;
}

// ───────── Detalhe ─────────
function closeDetail() {
  const dialog = $('detalhe');
  if (still()) return dialog.close();
  dialog.classList.add('saindo');
  setTimeout(() => { dialog.classList.remove('saindo'); dialog.close(); }, 180);
}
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
    closeDetail();
    render();
  };
  const facts = (pairs) => h('dl', {}, pairs.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v === undefined || v === null || v === '' ? '—' : String(v))]));
  const m = i.metrics;
  dialog.replaceChildren(
    h('header', {}, h('div', {}, h('h2', {}, name(i)), badge(i.health), ' ', h('span', { className: `dot ${presence(i)}` }), ago(i.last_seen)), h('button', { className: 'btn', type: 'button', onclick: () => closeDetail() }, 'Fechar')),
    card('Diagnóstico', i.issues.length ? h('ul', { className: 'issues' }, i.issues.map((c) => h('li', {}, h('b', {}, ISSUES[c]?.[0] || c), h('span', {}, ISSUES[c]?.[1] || '')))) : empty('Sem problemas no último envio.')),
    card('Igreja', facts([['Nome', i.church_name], ['Cidade', i.city], ['Responsável', i.contact_name], ['Email', i.contact_email]])),
    card('Equipamento', facts([['Versão', i.app_version], ['Sistema', `${OS[i.platform] || i.platform} ${i.os_release} ${i.arch}`], ['Idioma', i.locale], ['Modo', i.usage_mode], ['Primeiro sinal', when(i.first_seen)], ['Último sinal', when(i.last_seen)], ['ID', i.id]])),
    card('Utilização', facts([['Cultos', m.services], ['Músicas', m.songs], ['Ficheiros', m.media], ['Ficheiros em falta', m.mediaMissing], ['Disco livre (GB)', m.diskFreeGb], ['Ecrãs ligados', m.displays], ['Telemóveis ligados', m.remoteClients], ['Aberta há (min)', m.uptimeMinutes]])),
    card('Gestão', h('label', {}, 'Nome no painel', label), h('label', {}, 'Notas internas', notes),
      h('div', { className: 'acoes' },
        h('button', { className: 'btn primary', type: 'button', onclick: () => save({ admin_label: label.value.trim() || null, admin_notes: notes.value.trim() || null }) }, 'Guardar'),
        h('button', { className: 'btn', type: 'button', onclick: () => save({ archived: !i.archived }).then(() => closeDetail()) }, i.archived ? 'Repor' : 'Arquivar'),
        blockButton(id, name(i)),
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
  state.events = state.list.map((i, k) => ({ installation_id: i.id, at: new Date(Date.now() - k * 5e7).toISOString(), kind: k % 2 ? 'health' : 'registered', detail: k % 2 ? { from: i.health === 'ok' ? 'attention' : 'ok', to: i.health } : { version: i.app_version } }));
}

async function refresh(animate = false) {
  $('atualizar').classList.add('girar');
  try {
    await load();
    say('');
    $('atualizado').textContent = `${DEMO ? 'DADOS DE EXEMPLO · ' : ''}Atualizado às ${new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`;
    render(animate);
  } catch { say('Não foi possível ler os dados. Confirme a ligação e se o SQL foi aplicado no Supabase.'); }
  setTimeout(() => $('atualizar').classList.remove('girar'), 600);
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
  $('atualizar').addEventListener('click', () => refresh(true));
  $('detalhe').addEventListener('click', (e) => { if (e.target === $('detalhe') && e.offsetX < 0) closeDetail(); });
  $('detalhe').addEventListener('cancel', (e) => { e.preventDefault(); closeDetail(); });
  addEventListener('hashchange', () => render(true));
  addEventListener('resize', moveMarker);
  await refresh(true);
  // atualiza sozinho, sem interromper quem está a escrever num filtro ou num detalhe
  setInterval(() => { if (!document.hidden && !$('detalhe').open && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) void refresh(); }, 60_000);
}
void start();
