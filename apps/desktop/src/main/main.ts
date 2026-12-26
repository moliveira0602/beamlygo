import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, safeStorage, session, shell, utilityProcess, type UtilityProcess } from 'electron';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DEFAULT_BINDINGS, isValidComboKey, resolveBindings } from '@beamly/ui/shortcuts';
import { openLpToBeamlyJson, OpenLpError } from './openlp';
import { splashHtml, splashLang, splashStepScript, type SplashStep } from './splash';
import { LOCAL_STAGE_NAME, STAGE_LAYOUT_IDS } from '@beamly/core';
import { hardenWebContents, loadBounds, lockDownSession, Outputs, SCREEN_ROLES, type ScreenRole, saveBounds, StageWindow } from './windows';
import { sameOrigin } from './urls';
import { safeExternalUrl } from './external';
import { fetchInstaller, findUpdate, type Update } from './update';
import supabase from '../../../../supabase/config.public.json';

app.setName('Beamly');
const DATA_DIR = process.env.BEAMLY_DATA_DIR || join(app.getPath('appData'), 'Beamly');
const STUDIO_PARTITION = 'persist:studio';
const STAGE_PARTITION = 'stage'; // idem para o monitor de palco local
const DISPLAY_PARTITION = 'display'; // em memória: o token do Display não fica em disco do browser
const IS_TEST = process.env.BEAMLY_E2E === '1';

let server: UtilityProcess | null = null;
let serverUrl = '';
let studio: BrowserWindow | null = null;
let splash: BrowserWindow | null = null;
let outputs: Outputs;
let stageWin: StageWindow;
let quitting = false;
let restarts = 0;
let rid = 0;
const pending = new Map<number, (m: any) => void>();
const origin = () => serverUrl;

// Com uma pasta de dados explícita (testes, perfis separados), o perfil do Electron (cookies,
// bloqueio de instância única) vive dentro dela: nunca toca no perfil real do utilizador.
// Sem BEAMLY_DATA_DIR o comportamento é o de sempre (userData padrão).
if (process.env.BEAMLY_DATA_DIR) app.setPath('userData', join(DATA_DIR, 'electron'));

// Uma só instância por pasta de dados: dois Studios a escrever na mesma BD são um risco para o culto.
if (!app.requestSingleInstanceLock()) { app.exit(0); }
app.on('second-instance', () => { if (studio) { if (studio.isMinimized()) studio.restore(); studio.focus(); } });

// ───────────── Servidor local supervisionado ─────────────
function startServer(): Promise<string> {
  return new Promise((resolve, reject) => {
    mkdirSync(DATA_DIR, { recursive: true });
    const webRoot = join(__dirname, '..');
    const child = utilityProcess.fork(join(__dirname, 'server-entry.cjs'), [], {
      serviceName: 'beamly-local-server', stdio: 'pipe',
      env: { ...process.env, BEAMLY_DATA_DIR: DATA_DIR, BEAMLY_VERSION: app.getVersion(), BEAMLY_WEB_ROOT: webRoot, BEAMLY_PORT: process.env.BEAMLY_PORT ?? '47470', ...(process.env.BEAMLY_LAN_PORT !== undefined ? { BEAMLY_LAN_PORT: process.env.BEAMLY_LAN_PORT } : {}) },
    });
    server = child;
    child.stderr?.on('data', (d) => process.stderr.write(`[server] ${d}`));
    let settled = false;
    child.on('message', (m: any) => {
      if (m.type === 'ready') { settled = true; restarts = 0; resolve(m.url); }
      else if (m.type === 'fatal') { if (!settled) reject(new Error(m.error)); }
      else if (m.type === 'reply') { pending.get(m.rid)?.(m); pending.delete(m.rid); }
    });
    child.on('exit', (code) => {
      server = null;
      if (quitting) return;
      if (!settled) return reject(new Error(`servidor terminou (${code}) antes de arrancar`));
      // Falha em execução: reinicia com backoff; o estado ao vivo está em disco e entra em modo de recuperação.
      const delay = Math.min(5000, 400 * 2 ** restarts++);
      setTimeout(async () => {
        try {
          const url = await startServer();
          await provisionTokens(url);
          // com outra porta, recarregar o endereço antigo levava o cookie a quem ocupasse essa porta
          if (url !== serverUrl) { serverUrl = url; void studio?.loadURL(`${url}/studio/`); } else studio?.webContents.reload();
          outputs?.reloadAll();
          stageWin?.reload();
        } catch (e) { dialog.showErrorBox('Beamly', `Não foi possível reiniciar o servidor local.\n${e}`); }
      }, delay);
    });
  });
}

