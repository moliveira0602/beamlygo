import { BrowserWindow, screen, session, type Display } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** O que um monitor mostra. */
export const SCREEN_ROLES = ['public', 'pastor', 'band', 'timer', 'off'] as const;
export type ScreenRole = (typeof SCREEN_ROLES)[number];
const STAGE_ROLE_LAYOUT = { pastor: 'pastor', band: 'musician', timer: 'clock' } as const;

export interface OutputInfo { id: number; label: string; primary: boolean; width: number; height: number; scale: number; open: boolean; role: ScreenRole }
interface Saved { id: number; label: string; role: ScreenRole }

export function lockDownSession(ses: Electron.Session, origin: () => string) {
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  // Bloqueia qualquer pedido que não seja ao servidor local (o Display nunca depende de CDNs).
  ses.webRequest.onBeforeRequest((details, cb) => {
    const u = details.url;
    const ok = u.startsWith(origin()) || u.startsWith('devtools://') || u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('ws://127.0.0.1') || u.startsWith('http://127.0.0.1');
    cb({ cancel: !ok });
  });
}

export function hardenWebContents(wc: Electron.WebContents, origin: () => string) {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(origin())) e.preventDefault(); });
  wc.on('will-attach-webview', (e) => e.preventDefault());
}

// ── Estado da janela (posição/tamanho) ──
interface Bounds { x?: number; y?: number; width: number; height: number; maximized?: boolean }
const stateFile = (dir: string) => join(dir, 'window-state.json');
export function loadBounds(dir: string): Bounds {
  try {
    const b = JSON.parse(readFileSync(stateFile(dir), 'utf-8')) as Bounds;
    const visible = screen.getAllDisplays().some((d) => b.x !== undefined && b.y !== undefined && b.x >= d.bounds.x - 50 && b.x < d.bounds.x + d.bounds.width - 100 && b.y >= d.bounds.y - 20 && b.y < d.bounds.y + d.bounds.height - 100);
    if (b.width >= 900 && b.height >= 600 && (visible || b.x === undefined)) return b;
  } catch { /* primeira execução */ }
  return { width: 1440, height: 900 };
}
export function saveBounds(dir: string, win: BrowserWindow) {
  if (win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try { writeFileSync(stateFile(dir), JSON.stringify({ ...b, maximized: win.isMaximized() })); } catch { /* disco cheio: não bloquear */ }
}

// ── Saídas de projeção (uma janela por monitor) ──
export class Outputs {
  private wins = new Map<number, BrowserWindow>();
  private kinds = new Map<number, ScreenRole>(); // função com que cada janela está aberta
  private wanted = new Set<number>(); // saídas que o utilizador quer abertas (reabrem se o monitor voltar)
  private saved: Saved[] = [];
  margin = 0;
  constructor(private readonly origin: () => string, private readonly onChange: () => void, private readonly onKey: (key: string) => void, private readonly partitions: { display: string; stage: string }, private readonly dataDir: string) {
    try { this.saved = (JSON.parse(readFileSync(join(dataDir, 'screens.json'), 'utf-8')) as Saved[]).filter((s) => SCREEN_ROLES.includes(s.role)); } catch { /* primeira execução */ }
    screen.on('display-added', (_e, d) => { if (this.wanted.has(d.id)) this.open(d.id); this.onChange(); });
    screen.on('display-removed', (_e, d) => { this.wins.get(d.id)?.destroy(); this.wins.delete(d.id); this.onChange(); });
    screen.on('display-metrics-changed', (_e, d) => { const w = this.wins.get(d.id); if (w) w.setBounds(d.bounds); this.onChange(); });
  }

  /** A função guardada para este monitor: pelo identificador ou, se o sistema o mudou, pelo nome (quando é único). */
  private savedRole(d: Display): ScreenRole | null {
    const byId = this.saved.find((s) => s.id === d.id);
    if (byId) return byId.role;
    const same = this.saved.filter((s) => s.label && s.label === d.label);
    return same.length === 1 && screen.getAllDisplays().filter((x) => x.label === d.label).length === 1 ? same[0]!.role : null;
  }
  private roleOf(d: Display): ScreenRole { return this.savedRole(d) ?? (d.id === screen.getPrimaryDisplay().id ? 'off' : 'public'); }

  list(): OutputInfo[] {
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d: Display) => ({ id: d.id, label: d.label, primary: d.id === primary, width: d.size.width, height: d.size.height, scale: d.scaleFactor, open: this.wins.has(d.id), role: this.roleOf(d) }));
  }

  assign(id: number, role: ScreenRole) {
    const d = screen.getAllDisplays().find((x) => x.id === id);
    if (!d) return;
    this.saved = [...this.saved.filter((s) => s.id !== id), { id, label: d.label, role }];
    try { writeFileSync(join(this.dataDir, 'screens.json'), JSON.stringify(this.saved)); } catch { /* disco cheio: vale só nesta sessão */ }
    if (this.wins.has(id)) { if (role === 'off') this.close(id); else this.open(id); }
    this.onChange();
  }

  private url(role: ScreenRole, test = false) {
    if (role === 'public' || role === 'off') return `${this.origin()}/display/?m=${this.margin}${test ? '&test=1' : ''}`;
    return `${this.origin()}/stage/?layout=${STAGE_ROLE_LAYOUT[role]}`;
  }

  open(id: number, test = false) {
    const d = screen.getAllDisplays().find((x) => x.id === id);
    if (!d) return;
    this.wanted.add(id);
    const saved = this.savedRole(d);
    const role: ScreenRole = test || !saved || saved === 'off' ? 'public' : saved;
    const partition = role === 'public' ? this.partitions.display : this.partitions.stage;
    const existing = this.wins.get(id);
    if (existing && !existing.isDestroyed()) {
      // público e palco usam sessões diferentes: ao trocar entre eles, a janela tem de ser outra
      if ((this.kinds.get(id) === 'public') === (role === 'public')) { this.kinds.set(id, role); void existing.loadURL(this.url(role, test)); this.onChange(); return; }
      this.wins.delete(id); existing.destroy();
    }
    const win = new BrowserWindow({
      x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
      frame: false, fullscreen: process.platform !== 'darwin', fullscreenable: true, show: false, backgroundColor: '#000000',
      skipTaskbar: true, autoHideMenuBar: true, hasShadow: false, enableLargerThanScreen: true,
      webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, spellcheck: false },
    });
    hardenWebContents(win.webContents, this.origin);
    // Saída fácil: a página do Display só consegue pedir para fechar a PRÓPRIA janela (navegar para /display/close).
    win.webContents.on('will-navigate', (e, url) => {
      try { if (new URL(url).pathname === '/display/close') { e.preventDefault(); setImmediate(() => this.close(id)); } } catch { /* URL inválido: ignora */ }
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform === 'darwin') win.setSimpleFullScreen(true);
    win.once('ready-to-show', () => win.showInactive());
    // Atalhos pedidos no ecrã de projeção são reencaminhados para o Studio (o Display não tem poder de comando).
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type !== 'keyDown') return;
      // Esc na janela de projeção fecha-a (só com ela em foco: não afeta o que está no ar nem o estado do culto).
      if (input.key === 'Escape') { setImmediate(() => this.close(id)); return; }
      // nas telas de palco as teclas são delas (o pastor vira o esboço); só a do público reencaminha para o Studio
      if (this.kinds.get(id) !== 'public' || input.control || input.meta || input.alt) return;
      this.onKey(input.key);
    });
    const reload = () => !win.isDestroyed() && void win.loadURL(this.url(this.kinds.get(id) ?? 'public'));
    // Recuperação: se o renderer morrer, volta a carregar sem intervenção.
    win.webContents.on('render-process-gone', () => setTimeout(reload, 500));
    win.on('unresponsive', reload);
    win.on('closed', () => { if (this.wins.get(id) === win) { this.wins.delete(id); this.onChange(); } });
    this.wins.set(id, win);
    this.kinds.set(id, role);
    void win.loadURL(this.url(role, test));
    this.onChange();
  }

  openAll() { for (const o of this.list()) if (o.role !== 'off') { if (!this.savedRole(screen.getAllDisplays().find((d) => d.id === o.id)!)) this.assign(o.id, o.role); this.open(o.id); } }

  /** Imagem reduzida do que cada janela aberta está a mostrar neste momento. */
  async thumbnails(): Promise<Record<number, string>> {
    const out: Record<number, string> = {};
    await Promise.all([...this.wins].map(async ([id, w]) => {
      try {
        const img = await w.webContents.capturePage();
        if (!img.isEmpty()) out[id] = `data:image/jpeg;base64,${img.resize({ width: 400 }).toJPEG(70).toString('base64')}`;
      } catch { /* a janela fechou entretanto: fica sem miniatura */ }
    }));
    return out;
  }

  /** Mostra um número grande em cada monitor durante três segundos, para saber qual é qual. */
  identify() {
    screen.getAllDisplays().forEach((d, i) => {
      const win = new BrowserWindow({ x: Math.round(d.bounds.x + d.bounds.width / 2 - 180), y: Math.round(d.bounds.y + d.bounds.height / 2 - 140), width: 360, height: 280, frame: false, resizable: false, focusable: false, alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#0b0d10', webPreferences: { sandbox: true, contextIsolation: true } });
      win.setAlwaysOnTop(true, 'screen-saver');
      void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="margin:0;display:grid;place-content:center;height:100vh;background:#0b0d10;color:#fff;border:8px solid #399777;box-sizing:border-box;font:800 160px system-ui">${i + 1}</body>`)}`);
      setTimeout(() => !win.isDestroyed() && win.destroy(), 3000);
    });
  }

  close(id: number) { this.wanted.delete(id); this.wins.get(id)?.destroy(); this.wins.delete(id); this.onChange(); }
  reloadAll() { for (const [id, w] of this.wins) if (!w.isDestroyed()) void w.loadURL(this.url(this.kinds.get(id) ?? 'public')); }
  closeAll() { for (const w of this.wins.values()) w.destroy(); this.wins.clear(); }
  /** Fecha todas as projeções por escolha do utilizador (não reabrem sozinhas se o monitor voltar). */
  stop() { this.wanted.clear(); this.closeAll(); this.onChange(); }
  /** Alterna: com alguma projeção aberta fecha todas; senão abre no monitor externo (ou no principal se só houver um). */
  toggle() {
    if (this.anyOpen) { this.stop(); return; }
    // com funções definidas na Central abre todas; senão, só a projeção no monitor externo
    if (screen.getAllDisplays().some((d) => this.savedRole(d))) { this.openAll(); if (this.anyOpen) return; }
    const all = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay().id;
    const target = all.find((d) => d.id !== primary) ?? all[0];
    if (target) this.open(target.id);
  }
  get anyOpen() { return this.wins.size > 0; }
}