function ask<T = any>(msg: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!server) return reject(new Error('server_down'));
    const id = ++rid;
    const t = setTimeout(() => { pending.delete(id); reject(new Error('timeout')); }, 60_000);
    pending.set(id, (m) => { clearTimeout(t); if (m.ok) resolve(m as T); else reject(new Error(m.error)); });
    server.postMessage({ ...msg, rid: id });
  });
}

// ───────────── Tokens (cookie httpOnly; nunca chegam ao renderer) ─────────────
const tokenFile = join(DATA_DIR, 'operator.token');
function readSavedToken(): string | null {
  try {
    const raw = readFileSync(tokenFile);
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf-8');
  } catch { return null; }
}
function saveToken(t: string) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(tokenFile, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t) : Buffer.from(t));
  try { chmodSync(tokenFile, 0o600); } catch { /* Windows */ }
}
async function setCookie(partition: string, url: string, token: string) {
  await session.fromPartition(partition).cookies.set({ url, name: 'beamly_token', value: token, httpOnly: true, sameSite: 'strict', expirationDate: Math.floor(Date.now() / 1000) + 31_536_000 });
}
let operatorToken = '';
async function provisionTokens(url: string) {
  let token = readSavedToken();
  const valid = token ? (await fetch(`${url}/api/me`, { headers: { authorization: `Bearer ${token}` } }).catch(() => null))?.ok : false;
  if (!token || !valid) { token = (await ask<{ token: string }>({ type: 'issue', role: 'operator', name: 'Studio' })).token; saveToken(token); }
  operatorToken = token;
  await setCookie(STUDIO_PARTITION, url, token);
  const display = await ask<{ token: string }>({ type: 'issue', role: 'display', name: 'Display (local)' });
  await setCookie(DISPLAY_PARTITION, url, display.token);
  const stageTok = await ask<{ token: string }>({ type: 'issue', role: 'stage', name: LOCAL_STAGE_NAME });
  await setCookie(STAGE_PARTITION, url, stageTok.token);
}

// ───────────── Janelas ─────────────
const SPLASH_LANG = () => splashLang(app.getLocale());
/** Tempo mínimo com o splash visível: sem isto, num Mac rápido ele pisca e some antes de se ler. */
const SPLASH_MIN_MS = Number(process.env.BEAMLY_SPLASH_MS ?? 2500);
let splashShownAt = 0;
function createSplash() {
  splashShownAt = Date.now();
  splash = new BrowserWindow({ width: 420, height: 260, frame: false, resizable: false, transparent: false, backgroundColor: '#0b0d10', show: true, alwaysOnTop: true, skipTaskbar: true, webPreferences: { sandbox: true, contextIsolation: true } });
  let logoSvg = '';
  try { logoSvg = readFileSync(join(__dirname, 'beamly-logo.svg'), 'utf8'); } catch { /* sem logótipo: o splash mostra o nome */ }
  void splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml({ lang: SPLASH_LANG(), logoSvg, version: app.getVersion() }))}`);
}
/** Actualiza o texto do splash (nunca pode falhar o arranque). */
function splashStep(step: SplashStep) {
  if (splash && !splash.isDestroyed()) void splash.webContents.executeJavaScript(splashStepScript(SPLASH_LANG(), step)).catch(() => {});
}

function createStudio() {
  const b = loadBounds(DATA_DIR);
  studio = new BrowserWindow({
    ...b, minWidth: 1100, minHeight: 680, show: false, backgroundColor: '#0b0d10', title: 'Beamly Studio',
    // macOS: sem barra de título nativa; os botões ficam num sítio fixo e a app reserva a faixa de cima (ver .titlebar-drag).
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    webPreferences: { preload: join(__dirname, '..', 'preload', 'index.cjs'), partition: STUDIO_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
  });
  if (b.maximized) studio.maximize();
  hardenWebContents(studio.webContents, origin);
  studio.once('ready-to-show', () => {
    const wait = Math.max(0, SPLASH_MIN_MS - (Date.now() - splashShownAt));
    setTimeout(() => { splash?.destroy(); splash = null; studio?.show(); }, wait);
  });
  studio.on('close', () => studio && saveBounds(DATA_DIR, studio));
  studio.on('closed', () => { studio = null; outputs?.closeAll(); stageWin?.close(); });
  studio.webContents.on('render-process-gone', () => setTimeout(() => studio?.reload(), 500));
  void studio.loadURL(`${serverUrl}/studio/`);
}

// ───────────── IPC (validado: só o Studio, só da origem local) ─────────────
function trusted(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  return !!studio && e.sender === studio.webContents && !!e.senderFrame && sameOrigin(e.senderFrame.url, serverUrl);
}
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function registerIpc() {
  ipcMain.on('app:info', (e) => { e.returnValue = trusted(e) ? { version: app.getVersion(), platform: process.platform, dataDir: DATA_DIR } : { version: '', platform: '', dataDir: '' }; });
  ipcMain.handle('external:open', async (e, url) => {
    const safe = trusted(e) ? safeExternalUrl(url) : null;
    if (safe) await shell.openExternal(safe);
    return !!safe;
  });
  ipcMain.handle('update:check', (e) => (trusted(e) ? checkUpdate() : null));
  ipcMain.handle('update:install', (e) => (trusted(e) ? installUpdate() : 'failed'));
  ipcMain.handle('outputs:list', (e) => (trusted(e) ? outputs.list() : []));
  ipcMain.handle('outputs:open', (e, id) => { if (trusted(e) && isId(id)) outputs.open(id); });
  ipcMain.handle('outputs:test', (e, id) => { if (trusted(e) && isId(id)) outputs.open(id, true); });
  ipcMain.handle('outputs:close', (e, id) => { if (trusted(e) && isId(id)) outputs.close(id); });
  ipcMain.handle('outputs:toggle', (e) => { if (trusted(e)) outputs.toggle(); });
  ipcMain.handle('shortcuts:projection', (e, key) => (trusted(e) && typeof key === 'string' ? changeProjectionKey(key) : false));
  ipcMain.handle('outputs:assign', (e, id, role) => { if (trusted(e) && isId(id) && (SCREEN_ROLES as readonly string[]).includes(role)) outputs.assign(id, role as ScreenRole); });
  ipcMain.handle('outputs:openAll', (e) => { if (trusted(e)) outputs.openAll(); });
  ipcMain.handle('outputs:thumbnails', (e) => (trusted(e) ? outputs.thumbnails() : {}));
  ipcMain.handle('outputs:identify', (e) => { if (trusted(e)) outputs.identify(); });
  ipcMain.handle('outputs:stop', (e) => { if (trusted(e)) outputs.stop(); });
  // Instalar Bíblia: o ficheiro é lido aqui e analisado pelo servidor local; o renderer só recebe o resumo (nunca o texto inteiro).
  ipcMain.handle('bible:pick', async (e) => {
    if (!trusted(e) || !studio) return { ok: false, error: 'untrusted' };
    let file: string | undefined;
    if (IS_TEST && process.env.BEAMLY_E2E_BIBLE_FILE) file = process.env.BEAMLY_E2E_BIBLE_FILE; // só nos testes automáticos (o diálogo nativo não é controlável)
    else {
      const r = await dialog.showOpenDialog(studio, { properties: ['openFile'], filters: [{ name: 'Bible', extensions: ['json', 'xml', 'sqlite', 'db'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      file = r.filePaths[0];
    }
    try {
      if (statSync(file).size > 64 * 1024 * 1024) return { ok: false, error: 'import_failed', code: 'too_large' };
      let content: string;
      if (/\.(sqlite|db)$/i.test(file)) {
        // Bíblia em SQLite (formato OpenLP): lida só em leitura e convertida aqui; o servidor recebe o mesmo JSON de sempre.
        const { DatabaseSync } = await import('node:sqlite');
        const db = new DatabaseSync(file, { readOnly: true });
        try { content = openLpToBeamlyJson(db, basename(file)); } finally { db.close(); }
      } else content = readFileSync(file, 'utf-8');
      const res = await fetch(`${serverUrl}/api/bible/inspect`, { method: 'POST', headers: { authorization: `Bearer ${operatorToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ content }) });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return res.ok ? { ok: true, fileName: basename(file), ...body } : { ok: false, status: res.status, ...body };
    } catch (err) {
      if (err instanceof OpenLpError) return { ok: false, error: 'import_failed', code: err.code, detail: err.message };
      return { ok: false, error: 'read_failed', detail: String(err) };
    }
  });
  ipcMain.handle('stage:open', (e, layout) => { if (trusted(e) && typeof layout === 'string' && (STAGE_LAYOUT_IDS as string[]).includes(layout)) stageWin.open(layout); });
  ipcMain.handle('stage:close', (e) => { if (trusted(e)) stageWin.close(); });
  ipcMain.handle('stage:state', (e) => (trusted(e) ? { open: stageWin.isOpen, layout: stageWin.currentLayout } : { open: false, layout: 'presenter' }));
  ipcMain.handle('stage:layout', (e, layout) => { if (trusted(e) && typeof layout === 'string' && (STAGE_LAYOUT_IDS as string[]).includes(layout)) stageWin.setLayout(layout); });
  ipcMain.handle('outputs:margin', (e, pct) => { if (trusted(e) && typeof pct === 'number' && pct >= 0 && pct <= 20) { outputs.margin = pct; outputs.reloadAll(); } });
}