// ── Monitor de palco neste computador (janela normal, com moldura: pode ir para um 2.º monitor) ──
export class StageWindow {
  private win: BrowserWindow | null = null;
  private layout = 'presenter';
  constructor(private readonly origin: () => string, private readonly onChange: () => void, private readonly partition: string) {}
  private url() { return `${this.origin()}/stage/?layout=${encodeURIComponent(this.layout)}`; }
  get isOpen() { return !!this.win && !this.win.isDestroyed(); }
  get currentLayout() { return this.layout; }
  /** Guarda o layout (mesmo com a janela fechada) e, se estiver aberta, recarrega-a com ele. */
  setLayout(layout: string) {
    this.layout = layout;
    if (this.win && !this.win.isDestroyed()) void this.win.loadURL(this.url());
    this.onChange();
  }
  open(layout: string) {
    this.layout = layout;
    if (this.win && !this.win.isDestroyed()) { void this.win.loadURL(this.url()); this.win.show(); return; }
    const win = new BrowserWindow({
      width: 1280, height: 720, minWidth: 640, minHeight: 360, show: false, backgroundColor: '#0b0d10', title: 'Beamly Stage', autoHideMenuBar: true,
      webPreferences: { partition: this.partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, spellcheck: false },
    });
    hardenWebContents(win.webContents, this.origin);
    win.once('ready-to-show', () => win.show());
    // Recuperação: se o renderer morrer, volta a carregar sem intervenção.
    win.webContents.on('render-process-gone', () => setTimeout(() => !win.isDestroyed() && void win.loadURL(this.url()), 500));
    win.on('closed', () => { this.win = null; this.onChange(); });
    this.win = win;
    void win.loadURL(this.url());
    this.onChange();
  }
  close() { this.win?.destroy(); this.win = null; this.onChange(); }
  reload() { if (this.win && !this.win.isDestroyed()) void this.win.loadURL(this.url()); }
}

export function makeSession(partition: string) { return session.fromPartition(partition); }