// ───────────── Atualização ─────────────
// Nos testes automáticos nunca se fala com o site real.
const UPDATE_SITE = IS_TEST ? process.env.BEAMLY_E2E_SITE ?? '' : supabase.site;
const UPDATE_OS = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : '';
let update: Update | null = null;

async function checkUpdate() {
  update = UPDATE_SITE && UPDATE_OS ? await findUpdate(UPDATE_SITE, UPDATE_OS, app.getVersion()) : null;
  // no Mac, instalar por cima sem assinatura da Apple não é possível: abre-se o download
  return update && { version: update.version, canInstall: UPDATE_OS === 'windows' && !!update.sha256 };
}
/** Instala sem janelas por cima da instalação atual e volta a abrir a app (opções do instalador NSIS do electron-builder). */
function runSilently(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

async function installUpdate(): Promise<'ok' | 'opened' | 'on_air' | 'failed'> {
  if (!update) return 'failed';
  try {
    if (UPDATE_OS !== 'windows' || !update.sha256) {
      await shell.openExternal(`${UPDATE_SITE}/download.php?os=${UPDATE_OS}`);
      return 'opened';
    }
    // nunca a meio de um culto, nem se este começar durante o download
    if ((await safeStatus())?.active) return 'on_air';
    const file = await fetchInstaller(UPDATE_SITE, UPDATE_OS, update, mkdtempSync(join(app.getPath('temp'), 'beamly-update-')));
    if ((await safeStatus())?.active) return 'on_air';
    await runSilently(file);
    app.quit();
    return 'ok';
  } catch (e) {
    console.warn(`[beamly] atualização falhou: ${e}`);
    return 'failed';
  }
}

/** Atalho global: funciona mesmo que a janela de projeção cubra o Studio (um só monitor). */
let projectionKey = DEFAULT_BINDINGS.combos.projection; // a letra é personalizável (Definições → Atalhos)
const projectionAccelerator = (k = projectionKey) => `CommandOrControl+Alt+${k.toUpperCase()}`;
const projectionLabel = () => (process.platform === 'darwin' ? `⌥⌘${projectionKey.toUpperCase()}` : `Ctrl+Alt+${projectionKey.toUpperCase()}`);
function registerProjectionShortcut() {
  if (IS_TEST) return;
  if (!globalShortcut.register(projectionAccelerator(), () => outputs?.toggle())) console.warn(`[beamly] atalho ${projectionAccelerator()} indisponível (já usado por outra app)`);
}
/** Troca a letra do atalho global. Se a nova estiver ocupada, mantém a anterior e devolve false. */
function changeProjectionKey(key: string): boolean {
  if (!isValidComboKey(key)) return false;
  if (key === projectionKey) return true;
  if (!IS_TEST) {
    const old = projectionAccelerator();
    if (!globalShortcut.register(projectionAccelerator(key), () => outputs?.toggle())) return false;
    globalShortcut.unregister(old);
  }
  projectionKey = key;
  buildMenu(); // o menu mostra a tecla atual
  return true;
}
app.on('will-quit', () => globalShortcut.unregisterAll());

function buildMenu() {
  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { label: 'Beamly', submenu: [
      { label: 'Importar dados do Beamly v0…', click: () => void importV0() },
      { label: 'Abrir pasta de dados', click: () => void shell.openPath(DATA_DIR) },
      ...(isMac ? [] : [{ role: 'quit' as const }]),
    ] },
    { label: 'Projeção', submenu: [
      { label: `Projetar / fechar projeção  (${projectionLabel()})`, click: () => outputs?.toggle() },
      { label: 'Fechar todas as projeções', click: () => outputs?.stop() },
    ] },
    { role: 'editMenu' as const },
    { role: 'windowMenu' as const },
  ]));
}

/** Estado do Safe Mode segundo o servidor (a única autoridade). Em dúvida (servidor parado) devolve null. */
async function safeStatus(): Promise<{ active: boolean; reason: 'manual' | 'on_air' | null } | null> {
  try {
    const r = await fetch(`${serverUrl}/api/safe`, { headers: { authorization: `Bearer ${operatorToken}` } });
    return r.ok ? ((await r.json()) as { active: boolean; reason: 'manual' | 'on_air' | null }) : null;
  } catch { return null; }
}

async function importV0() {
  if ((await safeStatus())?.active) {
    await dialog.showMessageBox({ type: 'info', message: 'Safe Mode ligado', detail: 'A importação está bloqueada enquanto o Safe Mode estiver ligado (ou houver conteúdo no ar).' });
    return;
  }
  const r = await dialog.showOpenDialog({ title: 'Escolha a pasta "data" do Beamly v0', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return;
  try {
    const { report } = await ask<{ report: { services: number; slides: number; libraryItems: number; skipped: number; warnings: string[] } }>({ type: 'import-v0', dir: r.filePaths[0] });
    await dialog.showMessageBox({ type: 'info', message: 'Importação concluída', detail: `${report.services} cultos · ${report.slides} slides · ${report.libraryItems} itens da biblioteca · ${report.skipped} ignorados.\nOs ficheiros originais não foram alterados.${report.warnings.length ? `\n\nAvisos (${report.warnings.length}):\n${report.warnings.slice(0, 5).join('\n')}` : ''}` });
  } catch (e) { dialog.showErrorBox('Importação', String(e)); }
}

// Não deixar fechar a aplicação por engano com um culto no ar.
app.on('before-quit', (e) => {
  if (quitting || IS_TEST) { quitting = true; return; }
  e.preventDefault();
  void (async () => {
    const safe = await safeStatus(); // servidor já parado ⇒ null ⇒ sai sem perguntar
    if (safe?.active) {
      const onAir = safe.reason === 'on_air';
      const { response } = await dialog.showMessageBox({ type: 'warning', buttons: ['Cancelar', 'Sair'], defaultId: 0, cancelId: 0, message: onAir ? 'Há conteúdo no ar.' : 'O Safe Mode está ligado.', detail: 'Se sair agora, o ecrã de projeção fica sem imagem. Ao reabrir poderá retomar de onde estava.' });
      if (response === 0) return;
    }
    quitting = true;
    server?.postMessage({ type: 'shutdown' });
    setTimeout(() => app.quit(), 300);
  })();
});
app.on('window-all-closed', () => app.quit());

// ───────────── Arranque ─────────────
void app.whenReady().then(async () => {
  createSplash();
  try {
    splashStep('server');
    serverUrl = await startServer();
    await provisionTokens(serverUrl);
    splashStep('studio');
    for (const part of [STUDIO_PARTITION, DISPLAY_PARTITION, STAGE_PARTITION]) lockDownSession(session.fromPartition(part), origin);
    // As teclas carregadas na janela de projeção vão em bruto para o Studio, que decide a ação com os atalhos do utilizador.
    outputs = new Outputs(origin, () => studio?.webContents.send('outputs:changed'), (key) => studio?.webContents.send('shortcut', key), { display: DISPLAY_PARTITION, stage: STAGE_PARTITION }, DATA_DIR);
    stageWin = new StageWindow(origin, () => studio?.webContents.send('stage:changed'), STAGE_PARTITION);
    try { const m = await (await fetch(`${serverUrl}/api/settings/display.safeMargin`, { headers: { authorization: `Bearer ${operatorToken}` } })).json() as { value: number | null }; outputs.margin = m.value ?? 0; } catch { /* sem margem guardada */ }
    try {
      const sc = await (await fetch(`${serverUrl}/api/settings/shortcuts`, { headers: { authorization: `Bearer ${operatorToken}` } })).json() as { value: unknown };
      projectionKey = resolveBindings(sc.value).combos.projection;
    } catch { /* sem atalhos guardados: usa o padrão */ }
    registerIpc();
    buildMenu();
    registerProjectionShortcut();
    createStudio();
  } catch (e) {
    splash?.destroy();
    dialog.showErrorBox('Beamly', `Não foi possível iniciar.\n\n${e}`);
    app.exit(1);
  }
});
