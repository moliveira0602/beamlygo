import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = mkdtempSync(join(tmpdir(), 'beamly-e2e-'));
test.afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

function env(dir = dataDir): Record<string, string> {
  const e = { ...process.env, BEAMLY_DATA_DIR: dir, BEAMLY_PORT: '0', BEAMLY_LAN_PORT: '0', BEAMLY_E2E: '1', BEAMLY_SPLASH_MS: '0', BEAMLY_NO_BUNDLED_BIBLES: '1', BEAMLY_NO_DEFAULT_PEXELS_KEY: '1' } as Record<string, string>;
  delete e.ELECTRON_RUN_AS_NODE; // se estiver definido, o Electron arranca como Node puro
  return e;
}

/** Título de uma janela sem rebentar se ela fechar entretanto (o splash fecha-se sozinho a meio da procura). */
const titleOf = async (w: Page): Promise<string> => (w.isClosed() ? '' : await w.title().catch(() => ''));

async function launch(dir = dataDir): Promise<{ app: ElectronApplication; studio: Page }> {
  // BEAMLY_APP_EXECUTABLE: testa o binário REAL instalado a partir do .dmg, não o código-fonte.
  const exe = process.env.BEAMLY_APP_EXECUTABLE;
  // Os testes escrevem em português (nomes de livros, rótulos): fixa o idioma, senão depende do sistema
  // (o runner do GitHub está em inglês). BEAMLY_E2E_LANG permite experimentar outro idioma.
  const lang = process.env.BEAMLY_E2E_LANG ?? 'pt-PT';
  const app = await electron.launch(exe
    ? { executablePath: exe, args: [`--lang=${lang}`], env: env(dir), locale: lang }
    : { args: ['.', `--lang=${lang}`], cwd: process.cwd(), env: env(dir), locale: lang });
  // a primeira janela pode ser o splash
  await app.firstWindow();
  const findStudio = async () => {
    for (const w of app.windows()) if ((await titleOf(w)) === 'Beamly Studio') return w;
    return null;
  };
  await expect.poll(async () => (await findStudio()) !== null, { timeout: 30_000 }).toBe(true);
  return { app, studio: (await findStudio())! };
}

/** O painel (editar, adicionar, fluxo) fica fechado por defeito; abre-o se ainda não estiver à vista. */
const openPanel = async (studio: Page) => {
  if (!(await studio.getByTestId('prod-panel').isVisible())) await studio.getByTestId('panel-toggle').click();
  await expect(studio.getByTestId('prod-panel')).toBeVisible();
};
/** Novo culto: na primeira utilização o botão é o do guia; depois, o da lista de cultos. */
const newService = async (studio: Page) => { await studio.locator('[data-testid="onb-create"], [data-testid="svc-new"]').first().click(); };
const displayWindow = async (app: ElectronApplication) => {
  await expect.poll(() => app.windows().filter((w) => w.url().includes('/display/')).length, { timeout: 15_000 }).toBeGreaterThan(0);
  return app.windows().find((w) => w.url().includes('/display/'))!;
};

test('fluxo completo: criar culto, projetar, segurança do renderer e recuperação', async () => {
  let { app, studio } = await launch();

  // ── Segurança do renderer ──
  const probe = await studio.evaluate(() => ({
    require: typeof (window as any).require, process: typeof (window as any).process,
    cookie: document.cookie, api: Object.keys((window as any).beamly ?? {}).sort(),
  }));
  expect(probe.require).toBe('undefined');
  expect(probe.process).toBe('undefined');
  expect(probe.cookie).not.toContain('beamly_token'); // httpOnly: JS não lê o token
  expect(probe.api).toEqual(['bible', 'dataDir', 'onShortcut', 'openExternal', 'outputs', 'platform', 'setProjectionKey', 'stage', 'update', 'version']);

  // ── Preloader: aparece no arranque e sai quando os dados chegam (nunca fica a tapar a app) ──
  await expect(studio.locator('#boot')).toHaveCount(0, { timeout: 8000 });
  expect(await studio.evaluate(() => [...document.styleSheets].flatMap((s) => [...s.cssRules]).some((r) => r instanceof CSSKeyframesRule && r.name === 'boot-slide'))).toBe(true);

  // ── Layout: no macOS a logo fica abaixo da faixa dos botões da janela (regressão: ficavam por cima da logo) ──
  const logoTop = await studio.evaluate(() => document.querySelector('nav img')!.getBoundingClientRect().top);
  if (process.platform === 'darwin') expect(logoTop).toBeGreaterThanOrEqual(40);
  expect(await studio.evaluate(() => document.querySelector('nav img')!.getAttribute('alt'))).toBe('Beamly');

  // ── Criar culto e slides ──
  expect(await studio.locator('.btn-primary').first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(40, 118, 95)'); // #28765F
  await newService(studio);
  await studio.getByRole('dialog').locator('input').fill('Culto de teste');
  await studio.getByRole('dialog').getByRole('button').last().click();
  await studio.getByRole('button', { name: /^Adicionar$|^Add$|^Añadir$/ }).click();
  await studio.locator('textarea').first().fill('Estrofe um\nlinha dois\n\nEstrofe dois');
  await studio.getByRole('button', { name: /Adicionar ao culto|Add to service|Añadir al culto/ }).click();
  await expect(studio.locator('ol li')).toHaveCount(2);

  // ── Ready Check: sem saída de projeção aberta é crítico e diz porquê ──
  const badge = studio.getByTestId('ready-badge');
  await expect(badge).toHaveAttribute('data-status', 'critical', { timeout: 10_000 });
  await badge.click();
  await expect(studio.getByTestId('ready-items')).toContainText(/Nenhum ecrã de projeção|Nenhuma tela de projeção|No projection screen|Ninguna pantalla/);
  await studio.keyboard.press('Escape');

  // ── Quick Find: achar e preparar no Preview, sem nunca ir ao ar ──
  const probe2 = () => studio.evaluate(async () => {
    const live = await (await fetch('/api/live')).json();
    const slides = (await (await fetch(`/api/services/${live.serviceId}/slides`)).json()) as Array<{ id: string }>;
    return { prev: live.preview?.slideId as string | undefined, ids: slides.map((x) => x.id), onAir: !!live.live };
  });
  await studio.keyboard.press('Control+k');
  const qf = studio.getByTestId('qf-input');
  await expect(qf).toBeVisible();
  await qf.fill('ESTROFÉ dois'); // sem distinguir maiúsculas nem acentos
  await expect(studio.getByTestId('qf-list').locator('[data-kind="slide"]').first()).toContainText(/Estrofe dois/i);
  await qf.press('Enter');
  await expect(qf).toHaveCount(0);
  await expect.poll(async () => { const p = await probe2(); return p.prev === p.ids[1]; }, { timeout: 8000 }).toBe(true);
  expect((await probe2()).onAir).toBe(false); // preparar nunca coloca no ar

  // item da biblioteca: Enter insere no culto aberto e deixa o novo slide no Preview
  await studio.evaluate(() => fetch('/api/library', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'verse', title: 'Salmo de teste', contents: [{ kind: 'verse', title: 'Salmo', text: 'O Senhor é o meu pastor', reference: 'Salmos 23:1' }] }) }));
  await studio.keyboard.press('Control+k');
  await qf.fill('pastor');
  await expect(studio.getByTestId('qf-list').locator('[data-kind="verse"]').first()).toContainText('Salmo de teste');
  await qf.press('Enter');
  await expect(studio.locator('ol li')).toHaveCount(3);
  await expect.poll(async () => { const p = await probe2(); return p.prev === p.ids[2]; }, { timeout: 8000 }).toBe(true);
  expect((await probe2()).onAir).toBe(false);

  // sem resultados: mensagem honesta sobre a Bíblia que ainda não existe
  await studio.keyboard.press('Control+k');
  await qf.fill('zzzxqqq');
  await expect(studio.getByTestId('qf-empty')).toBeVisible();
  await studio.keyboard.press('Escape');
  await expect(qf).toHaveCount(0);

  // ── Beamly Flow: fluxo padrão, agrupar slides em momentos, notas privadas ──
  await openPanel(studio);
  await studio.getByRole('button', { name: /^Fluxo$|^Flow$|^Flujo$/ }).click();
  await studio.getByTestId('flow-default').click();
  await expect(studio.getByTestId('moment')).toHaveCount(7);
  await studio.getByTestId('moment').nth(2).getByRole('button', { expanded: false }).click(); // Louvor
  await studio.getByTestId('moment-notes').fill('NOTA-PRIVADA-FLOW');
  await studio.getByTestId('moment').nth(2).getByRole('textbox').first().click(); // tira o foco da nota ⇒ grava
  await studio.getByTestId('prod-panel').getByRole('button', { name: /^Editar$|^Edit$/ }).click();
  const rows = studio.locator('ol li[draggable]');
  for (const [text, momentIndex] of [['Estrofe um', 3], ['Estrofe dois', 3], ['pastor', 6]] as const) { // 3 = Louvor, 6 = Pregação (0 = sem momento)
    const row = rows.filter({ hasText: text });
    await row.click();
    await expect(row).toContainText(/PREVIEW|PRÉVIA|VISTA PREVIA/); // espera o Preview chegar: só então o editor mostra este slide
    await studio.getByTestId('slide-moment').selectOption({ index: momentIndex });
    await expect(studio.getByTestId('slide-moment').locator('option:checked')).not.toHaveText(/Sem momento|No moment|Sin momento/);
  }
  await expect(studio.getByTestId('moment-header')).toHaveCount(2);
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('Estrofe um'); // a ordem do culto não mudou
  expect(await studio.evaluate(async () => { const live = await (await fetch('/api/live')).json(); const m = await (await fetch(`/api/services/${live.serviceId}/moments`)).json(); return m.find((x: { kind: string }) => x.kind === 'worship').notes; })).toBe('NOTA-PRIVADA-FLOW');

  // ── Safe Mode manual: bloqueia apagar (no servidor, não só na interface) e liberta ao desligar ──
  const safeBtn = studio.getByTestId('safe-toggle');
  await expect(safeBtn).toHaveAttribute('data-active', 'false');
  const tryDelete = () => studio.evaluate(async () => {
    const svc = (await (await fetch('/api/services')).json())[0];
    return (await fetch(`/api/services/${svc.id}/slides`, { method: 'GET' })).ok ? (await fetch(`/api/services/${svc.id}`, { method: 'DELETE' })).status : -1;
  });
  await safeBtn.click();
  await expect(safeBtn).toHaveAttribute('data-reason', 'manual');
  expect(await tryDelete()).toBe(423); // o servidor recusa mesmo com um cliente que ignore a interface
  await safeBtn.click();
  await expect(safeBtn).toHaveAttribute('data-active', 'false');

  // ── Projetar no Display real ──
  const outs = await studio.evaluate(() => window.beamly!.outputs.list());
  await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
  const display = await displayWindow(app);
  await expect(display.locator('body')).toBeVisible();
  // Com o Display ligado e slides válidos, o Ready Check passa a "pronto".
  await badge.click();
  await studio.getByRole('button', { name: /Verificar agora|Check now|Comprobar ahora/ }).click();
  await expect(badge).toHaveAttribute('data-status', 'ready', { timeout: 10_000 });
  await studio.keyboard.press('Escape');

  await studio.locator('ol li[draggable]').first().click(); // só Preview
  await page_wait(300);
  expect(await display.evaluate(() => document.body.innerText)).not.toContain('Estrofe um');
  await studio.keyboard.press('Enter'); // Take
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).toContain('Estrofe um');
  expect(await display.evaluate(() => document.body.innerText)).not.toContain('NOTA-PRIVADA-FLOW'); // nota do momento nunca vai ao Display
  await expect(studio.getByTestId('moment-header').first().getByTestId('moment-state')).toHaveAttribute('data-state', 'in_progress');
  // Com conteúdo no ar o Safe Mode liga-se sozinho e o servidor recusa apagar.
  await expect(safeBtn).toHaveAttribute('data-reason', 'on_air');
  expect(await tryDelete()).toBe(423);
  await studio.keyboard.press(' '); // seguinte
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).toContain('Estrofe dois');
  await studio.keyboard.press('b'); // preto
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).not.toContain('Estrofe dois');

  // ── Recuperação: fechar a app com algo no ar e reabrir ──
  await studio.keyboard.press('b');
  await app.close();
  ({ app, studio } = await launch());
  await expect(studio.getByRole('dialog')).toContainText(/Retomar|Resume|Reanudar/);
  await expect(studio.getByRole('dialog')).toContainText('Estrofe dois'); // mostra o que seria retomado
  await studio.getByRole('dialog').getByRole('button').last().click(); // colocar no ar
  await expect(studio.getByRole('dialog')).toHaveCount(0);
  // Flow após reinício: o momento do Louvor está em curso; ao passar à Pregação fica concluído
  const states = studio.getByTestId('moment-header').getByTestId('moment-state');
  await expect(states.first()).toHaveAttribute('data-state', 'in_progress');
  await studio.keyboard.press(' ');
  await expect(states.first()).toHaveAttribute('data-state', 'done', { timeout: 8000 });
  await expect(states.nth(1)).toHaveAttribute('data-state', 'in_progress');
  await app.close();
});

const page_wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('Remote por QR: emparelhar, controlar o Display pela rede, isolamento, revogar e desligar', async () => {
  const dir2 = mkdtempSync(join(tmpdir(), 'beamly-e2e-remote-'));
  test.info().annotations.push({ type: 'dir', description: dir2 });
  const { app, studio } = await launch(dir2);
  const nav = (re: RegExp) => studio.getByRole('button', { name: re }).first();

  // culto com 2 slides + saída de projeção
  await newService(studio);
  await studio.getByRole('dialog').locator('input').fill('Culto Remote');
  await studio.getByRole('dialog').getByRole('button').last().click();
  await studio.getByRole('button', { name: /^Adicionar$|^Add$|^Añadir$/ }).click();
  await studio.locator('textarea').first().fill('Alfa\n\nBeta');
  await studio.getByRole('button', { name: /Adicionar ao culto|Add to service|Añadir al culto/ }).click();
  await expect(studio.locator('ol li')).toHaveCount(2);
  // Bíblia SINTÉTICA instalada antes de haver conteúdo no ar (com conteúdo no ar o Safe Mode bloqueia importar).
  await studio.evaluate(async () => {
    const content = JSON.stringify({ format: 'beamly-bible-1', name: 'Sintética', abbreviation: 'SINT', language: 'pt', books: { 43: { 3: { 16: 'Texto sintético alfa dezasseis.' } } } });
    const h = { 'content-type': 'application/json' };
    const i = (await (await fetch('/api/bible/inspect', { method: 'POST', headers: h, body: JSON.stringify({ content }) })).json()) as { token: string };
    await fetch('/api/bible/import', { method: 'POST', headers: h, body: JSON.stringify({ token: i.token, name: 'Sintética', abbreviation: 'SINT', language: 'pt', license: 'public-domain', declared: true }) });
  });
  const outs = await studio.evaluate(() => window.beamly!.outputs.list());
  await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
  const display = await displayWindow(app);

  // Studio → Dispositivos → ligar o Remote
  await nav(/Central|Dispositivos|Screens|Devices/).click();
  await studio.getByRole('switch').click();
  const noNet = await studio.getByText(/Sem rede|No network|Sin red/).first().isVisible().catch(() => false);
  test.skip(noNet, 'esta máquina não tem interface de rede para testar o listener LAN');
  await expect(studio.getByTestId('remote-code')).toHaveText(/^\d{7}$/);
  const code = (await studio.getByTestId('remote-code').innerText()).trim();
  await expect(studio.locator('img[alt="QR"]').first()).toBeVisible();
  const urlText = await studio.getByText(/http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/remote\//).first().innerText();
  const base = /http:\/\/[\d.]+:\d+\/remote\//.exec(urlText)![0];

  // "Telemóvel": janela Chromium separada (cookies próprios) que abre o URL do QR pela IP da rede
  await app.evaluate(({ BrowserWindow }, url) => {
    const w = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { partition: 'phone-sim', sandbox: true, contextIsolation: true } });
    void w.loadURL(url);
  }, `${base}#${code}`);
  await expect.poll(() => app.windows().some((w) => w.url().includes('/remote/')), { timeout: 15_000 }).toBe(true);
  const phone = app.windows().find((w) => w.url().includes('/remote/'))!;
  const next = phone.getByTestId('rc-next');
  await expect(next).toBeVisible({ timeout: 15_000 });
  expect(await phone.evaluate(() => location.hash)).toBe(''); // o código saiu do URL

  // controla o Display real
  await next.click();
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).toContain('Alfa');
  await next.click();
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).toContain('Beta');

  // Extra culto: um versículo avulso aparece no telemóvel como faixa, com botão para voltar ao culto
  await studio.evaluate(async () => {
    await fetch('/api/bible/show', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref: 'jo 3:16', translations: ['sint-pt'] }) });
  });
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).toContain('alfa dezasseis');
  await expect(phone.getByTestId('extra-bar')).toBeVisible({ timeout: 8000 });
  await expect(phone.getByTestId('extra-bar')).toContainText('João 3:16');
  await phone.getByTestId('extra-back').click();
  await expect(phone.getByTestId('extra-bar')).toHaveCount(0, { timeout: 8000 });
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).toContain('Beta'); // o programa volta onde estava
  // (durante o crossfade as duas camadas coexistem meio segundo: espera-se que a antiga seja esvaziada)
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 8000 }).not.toContain('sintético');

  // Cronómetro livre: criado no Studio, controlado pelo telemóvel e projetado no Display real
  const tid = await studio.evaluate(async () => {
    const r = await fetch('/api/timers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: 'Pregação', mode: 'down', durationSeconds: 300 }) });
    return ((await r.json()) as { id: string }).id;
  });
  await phone.getByTestId('rc-tab-timers').click();
  await expect(phone.getByTestId('rc-timer')).toContainText('Pregação');
  await expect(phone.getByTestId('rc-timer-clock')).toHaveText('5:00');
  await phone.getByTestId('rc-timer-start').click();
  await expect(phone.getByTestId('rc-timer-pause')).toBeVisible({ timeout: 8000 });
  await expect.poll(() => phone.getByTestId('rc-timer-clock').innerText(), { timeout: 8000 }).toMatch(/^4:5\d$/);
  await studio.evaluate((id) => fetch(`/api/timers/${id}/project`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) }), tid);
  await expect(display.getByTestId('display-timer')).toBeVisible({ timeout: 8000 });
  await expect(display.getByTestId('display-timer')).toContainText('Pregação');
  await expect.poll(() => display.getByTestId('display-timer-clock').innerText(), { timeout: 8000 }).toMatch(/^4:\d\d$/);
  await phone.getByTestId('rc-timer-pause').click();
  await expect(phone.getByTestId('rc-timer-start')).toBeVisible({ timeout: 8000 });
  await studio.evaluate((id) => fetch(`/api/timers/${id}/project`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: false }) }), tid);
  await expect(display.getByTestId('display-timer')).toHaveCount(0, { timeout: 8000 });
  await phone.getByTestId('rc-tab-timers').click(); // o separador continua; volta ao controlo
  await phone.getByRole('button', { name: /^Controlo$|^Controle$|^Control$/ }).click();
  await expect(next).toBeVisible();

  // isolamento: do telemóvel a API de gestão está fechada
  const status = await phone.evaluate(async () => ({
    devices: (await fetch('/api/devices')).status, library: (await fetch('/api/library')).status, remote: (await fetch('/api/remote/info')).status,
    cookie: document.cookie,
  }));
  expect(status.devices).toBe(403);
  expect(status.library).toBe(403);
  expect(status.remote).toBe(403);
  expect(status.cookie).not.toContain('beamly_token');

  // o código é de uso único: a mesma URL noutra sessão falha
  const reuse = await app.evaluate(async (_e, base2) => {
    const r = await fetch(`${new URL(base2).origin}/api/pair/redeem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '0000000' }) });
    return r.status;
  }, base);
  expect(reuse).toBe(400);

  // revogar no Studio → o telemóvel volta ao ecrã de emparelhamento
  await studio.getByRole('button', { name: /Revogar|Revoke|Revocar/ }).first().click();
  await expect(phone.getByRole('button', { name: /Emparelhar|Pair|Parear|Desemparelhar/ }).first()).toBeVisible({ timeout: 15_000 });
  await expect(phone.locator('input')).toBeVisible();

  // Com conteúdo no ar (o telemóvel colocou-o) o Safe Mode está ativo: desligar o Remote fica bloqueado.
  await expect(studio.getByTestId('safe-toggle')).toHaveAttribute('data-reason', 'on_air');
  await expect(studio.getByRole('switch')).toBeDisabled();
  // Limpar o ecrã liberta o Safe Mode e então o Remote pode ser desligado.
  await nav(/Cultos|Services|Servicios/).click();
  await studio.getByRole('button', { name: /Limpar ecrã|Limpar tela|Clear screen|Limpiar pantalla/ }).first().click();
  await nav(/Central|Dispositivos|Screens|Devices/).click();
  await expect(studio.getByTestId('safe-toggle')).toHaveAttribute('data-active', 'false');
  await expect(studio.getByRole('switch')).toBeEnabled();

  // desligar o Remote: o listener fecha
  await studio.getByRole('switch').click();
  await expect.poll(async () => app.evaluate(async (_e, b) => fetch(b.replace('/remote/', '/healthz'), { signal: AbortSignal.timeout(1500) }).then(() => 'up').catch(() => 'down'), base), { timeout: 10_000 }).toBe('down');
  await app.close();
});

test('Palco: monitor local e tablet por QR, layouts, nota de palco, mensagem silenciosa e isolamento do Display', async () => {
  const dir3 = mkdtempSync(join(tmpdir(), 'beamly-e2e-stage-'));
  const { app, studio } = await launch(dir3);
  // janela no tamanho mínimo permitido: o painel lateral não pode tapar controlos
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('Studio'))?.setSize(1100, 680); });
  const nav = (re: RegExp) => studio.getByRole('button', { name: re }).first();
  const json = { 'content-type': 'application/json' };

  // culto com 2 slides, num momento "Louvor" de 10 min; saída de projeção aberta
  await newService(studio);
  await studio.getByRole('dialog').locator('input').fill('Culto Palco');
  await studio.getByRole('dialog').getByRole('button').last().click();
  await studio.getByRole('button', { name: /^Adicionar$|^Add$|^Añadir$/ }).click();
  await studio.locator('textarea').first().fill('Alfa\n\nBeta');
  await studio.getByRole('button', { name: /Adicionar ao culto|Add to service|Añadir al culto/ }).click();
  await expect(studio.locator('ol li[draggable]')).toHaveCount(2);
  await studio.evaluate(async (h) => {
    const svc = (await (await fetch('/api/services')).json()) as Array<{ id: string }>;
    const id = svc[0]!.id;
    const m = (await (await fetch(`/api/services/${id}/moments`, { method: 'POST', headers: h, body: JSON.stringify({ kind: 'worship', title: 'Louvor', responsible: 'Ana', plannedSeconds: 600 }) })).json()) as { id: string };
    const slides = (await (await fetch(`/api/services/${id}/slides`)).json()) as Array<{ id: string }>;
    await fetch('/api/slides/assign', { method: 'PUT', headers: h, body: JSON.stringify({ momentId: m.id, slideIds: slides.map((x) => x.id) }) });
  }, json);
  const outs = await studio.evaluate(() => window.beamly!.outputs.list());
  await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
  const display = await displayWindow(app);

  // Nota para o palco, escrita no Editor (separada da nota privada)
  await openPanel(studio);
  await studio.getByTestId('prod-panel').getByRole('button', { name: /^Editar$|^Edit$/ }).click();
  await studio.locator('ol li[draggable]').first().click();
  await studio.getByTestId('stage-note-input').fill('Tom G · 72 bpm');
  await studio.waitForTimeout(1200); // autosave (700 ms)

  // Studio → Dispositivos → Palco: layout "Músicos" e janela local
  await nav(/Central|Dispositivos|Screens|Devices/).click();
  await expect(studio.getByTestId('stage-card')).toBeVisible();
  await studio.getByTestId('stage-layout').selectOption('musician');
  await studio.getByTestId('stage-open').click();
  await expect.poll(() => app.windows().some((w) => w.url().includes('/stage/')), { timeout: 15_000 }).toBe(true);
  const stage = app.windows().find((w) => w.url().includes('/stage/'))!;
  await expect(stage.getByTestId('stage')).toHaveAttribute('data-layout', 'musician', { timeout: 15_000 });
  await expect(stage.getByTestId('stage-waiting')).toBeVisible();

  // Põe o 1.º slide no ar (Seguinte) e confere o palco: atual + próximo + nota; músicos não veem momento/cronómetro
  await nav(/Cultos|Services|Servicios/).click();
  await studio.getByTestId('live-next').click();
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 15_000 }).toContain('Alfa');
  await expect(stage.locator('.current')).toContainText('Alfa', { timeout: 15_000 });
  await expect(stage.getByTestId('stage-next')).toContainText('Beta');
  await expect(stage.getByTestId('stage-note')).toHaveText('Tom G · 72 bpm');
  await expect(stage.getByTestId('stage-moment')).toHaveCount(0);
  await expect(stage.getByTestId('stage-timer')).toHaveCount(0);

  // Layout "Pastor" (recarrega a janela): vê momento, cronómetro com tempo restante e relógio; não vê o "próximo" slide
  await nav(/Central|Dispositivos|Screens|Devices/).click();
  await studio.getByTestId('stage-layout').selectOption('pastor');
  await expect(stage.getByTestId('stage')).toHaveAttribute('data-layout', 'pastor', { timeout: 15_000 });
  await expect(stage.getByTestId('stage-moment')).toContainText('Louvor');
  await expect(stage.getByTestId('stage-moment')).toContainText('Ana');
  await expect(stage.getByTestId('stage-timer')).toContainText(/\d+:\d\d/);
  await expect(stage.getByTestId('stage-clock')).toBeVisible();
  await expect(stage.getByTestId('stage-next')).toHaveCount(0);

  // Mensagem silenciosa: aparece no palco, NUNCA no Display; limpar remove
  await nav(/Cultos|Services|Servicios/).click();
  await studio.getByTestId('stage-message-open').click();
  await studio.getByTestId('stage-message-input').fill('Encurtar o último refrão');
  await studio.getByTestId('stage-message-bar').getByRole('button').first().click();
  await expect(stage.getByTestId('stage-message')).toContainText('Encurtar o último refrão', { timeout: 15_000 });
  expect(await display.evaluate(() => document.body.innerText)).not.toContain('Encurtar');
  expect(await display.evaluate(() => document.body.innerText)).not.toContain('Tom G');
  await studio.getByTestId('stage-message-active').getByRole('button').click();
  await expect(stage.getByTestId('stage-message')).toHaveCount(0, { timeout: 15_000 });

  // Ecrã preto no Display: o palco continua a mostrar a letra e avisa que o Display está preto
  await studio.getByTestId('live-blank').click();
  await expect(stage.getByTestId('stage-blank')).toBeVisible({ timeout: 15_000 });
  await expect(stage.locator('.current')).toContainText('Alfa');
  await expect.poll(() => display.evaluate(() => document.body.innerText), { timeout: 15_000 }).not.toContain('Alfa'); // fade para preto e camada esvaziada
  await studio.getByTestId('live-blank').click();

  // Isolamento do monitor local: só lê
  const probe = await stage.evaluate(async (h) => ({
    msg: (await fetch('/api/stage/message', { method: 'PUT', headers: h, body: JSON.stringify({ text: 'x' }) })).status,
    devices: (await fetch('/api/devices')).status,
    slides: (await fetch('/api/library')).status,
    cookie: document.cookie,
  }), json);
  expect(probe.msg).toBe(403);
  expect(probe.devices).toBe(403);
  expect(probe.slides).toBe(403);
  expect(probe.cookie).not.toContain('beamly_token');

  // Tablet por QR (precisa do Remote ligado → listener de rede)
  await nav(/Central|Dispositivos|Screens|Devices/).click();
  await studio.getByRole('switch').click();
  const noNet = await studio.getByText(/Sem rede|No network|Sin red/).first().isVisible().catch(() => false);
  if (!noNet) {
    await studio.getByTestId('stage-layout').selectOption('worship');
    await expect(studio.getByTestId('stage-code')).toHaveText(/^\d{7}$/, { timeout: 10_000 });
    await expect(studio.getByTestId('stage-code')).toHaveText(/^\d{7}$/);
    const scode = (await studio.getByTestId('stage-code').innerText()).trim();
    const urlText = await studio.getByText(/http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/stage\//).first().innerText();
    const base = /http:\/\/[\d.]+:\d+\/stage\//.exec(urlText)![0];
    await app.evaluate(({ BrowserWindow }, url) => {
      const w = new BrowserWindow({ width: 1024, height: 600, show: false, webPreferences: { partition: 'tablet-sim', sandbox: true, contextIsolation: true } });
      void w.loadURL(url);
    }, `${base}?layout=worship#${scode}`);
    await expect.poll(() => app.windows().filter((w) => w.url().includes('/stage/')).length, { timeout: 15_000 }).toBeGreaterThan(1);
    const tablet = app.windows().filter((w) => w.url().includes('/stage/')).find((w) => w !== stage)!;
    await expect(tablet.getByTestId('stage')).toHaveAttribute('data-layout', 'worship', { timeout: 15_000 });
    await expect(tablet.locator('.current')).toContainText('Alfa', { timeout: 8000 });
    expect(await tablet.evaluate(() => location.hash)).toBe(''); // o código saiu do URL
    expect(await tablet.evaluate(() => (fetch('/api/stage/message', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }) }).then((r) => r.status)))).toBe(403);

    // revogar no Studio → o tablet volta ao ecrã de emparelhamento
    await studio.getByTestId('stage-card').getByRole('button', { name: /Revogar|Revoke|Revocar/ }).first().click();
    await expect(tablet.locator('input')).toBeVisible({ timeout: 15_000 });
    // com conteúdo no ar o Safe Mode bloqueia o interruptor do Remote; limpar o ecrã liberta-o
    await expect(studio.getByRole('switch')).toBeDisabled();
    await nav(/Cultos|Services|Servicios/).click();
    await studio.getByRole('button', { name: /Limpar ecrã|Limpar tela|Clear screen|Limpiar pantalla/ }).first().click();
    await nav(/Central|Dispositivos|Screens|Devices/).click();
    await expect(studio.getByRole('switch')).toBeEnabled();
    await studio.getByRole('switch').click(); // desliga o Remote
  }

  // fechar o monitor local
  await studio.getByTestId('stage-close').click();
  await expect.poll(() => app.windows().filter((w) => w.url().includes('/stage/') && !w.isClosed()).length, { timeout: 10_000 }).toBeLessThanOrEqual(1);
  await app.close();
});

test('Bíblia: importar com declaração de licença, pesquisar por referência, adicionar ao culto, Quick Find e Safe Mode', async () => {
  const dir4 = mkdtempSync(join(tmpdir(), 'beamly-e2e-bible-'));
  // Bíblia SINTÉTICA (texto inventado para o teste): nenhuma tradução real é distribuída com o Beamly.
  const file = join(dir4, 'sintetica.json');
  writeFileSync(file, JSON.stringify({
    format: 'beamly-bible-1', name: 'Tradução Sintética', abbreviation: 'SINT', language: 'pt', source: 'fixture de teste', license: 'public-domain',
    books: { 43: { 3: { 16: 'Texto sintético alfa dezasseis.', 17: 'Texto sintético beta dezassete.', 18: 'Texto sintético gama dezoito.' } } },
  }));
  process.env.BEAMLY_E2E_BIBLE_FILE = file; // gancho de teste: o diálogo nativo de ficheiros não é controlável
  try {
    const { app, studio } = await launch(dir4);
    const nav = (re: RegExp) => studio.getByRole('button', { name: re }).first();
    const json = { 'content-type': 'application/json' };
    const slideCount = () => studio.evaluate(async () => {
      const svc = (await (await fetch('/api/services')).json()) as Array<{ id: string }>;
      return ((await (await fetch(`/api/services/${svc[0]!.id}/slides`)).json()) as unknown[]).length;
    });

    await newService(studio);
    await studio.getByRole('dialog').locator('input').fill('Culto Bíblia');
    await studio.getByRole('dialog').getByRole('button').last().click();
    await expect.poll(slideCount).toBe(0);
    const outs = await studio.evaluate(() => window.beamly!.outputs.list());
    await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
    const display = await displayWindow(app);

    // Sem tradução instalada: explica porquê (não há Bíblia embutida) e oferece importar
    await nav(/Bíblia|Bible|Biblia/).click();
    await expect(studio.getByTestId('bible-empty')).toBeVisible();

    // Importar: só instala com a declaração de direitos marcada
    await studio.getByTestId('bible-import').click();
    await studio.getByTestId('bible-pick').click();
    await expect(studio.getByTestId('bible-summary')).toContainText('3');
    await expect(studio.getByTestId('bible-install')).toBeDisabled();
    await studio.getByTestId('bible-declare').check();
    await expect(studio.getByTestId('bible-install')).toBeEnabled();
    await studio.getByTestId('bible-install').click();
    await expect(studio.getByTestId('bible-installed')).toHaveCount(1);

    // Referência → passagem, com o nome do livro no idioma do Studio
    await studio.getByTestId('bible-q').fill('jo 3:16-17');
    await expect(studio.getByTestId('bible-label')).toContainText('João 3:16');
    await expect(studio.getByTestId('bible-verse')).toHaveCount(2);
    await expect(studio.getByTestId('bible-passage')).toContainText('alfa dezasseis');
    // referência inválida não rebenta; texto livre pesquisa palavras
    await studio.getByTestId('bible-q').fill('gama');
    await expect(studio.getByTestId('bible-hits')).toContainText('João 3:18');

    // Adicionar ao culto: cria slides; NADA vai ao ar e o Display não mostra o texto
    await studio.getByTestId('bible-q').fill('jo 3:16-17');
    await expect(studio.getByTestId('bible-verse')).toHaveCount(2);
    await studio.getByTestId('bible-add').click();
    await expect.poll(slideCount).toBeGreaterThan(0);
    const afterAdd = await slideCount();
    expect(await display.locator('body').innerText()).not.toContain('sintético');

    // Quick Find: versículo pedido de improviso → slide em Preview (nunca no ar)
    await nav(/Cultos|Services|Servicios/).click();
    await studio.keyboard.press('Control+k');
    await studio.getByTestId('qf-input').fill('jo 3:18');
    await expect(studio.getByTestId('qf-list')).toContainText('João 3:18');
    await studio.getByTestId('qf-input').press('Enter');
    await expect.poll(slideCount).toBeGreaterThan(afterAdd);
    expect(await display.locator('body').innerText()).not.toContain('sintético');

    // Safe Mode bloqueia remover a tradução (423), mas ler e adicionar continuam permitidos
    await studio.getByTestId('safe-toggle').click();
    await expect(studio.getByTestId('safe-toggle')).toHaveAttribute('data-active', 'true');
    const del = await studio.evaluate(async () => {
      const list = (await (await fetch('/api/bible/translations')).json()) as Array<{ id: string }>;
      return (await fetch(`/api/bible/translations/${list[0]!.id}`, { method: 'DELETE' })).status;
    });
    expect(del).toBe(423);
    const read = await studio.evaluate(async () => (await fetch('/api/bible/lookup?ref=jo%203:16&t=')).status);
    expect([200, 400]).toContain(read);
    await studio.getByTestId('safe-toggle').click();
    await expect(studio.getByTestId('safe-toggle')).toHaveAttribute('data-active', 'false');

    // fora do Safe Mode a remoção funciona e a lista volta ao estado vazio
    await nav(/Bíblia|Bible|Biblia/).click();
    await studio.getByRole('button', { name: /^Remover$|^Remove$|^Eliminar$/ }).first().click();
    await studio.getByTestId('bible-remove-confirm').click();
    await expect(studio.getByTestId('bible-empty')).toBeVisible();
    void json;
    await app.close();
  } finally {
    delete process.env.BEAMLY_E2E_BIBLE_FILE;
    rmSync(dir4, { recursive: true, force: true });
  }
});

test('Projeção: abrir e fechar com um clique, pelo botão do ecrã de projeção e com Esc', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-proj-'));
  const { app, studio } = await launch(dir);
  try {
    const btn = studio.getByTestId('projection-toggle');
    const displays = () => app.windows().filter((w) => w.url().includes('/display/') && !w.isClosed()).length;
    await expect(btn).toHaveAttribute('data-open', 'false');

    // 1 clique abre, 1 clique fecha
    await btn.click();
    await displayWindow(app);
    await expect(btn).toHaveAttribute('data-open', 'true');
    await btn.click();
    await expect.poll(displays, { timeout: 10_000 }).toBe(0);
    await expect(btn).toHaveAttribute('data-open', 'false');

    // a própria janela de projeção consegue fechar-se (botão "Fechar projeção" do ecrã)
    await btn.click();
    const d = await displayWindow(app);
    await d.evaluate(() => { (document.querySelector('a[href="/display/close"]') as HTMLAnchorElement).click(); });
    await expect.poll(displays, { timeout: 10_000 }).toBe(0);
    await expect(btn).toHaveAttribute('data-open', 'false');

    // Esc na janela de projeção fecha-a
    await btn.click();
    const d2 = await displayWindow(app);
    // espera que a página esteja montada (o ouvinte de Esc só existe depois) e repete a tecla até a janela fechar:
    // num runner lento a primeira pode chegar antes de a página estar pronta
    await d2.waitForSelector('a[href="/display/close"]', { state: 'attached', timeout: 15_000 });
    await expect.poll(async () => {
      if (displays() > 0) await d2.keyboard.press('Escape').catch(() => {}); // a janela fecha-se enquanto a tecla ainda está a ser enviada
      return displays();
    }, { timeout: 20_000, intervals: [250, 500, 1000] }).toBe(0);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('Bíblia rápida (extra culto): projetar um versículo avulso, andar de versículo em versículo e voltar ao culto', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-qb-'));
  const { app, studio } = await launch(dir);
  try {
    // Bíblia SINTÉTICA instalada pela API (texto inventado; nenhuma tradução real nos testes).
    await studio.evaluate(async () => {
      const content = JSON.stringify({ format: 'beamly-bible-1', name: 'Sintética', abbreviation: 'SINT', language: 'pt', books: { 43: { 3: { 16: 'Texto sintético alfa dezasseis.', 17: 'Texto sintético beta dezassete.', 18: 'Texto sintético gama dezoito.' } } } });
      const h = { 'content-type': 'application/json' };
      const i = (await (await fetch('/api/bible/inspect', { method: 'POST', headers: h, body: JSON.stringify({ content }) })).json()) as { token: string };
      await fetch('/api/bible/import', { method: 'POST', headers: h, body: JSON.stringify({ token: i.token, name: 'Sintética', abbreviation: 'SINT', language: 'pt', license: 'public-domain', declared: true }) });
    });
    const outs = await studio.evaluate(() => window.beamly!.outputs.list());
    await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
    const display = await displayWindow(app);
    const onScreen = () => display.locator('body').innerText();

    await studio.keyboard.press('Control+b');
    const input = studio.getByTestId('qb-input');
    await expect(input).toBeVisible();

    // escrever mostra uma pré-visualização, mas NADA vai para o ecrã
    await input.fill('jo 3:16');
    await expect(studio.getByTestId('quick-bible')).toContainText('alfa dezasseis');
    expect(await onScreen()).not.toContain('sintético');

    // Enter projeta, sem culto aberto e sem criar slides
    await input.press('Enter');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('alfa dezasseis');
    await expect(studio.getByTestId('extra-bar')).toBeVisible();

    // ↓ próximo versículo, ↓ outro, ↓ no fim avisa e não muda o ecrã, ↑ volta atrás
    await input.press('ArrowDown');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('beta dezassete');
    await input.press('ArrowDown');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('gama dezoito');
    await input.press('ArrowDown');
    await expect(studio.getByTestId('qb-msg')).toContainText(/mais versículos|more verses|más versículos/);
    expect(await onScreen()).toContain('gama dezoito');
    await input.press('ArrowUp');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('beta dezassete');

    // Esc fecha o painel, o extra continua no ar; Esc outra vez volta ao culto (ecrã sem o versículo)
    await studio.keyboard.press('Escape');
    await expect(studio.getByTestId('qb-input')).toHaveCount(0);
    await expect(studio.getByTestId('extra-bar')).toBeVisible();
    expect(await onScreen()).toContain('beta dezassete');
    await studio.keyboard.press('Escape');
    await expect(studio.getByTestId('extra-bar')).toHaveCount(0);
    await expect.poll(onScreen, { timeout: 8000 }).not.toContain('sintético');

    // o botão "Voltar ao culto" do painel também limpa
    await studio.keyboard.press('Control+b');
    await studio.getByTestId('qb-input').fill('jo 3:18');
    await studio.getByTestId('qb-show').click();
    await expect.poll(onScreen, { timeout: 8000 }).toContain('gama dezoito');
    await studio.getByTestId('qb-back').click();
    await expect.poll(onScreen, { timeout: 8000 }).not.toContain('sintético');
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('Sense e Bíblia rápida: procuram pelas palavras do versículo e o Enter mostra-o no ecrã', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-words-'));
  const { app, studio } = await launch(dir);
  try {
    // Bíblia SINTÉTICA (texto inventado): João 3:16-17 e Romanos 8:28. Isaías 53 NÃO existe nela, de propósito.
    await studio.evaluate(async () => {
      const content = JSON.stringify({ format: 'beamly-bible-1', name: 'Sintética', abbreviation: 'SINT', language: 'pt', books: { 43: { 3: { 16: 'Texto sintético alfa dezasseis.', 17: 'Texto sintético beta dezassete.' } }, 45: { 8: { 28: 'Texto sintético delta vinte e oito.' } } } });
      const h = { 'content-type': 'application/json' };
      const i = (await (await fetch('/api/bible/inspect', { method: 'POST', headers: h, body: JSON.stringify({ content }) })).json()) as { token: string };
      await fetch('/api/bible/import', { method: 'POST', headers: h, body: JSON.stringify({ token: i.token, name: 'Sintética', abbreviation: 'SINT', language: 'pt', license: 'public-domain', declared: true }) });
    });
    const outs = await studio.evaluate(() => window.beamly!.outputs.list());
    await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
    const display = await displayWindow(app);
    const onScreen = () => display.locator('body').innerText();

    await studio.keyboard.press('Control+b');
    await expect(studio.getByTestId('qb-input')).toBeVisible();
    if (!(await studio.getByTestId('sense-panel').isVisible())) await studio.getByTestId('sense-toggle').click();
    await expect(studio.getByTestId('sense-panel')).toBeVisible();

    // Duas frases: uma existe, a outra não. A que não existe nunca se pode usar (não se inventa).
    // Escrever (com espaços e Enter) na caixa do Sense não dispara atalhos do culto.
    const said = studio.getByTestId('sense-text');
    await said.fill('texto sintetico alfa');
    await expect(studio.getByTestId('qb-match').first()).toContainText('João 3:16');
    await said.press('Enter');
    await expect(studio.getByTestId('qb-input')).toHaveValue('João 3:16');
    await expect(studio.getByTestId('extra-bar')).toBeAttached();
    await expect(said).toHaveValue('texto sintetico alfa'); // o Enter não desceu uma linha
    // o campo principal também aceita palavras
    await studio.getByTestId('qb-input').fill('sintetico alfa');
    await expect(studio.getByTestId('qb-match').first()).toContainText('João 3:16');
    await studio.getByTestId('qb-input').press('Enter');
    await expect(studio.getByTestId('qb-input')).toHaveValue('João 3:16');
    await expect(studio.getByTestId('qb-matches')).toHaveCount(0);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('Beamly Sense: propõe passagens a partir do que foi dito, confirma na tradução e só projeta com Enter', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-sense-'));
  const { app, studio } = await launch(dir);
  try {
    // Bíblia SINTÉTICA (texto inventado): João 3:16-17 e Romanos 8:28. Isaías 53 NÃO existe nela, de propósito.
    await studio.evaluate(async () => {
      const content = JSON.stringify({ format: 'beamly-bible-1', name: 'Sintética', abbreviation: 'SINT', language: 'pt', books: { 43: { 3: { 16: 'Texto sintético alfa dezasseis.', 17: 'Texto sintético beta dezassete.' } }, 45: { 8: { 28: 'Texto sintético delta vinte e oito.' } } } });
      const h = { 'content-type': 'application/json' };
      const i = (await (await fetch('/api/bible/inspect', { method: 'POST', headers: h, body: JSON.stringify({ content }) })).json()) as { token: string };
      await fetch('/api/bible/import', { method: 'POST', headers: h, body: JSON.stringify({ token: i.token, name: 'Sintética', abbreviation: 'SINT', language: 'pt', license: 'public-domain', declared: true }) });
    });
    const outs = await studio.evaluate(() => window.beamly!.outputs.list());
    await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
    const display = await displayWindow(app);
    const onScreen = () => display.locator('body').innerText();

    await studio.keyboard.press('Control+b');
    await expect(studio.getByTestId('qb-input')).toBeVisible();
    if (!(await studio.getByTestId('sense-panel').isVisible())) await studio.getByTestId('sense-toggle').click();
    await expect(studio.getByTestId('sense-panel')).toBeVisible();

    // Duas frases: uma existe, a outra não. A que não existe nunca se pode usar (não se inventa).
    // Escrever (com espaços e Enter) na caixa do Sense não dispara atalhos do culto.
    const said = studio.getByTestId('sense-text');
    await said.fill('abram em João capítulo três versículo dezasseis e depois Isaías capítulo 53 versículo 5');
    await expect(studio.getByTestId('sense-hit')).toHaveCount(2);
    const [ok, missing] = [studio.getByTestId('sense-hit').nth(0), studio.getByTestId('sense-hit').nth(1)];
    await expect(ok).toHaveAttribute('data-found', 'true');
    await expect(ok).toHaveAttribute('data-confidence', 'high');
    await expect(ok).toContainText('João 3:16');
    await expect(ok).toContainText('alfa dezasseis'); // pré-visualização do versículo
    await expect(missing).toHaveAttribute('data-found', 'false');
    await expect(missing).toHaveAttribute('data-confidence', 'low');
    await expect(missing).toBeDisabled();
    expect(await onScreen()).not.toContain('sintético'); // propor NÃO projeta

    // Escolher a proposta só a põe na pré-visualização; o foco passa para o campo da referência
    await ok.click();
    await expect(studio.getByTestId('qb-input')).toHaveValue('João 3:16');
    await expect(studio.getByTestId('qb-input')).toBeFocused();
    await expect(studio.getByTestId('quick-bible')).toContainText('alfa dezasseis');
    expect(await onScreen()).not.toContain('sintético');

    // Enter é que projeta
    await studio.getByTestId('qb-input').press('Enter');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('alfa dezasseis');

    // fala corrente não propõe nada; números por extenso dão confiança média
    await said.fill('hoje o culto começa às dezanove horas');
    await expect(studio.getByTestId('sense-none')).toBeVisible();
    await said.fill('Romanos oito vinte e oito');
    await expect(studio.getByTestId('sense-hit')).toHaveCount(1);
    await expect(studio.getByTestId('sense-hit')).toHaveAttribute('data-confidence', 'medium');

    // histórico da sessão (só referências, nunca a transcrição) e limpar
    await expect(studio.getByTestId('sense-history')).toContainText('João 3:16');
    await expect(studio.getByTestId('sense-history')).toContainText('Romanos 8:28');
    await studio.getByTestId('sense-clear').click();
    await expect(studio.getByTestId('sense-history')).toHaveCount(0);
    await expect(said).toHaveValue('');
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('primeiros passos, estados vazios, gravação visível e Modo Voluntário', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-vol-'));
  const { app, studio } = await launch(dir);
  try {
    // ── Primeira utilização: guia de primeiros passos em vez de um ecrã vazio ──
    await expect(studio.getByTestId('getting-started')).toBeVisible();
    // ── Estados vazios com ação ──
    await studio.getByTestId('nav-library').click();
    await expect(studio.getByTestId('song-new')).toBeVisible(); // louvores: "Novo louvor" / "Importar louvores"
    await studio.getByTestId('lib-tab-other').click();
    await expect(studio.getByTestId('empty-state')).toBeVisible();
    await studio.getByTestId('empty-state').getByRole('button').click(); // "Ir para Cultos"
    await expect(studio.getByTestId('getting-started')).toBeVisible();
    await studio.getByTestId('nav-media').click();
    await expect(studio.getByTestId('empty-state').getByRole('button')).toBeVisible(); // "Carregar imagem ou vídeo"
    await studio.getByTestId('nav-services').click();

    // ── Criar o culto pelo guia; um culto vazio abre o painel em "Adicionar" ──
    await studio.getByTestId('onb-create').click();
    await studio.getByRole('dialog').locator('input').fill('Culto de domingo');
    await studio.getByRole('dialog').getByRole('button').last().click();
    await expect(studio.getByTestId('prod-panel')).toBeVisible();
    await studio.locator('textarea').first().fill('Estrofe um\nlinha dois\n\nEstrofe dois');
    await studio.getByRole('button', { name: /Adicionar ao culto|Add to service|Añadir al culto/ }).click();
    await expect(studio.locator('ol li[draggable]')).toHaveCount(2);
    // a contagem na lista de cultos acompanha os slides (antes ficava em "0 slides")
    await expect(studio.getByText(/\b2 (slides|diapositivas)\b/).first()).toBeVisible();

    // ── Gravação visível ao editar ──
    await openPanel(studio);
    await studio.getByTestId('prod-panel').getByRole('button', { name: /^Editar$|^Edit$/ }).click();
    await studio.locator('ol li[draggable]').first().click();
    await studio.getByTestId('prod-panel').locator('input').first().fill('Título novo');
    await expect(studio.getByTestId('save-state')).toHaveAttribute('data-state', 'saved', { timeout: 6000 });

    // ── Modo Voluntário: só o essencial ──
    await studio.getByTestId('mode-volunteer').click();
    await expect(studio.getByTestId('volunteer-view')).toBeVisible();
    for (const hidden of ['nav-library', 'nav-bible', 'nav-media', 'nav-devices', 'nav-settings', 'side-search', 'safe-toggle', 'svc-new', 'panel-toggle']) await expect(studio.getByTestId(hidden)).toHaveCount(0);
    await expect(studio.getByTestId('quick-bible-open')).toBeVisible(); // o pastor pode pedir um versículo de improviso
    await expect(studio.locator('ol li[draggable]')).toHaveCount(0); // sem arrastar, editar nem apagar
    const rows = studio.getByTestId('vol-slide');
    await expect(rows).toHaveCount(2);

    // o botão grande mostra sempre o que está em "A seguir" (aqui, a primeira passagem)
    await expect(rows.nth(0)).toHaveAttribute('data-preview', 'true');
    await studio.getByTestId('vol-next').click();
    await expect(rows.nth(0)).toHaveAttribute('data-live', 'true');
    // escolher na lista não mexe na tela: só muda o que vem a seguir
    await expect(rows.nth(1)).toHaveAttribute('data-preview', 'true');
    await rows.nth(1).click();
    await expect(rows.nth(0)).toHaveAttribute('data-live', 'true');
    await studio.getByTestId('vol-next').click();
    await expect(rows.nth(1)).toHaveAttribute('data-live', 'true');
    await studio.getByTestId('vol-prev').click();
    await expect(rows.nth(0)).toHaveAttribute('data-live', 'true');
    await studio.getByTestId('vol-blank').click();
    await expect(studio.getByTestId('vol-blank')).toHaveAttribute('aria-pressed', 'true');
    await studio.getByTestId('vol-blank').click();
    await expect(studio.getByTestId('vol-blank')).toHaveAttribute('aria-pressed', 'false');

    // o modo fica guardado e volta-se ao Operador com tudo à vista
    await studio.reload();
    await expect(studio.getByTestId('volunteer-view')).toBeVisible();
    await studio.getByTestId('mode-operator').click();
    await expect(studio.getByTestId('nav-library')).toBeVisible();
    await expect(studio.getByTestId('volunteer-view')).toHaveCount(0);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('biblioteca musical: importar, pesquisar, arranjos, inserir no culto, histórico, favoritos e duplicados', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-songs-'));
  const { app, studio } = await launch(dir);
  const OL = '<?xml version="1.0"?><song><properties><titles><title>Rei Sobre Todos</title></titles><authors><author>Rui</author></authors></properties><lyrics><verse name="v1"><lines>Rei sobre todos<br/>Senhor do universo</lines></verse><verse name="c1"><lines>Aleluia ao Cordeiro<br/>Aleluia ao Rei</lines></verse></lyrics></song>';
  const rows = studio.getByTestId('song-row');
  try {
    // ── Biblioteca vazia: ações claras ──
    await studio.getByTestId('nav-library').click();
    await expect(studio.getByTestId('song-new')).toBeVisible();

    // ── Importar: um ficheiro OpenLyrics e uma letra colada com marcadores ──
    await studio.getByTestId('song-import').click();
    await studio.getByTestId('song-import-files').setInputFiles({ name: 'rei.xml', mimeType: 'text/xml', buffer: Buffer.from(OL) });
    await expect(studio.getByTestId('song-import-count')).toBeVisible();
    await studio.getByTestId('song-import-paste-title').fill('Grande é o Senhor');
    await studio.getByTestId('song-import-paste').fill('[Verso 1]\nGrande é o Senhor\ne digno de louvor\n\n[Refrão]\nSanto é o seu nome\n\n[Verso 2]\nFiel e verdadeiro');
    await studio.getByTestId('song-import-run').click();
    await expect(studio.getByTestId('song-import-report')).toContainText('Rei Sobre Todos');
    await expect(studio.getByTestId('song-import-report')).toContainText('Grande é o Senhor');
    await studio.getByRole('dialog').getByRole('button', { name: /^Fechar$|^Close$|^Cerrar$/ }).click();
    await expect(rows).toHaveCount(2);

    // ── Pesquisa por um trecho da letra (sem acentos) ──
    await studio.getByTestId('song-search').fill('cordeiro');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Rei Sobre Todos');
    await studio.getByTestId('song-search').fill('');

    // ── Editar: arranjo com o refrão repetido ──
    await rows.filter({ hasText: 'Grande é o Senhor' }).click();
    await expect(studio.getByTestId('song-section')).toHaveCount(3);
    await studio.getByTestId('song-add-arrangement').click();
    await expect(studio.getByTestId('arr-step')).toHaveCount(3);
    await studio.getByTestId('arr-add').selectOption({ label: 'Refrão' });
    await expect(studio.getByTestId('arr-step')).toHaveCount(4);
    await expect(studio.getByTestId('song-dirty')).toBeVisible();
    await studio.getByTestId('song-save').click();
    await expect(studio.getByTestId('song-dirty')).toHaveCount(0);
    await expect(studio.getByTestId('song-insert')).toBeDisabled(); // sem culto aberto

    // ── Criar um culto e acrescentar o louvor pelo arranjo ──
    await studio.getByTestId('nav-services').click();
    await studio.getByTestId('onb-create').click();
    await studio.getByRole('dialog').locator('input').fill('Culto de louvor');
    await studio.getByRole('dialog').getByRole('button').last().click();
    await expect(studio.getByTestId('prod-panel')).toBeVisible();
    await studio.getByTestId('nav-library').click();
    await rows.filter({ hasText: 'Grande é o Senhor' }).click();
    await studio.getByTestId('song-arr-select').selectOption({ index: 1 }); // o arranjo criado
    await expect(studio.getByTestId('song-insert')).toBeEnabled();
    await studio.getByTestId('song-insert').click();
    await expect(studio.getByTestId('song-history')).toContainText('Culto de louvor');
    await studio.getByTestId('nav-services').click();
    await expect(studio.locator('ol li[draggable]')).toHaveCount(4); // Verso 1, Refrão, Verso 2, Refrão
    await expect(studio.locator('ol li[draggable]').nth(1)).toContainText('Santo é o seu nome');
    await expect(studio.locator('ol li[draggable]').nth(3)).toContainText('Santo é o seu nome');

    // ── Escolher um louvor dentro do culto (painel Biblioteca) ──
    await openPanel(studio);
    await studio.getByTestId('prod-panel').getByRole('button', { name: /^Biblioteca$|^Library$/ }).click();
    await studio.getByTestId('song-picker-search').fill('universo');
    await expect(studio.getByTestId('song-pick-row')).toHaveCount(1);
    await studio.getByTestId('song-pick-insert').click();
    await expect(studio.locator('ol li[draggable]')).toHaveCount(6); // + Verso 1 e Refrão do "Rei Sobre Todos"

    // ── Quick Find acha o louvor ──
    await studio.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
    await studio.getByTestId('qf-input').fill('cordeiro');
    await expect(studio.locator('[data-testid="qf-list"] [data-kind="song"]').first()).toBeVisible();
    await studio.keyboard.press('Escape');

    // ── Favoritos e contagem de uso ──
    await studio.getByTestId('nav-library').click();
    await rows.filter({ hasText: 'Rei Sobre Todos' }).getByTestId('song-fav').click();
    await studio.getByTestId('song-filter-fav').click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Rei Sobre Todos');
    await studio.getByTestId('song-filter-used').click();
    await expect(rows).toHaveCount(2);

    // ── Duplicados: o mesmo título é saltado; com a opção marcada entra e aparece como repetido ──
    await studio.getByTestId('song-filter-all').click();
    await studio.getByTestId('song-import').click();
    await studio.getByTestId('song-import-paste-title').fill('GRANDE E O SENHOR');
    await studio.getByTestId('song-import-paste').fill('Outra letra qualquer\nsem relação');
    await studio.getByTestId('song-import-run').click();
    await expect(studio.getByTestId('song-import-report')).toContainText(/repetido|duplicate|repetida/i);
    await expect(rows).toHaveCount(2);
    await studio.getByRole('dialog').locator('input[type="checkbox"]').check();
    await studio.getByTestId('song-import-paste-title').fill('GRANDE E O SENHOR');
    await studio.getByTestId('song-import-paste').fill('Outra letra qualquer\nsem relação');
    await studio.getByTestId('song-import-run').click();
    await studio.getByRole('dialog').getByRole('button', { name: /^Fechar$|^Close$|^Cerrar$/ }).click();
    await expect(rows).toHaveCount(3);
    await studio.getByTestId('song-filter-dups').click();
    await expect(rows).toHaveCount(2);

    // ── ZIP e pasta: lista, pesquisa e escolha antes de gravar ──
    const pack = mkdtempSync(join(tmpdir(), 'beamly-pack-'));
    mkdirSync(join(pack, 'letras'));
    for (const n of ['Alfa', 'Beta', 'Gama']) writeFileSync(join(pack, 'letras', `${n}.txt`), `Letra ${n}\nsegunda linha`);
    await studio.getByTestId('song-filter-all').click();
    await studio.getByTestId('song-import').click();
    await studio.getByTestId('song-import-zip').setInputFiles(fileURLToPath(new URL('./fixtures/letras.zip', import.meta.url))); // guardado: o Windows do GitHub não tem `zip`
    await expect(studio.getByTestId('song-import-count')).toContainText('3');
    await studio.getByTestId('song-import-list').getByRole('button').last().click(); // limpar
    await studio.getByTestId('song-import-find').fill('bet');
    await studio.getByTestId('song-import-list').getByRole('checkbox').check();
    await studio.getByTestId('song-import-run').click();
    await expect(studio.getByTestId('song-import-report')).toContainText('Beta');
    await expect(studio.getByTestId('song-import-report')).not.toContainText('Alfa');
    await studio.getByTestId('song-import-folder').setInputFiles(join(pack, 'letras'));
    await expect(studio.getByTestId('song-import-count')).toContainText('3');
    await studio.getByRole('dialog').getByRole('button', { name: /^Fechar$|^Close$|^Cerrar$/ }).click();
    await expect(rows).toHaveCount(4);

    // ── O que não é letra não vem marcado, e a última importação desfaz-se ──
    await studio.getByTestId('song-import').click();
    await studio.getByTestId('song-import-files').setInputFiles([
      { name: 'Delta.txt', mimeType: 'text/plain', buffer: Buffer.from('Letra Delta\nsegunda linha') },
      { name: 'codigo.txt', mimeType: 'text/plain', buffer: Buffer.from('/*! @license */\nfunction (a) {}') },
      { name: 'LICENSE.txt', mimeType: 'text/plain', buffer: Buffer.from('MIT') },
    ]);
    await expect(studio.getByTestId('song-import-count')).toContainText(/1 .*2/);
    await expect(studio.getByTestId('song-import-list')).toContainText('Letra Delta / segunda linha');
    await studio.getByTestId('song-import-run').click();
    await expect(studio.getByTestId('song-import-report')).toContainText('Delta');
    studio.once('dialog', (d) => void d.accept());
    await studio.getByTestId('song-import-undo').click();
    await expect(studio.getByTestId('song-import-notice')).toContainText('1');
    await studio.getByRole('dialog').getByRole('button', { name: /^Fechar$|^Close$|^Cerrar$/ }).click();
    await expect(rows).toHaveCount(4);
    rmSync(pack, { recursive: true, force: true });

    // ── Persistência: depois de reiniciar, tudo continua lá (arranjo, favorito, histórico) ──
    await app.close();
    const again = await launch(dir);
    try {
      await again.studio.getByTestId('nav-library').click();
      await expect(again.studio.getByTestId('song-row')).toHaveCount(4);
      await again.studio.getByTestId('song-filter-fav').click();
      await expect(again.studio.getByTestId('song-row')).toHaveCount(1);
      await again.studio.getByTestId('song-filter-used').click();
      await again.studio.getByTestId('song-row').first().click();
      await expect(again.studio.getByTestId('song-history')).toBeVisible();
    } finally { await again.app.close(); }
  } finally { await app.close().catch(() => undefined); rmSync(dir, { recursive: true, force: true }); }
});

test('fundos de natureza (Pexels): pede a chave, valida o formato e nunca a mostra', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-pexels-'));
  const { app, studio } = await launch(dir);
  try {
    await studio.getByTestId('nav-media').click();
    await expect(studio.getByTestId('media-tab-mine')).toHaveAttribute('aria-selected', 'true');
    await studio.getByTestId('media-tab-pexels').click();
    // sem chave: explica e pede, sem fazer pedidos à rede
    await expect(studio.getByTestId('pexels-setup')).toBeVisible();
    await expect(studio.getByTestId('pexels-key-save')).toBeDisabled();
    // o campo esconde a chave e o botão de obter a chave existe como ligação segura (abre no navegador)
    await expect(studio.getByTestId('pexels-key-input')).toHaveAttribute('type', 'password');
    await expect(studio.getByTestId('pexels-setup').getByRole('button', { name: /chave gratuita|free key|clave gratuita/i })).toBeVisible();
    // uma chave com formato errado é recusada pelo servidor e o ecrã continua a pedir a chave
    await studio.getByTestId('pexels-key-input').fill('curta');
    await studio.getByTestId('pexels-key-save').click();
    await expect(studio.getByTestId('pexels-setup')).toBeVisible();
    await expect(studio.getByTestId('pexels-grid')).toHaveCount(0);
    // a chave nunca é uma definição legível pelo renderer
    const status = await studio.evaluate(async () => ({ key: (await fetch('/api/settings/pexels.key')).status, st: await (await fetch('/api/pexels/status')).text() }));
    expect(status.key).toBe(404);
    expect(status.st).not.toContain('curta');
    // voltar aos meus ficheiros
    await studio.getByTestId('media-tab-mine').click();
    await expect(studio.getByTestId('pexels-setup')).toHaveCount(0);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('cronómetros livres: criar, iniciar, pausar, repor, mostrar no ecrã e persistir', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-tm-'));
  const { app, studio } = await launch(dir);
  try {
    await newService(studio);
    await studio.getByRole('dialog').locator('input').fill('Culto cronómetros');
    await studio.getByRole('dialog').getByRole('button').last().click();
    await openPanel(studio);
    await studio.getByTestId('panel-tab-timers').click();
    await expect(studio.getByTestId('timers-panel')).toBeVisible();

    // contagem decrescente de 5 minutos; duração inválida é recusada
    await studio.getByTestId('timer-label').fill('Pregação');
    await studio.getByTestId('timer-duration').fill('abc');
    await studio.getByTestId('timer-create').click();
    await expect(studio.getByTestId('timer-row')).toHaveCount(0);
    await studio.getByTestId('timer-duration').fill('5');
    await studio.getByTestId('timer-create').click();
    await expect(studio.getByTestId('timer-row')).toHaveCount(1);
    await expect(studio.getByTestId('timer-clock')).toHaveText('5:00');

    // cronómetro que conta para cima
    await studio.getByTestId('timer-label').fill('Aviso');
    await studio.getByTestId('timer-mode-up').click();
    await studio.getByTestId('timer-create').click();
    await expect(studio.getByTestId('timer-row')).toHaveCount(2);

    // iniciar: conta e aparece a pastilha na barra de controlo
    const first = studio.getByTestId('timer-row').first();
    await first.getByTestId('timer-start').click();
    await expect(studio.getByTestId('timer-chips')).toContainText('Pregação');
    await expect.poll(() => first.getByTestId('timer-clock').innerText(), { timeout: 8000 }).toMatch(/^4:5\d$/);
    // pausar congela; repor volta a 5:00 e tira a pastilha
    await first.getByTestId('timer-pause').click();
    await expect(studio.getByTestId('timer-chips')).toHaveCount(0);
    const frozen = await first.getByTestId('timer-clock').innerText();
    await studio.waitForTimeout(1300);
    expect(await first.getByTestId('timer-clock').innerText()).toBe(frozen);
    await first.getByTestId('timer-reset').click();
    await expect(first.getByTestId('timer-clock')).toHaveText('5:00');

    // projetar: só um de cada vez; o ecrã preto continua a mandar
    const outs = await studio.evaluate(() => window.beamly!.outputs.list());
    await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
    const display = await displayWindow(app);
    await first.getByTestId('timer-project').click();
    await expect(display.getByTestId('display-timer')).toBeVisible({ timeout: 8000 });
    await studio.getByTestId('timer-row').nth(1).getByTestId('timer-project').click();
    await expect(display.getByTestId('display-timer')).toContainText('Aviso', { timeout: 8000 });
    await expect(first).not.toHaveAttribute('style', /brand/);
    await studio.keyboard.press('b');
    await expect(display.getByTestId('display-timer')).toHaveCount(0, { timeout: 8000 });
    await studio.keyboard.press('b');
    await expect(display.getByTestId('display-timer')).toBeVisible({ timeout: 8000 });

    // apagar
    await studio.getByTestId('timer-row').nth(1).getByTestId('timer-remove').click();
    await expect(studio.getByTestId('timer-row')).toHaveCount(1);
    await expect(display.getByTestId('display-timer')).toHaveCount(0, { timeout: 8000 });
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('atalhos personalizáveis: reatribuir, recusar conflitos, combinações, repor e persistir', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-sc-'));
  let { app, studio } = await launch(dir);
  try {
    await newService(studio);
    await studio.getByRole('dialog').locator('input').fill('Culto atalhos');
    await studio.getByRole('dialog').getByRole('button').last().click();
    await studio.locator('textarea').first().fill('Alfa\n\nBeta\n\nGama');
    await studio.getByRole('button', { name: /Adicionar ao culto|Add to service|Añadir al culto/ }).click();
    await expect(studio.locator('ol li[draggable]')).toHaveCount(3);
    const outs = await studio.evaluate(() => window.beamly!.outputs.list());
    await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
    const display = await displayWindow(app);
    const onScreen = () => display.evaluate(() => document.body.innerText);
    const settle = () => studio.waitForTimeout(900); // o fade do Display demora ~0,5 s

    // atalhos por defeito: Enter envia a prévia, Espaço avança
    await studio.locator('ol li[draggable]').first().click();
    await studio.keyboard.press('Enter');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('Alfa');
    await studio.keyboard.press(' ');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('Beta');
    await expect(studio.getByTestId('live-next')).toContainText('Space');

    // ── Definições → atalhos ──
    // Com conteúdo no ar as definições ficam bloqueadas (Safe Mode): primeiro limpa-se o ecrã.
    await studio.getByTestId('nav-settings').click();
    await expect(studio.getByTestId('sc-add-next')).toBeDisabled();
    await studio.getByTestId('nav-services').click();
    await studio.getByRole('button', { name: /Limpar (ecrã|tela)|Clear screen|Limpiar pantalla/ }).click();
    await studio.getByTestId('nav-settings').click();
    await expect(studio.getByTestId('shortcuts-editor')).toBeVisible();
    // acrescentar "N" a "seguinte" e tirar o Espaço
    await studio.getByTestId('sc-add-next').click();
    await expect(studio.getByTestId('sc-capturing')).toBeVisible();
    await studio.keyboard.press('Escape'); // Esc cancela e não grava
    await expect(studio.getByTestId('sc-capturing')).toHaveCount(0);
    await expect(studio.getByTestId('sc-key-next')).toHaveCount(3);
    await studio.getByTestId('sc-add-next').click();
    await studio.keyboard.press('n');
    await expect(studio.getByTestId('sc-msg')).toHaveText(/Guardado|Saved|Salvo/);
    await expect(studio.getByTestId('sc-key-next')).toHaveCount(4);
    await studio.getByTestId('sc-remove-next-space').click();
    await expect(studio.getByTestId('sc-key-next')).toHaveCount(3);

    // conflito: Enter já é "enviar para o ar"; Esc e Tab são reservadas; nada é gravado
    await studio.getByTestId('sc-add-next').click();
    await studio.keyboard.press('Enter');
    await expect(studio.getByTestId('sc-msg')).toContainText(/Enviar a prévia para o ar|Take preview live|Enviar la vista previa/);
    await expect(studio.getByTestId('sc-key-next')).toHaveCount(3);
    await studio.keyboard.press('Tab');
    await expect(studio.getByTestId('sc-msg')).toContainText(/reservada|reserved/);
    await studio.keyboard.press('Control+x'); // com Ctrl não é uma tecla simples
    await expect(studio.getByTestId('sc-msg')).toContainText(/sozinha|on its own|sola/);
    await studio.keyboard.press('Escape');
    await expect(studio.getByTestId('sc-capturing')).toHaveCount(0);

    // a tecla nova funciona; o Espaço já não avança; as teclas por defeito que ficaram continuam
    await studio.getByTestId('nav-services').click();
    await expect(studio.getByTestId('live-next')).toContainText('→');
    await studio.locator('ol li[draggable]').nth(1).click();
    await studio.keyboard.press('Enter'); // Beta no ar
    await expect.poll(onScreen, { timeout: 8000 }).toContain('Beta');
    await studio.keyboard.press('n');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('Gama');
    await studio.keyboard.press('ArrowLeft');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('Beta');
    await studio.keyboard.press(' ');
    await settle();
    expect(await onScreen()).toContain('Beta');
    expect(await onScreen()).not.toContain('Gama');
    await studio.keyboard.press('ArrowRight');
    await expect.poll(onScreen, { timeout: 8000 }).toContain('Gama');

    // ── Combinações: Pesquisa rápida passa a Ctrl/⌘+J; a letra do sistema é recusada ──
    await studio.getByRole('button', { name: /Limpar (ecrã|tela)|Clear screen|Limpiar pantalla/ }).click();
    await studio.getByTestId('nav-settings').click();
    await studio.getByTestId('sc-change-quickFind').click();
    await studio.keyboard.press('c');
    await expect(studio.getByTestId('sc-msg')).toContainText(/sistema|system/);
    await studio.keyboard.press('b'); // já é a Bíblia rápida
    await expect(studio.getByTestId('sc-msg')).toContainText(/Bíblia rápida|Quick Bible/);
    await studio.keyboard.press('j');
    await expect(studio.getByTestId('sc-combo-quickFind')).toContainText('J');
    await studio.getByTestId('nav-services').click();
    await studio.keyboard.press('Control+k');
    await expect(studio.getByTestId('qf-input')).toHaveCount(0);
    await studio.keyboard.press('Control+j');
    await expect(studio.getByTestId('qf-input')).toBeVisible();
    await studio.keyboard.press('Escape');
    // o atalho global de projeção também muda (em testes só se valida a escolha)
    await studio.getByTestId('nav-settings').click();
    await studio.getByTestId('sc-change-projection').click();
    await studio.keyboard.press('o');
    await expect(studio.getByTestId('sc-combo-projection')).toContainText('O');

    // ── Persistir: fechar e reabrir mantém tudo ──
    await app.close();
    ({ app, studio } = await launch(dir));
    await studio.getByTestId('nav-settings').click();
    await expect(studio.getByTestId('sc-key-next')).toHaveCount(3);
    await expect(studio.getByTestId('sc-row-next')).toContainText('N');
    await expect(studio.getByTestId('sc-combo-quickFind')).toContainText('J');
    await expect(studio.getByTestId('sc-combo-projection')).toContainText('O');

    // ── Repor ──
    await studio.getByTestId('sc-reset-next').click();
    await expect(studio.getByTestId('sc-key-next')).toHaveCount(3);
    await expect(studio.getByTestId('sc-row-next')).not.toContainText('N');
    await expect(studio.getByTestId('sc-row-next')).toContainText('Space');
    await studio.getByTestId('sc-reset-all').click();
    await expect(studio.getByTestId('sc-combo-quickFind')).toContainText('K');
    await expect(studio.getByTestId('sc-combo-projection')).toContainText('P');
    await expect(studio.getByTestId('sc-reset-all')).toBeDisabled();
  } finally { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); }
});

test('importar a programação: do documento ao culto, só depois de rever', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-prog-'));
  const { app, studio } = await launch(dir);
  const doc = ['Culto de domingo', '19:00 Boas-vindas - Pr. João Silva', '19:05 Oração inicial', '19:10 Louvor - Ministério de Louvor', 'Grande é o Senhor', 'Porque Ele vive',
    '19:30 Avisos', '• Reunião de oração na quarta às 19h30', '19:40 Pregação: A graça que nos sustenta', 'Texto base: Romanos 8:28', '20:20 Encerramento'].join('\n');

  await studio.getByTestId('onb-import').click();
  await studio.getByTestId('prog-file').setInputFiles({ name: 'domingo.txt', mimeType: 'text/plain', buffer: Buffer.from(doc) });
  await expect(studio.getByTestId('prog-name')).toHaveValue('Culto de domingo');
  await expect(studio.getByTestId('prog-moment')).toHaveCount(6);
  await studio.screenshot({ path: 'test-results/importar-revisao.png' });
  // um clique fora não deita a revisão fora
  await studio.mouse.click(10, 10);
  await expect(studio.getByTestId('prog-dialog')).toBeVisible();
  // nada foi criado ainda; o operador corrige e só então cria
  expect(await studio.evaluate(async () => (await (await fetch('/api/services')).json()).length)).toBe(0);
  await studio.getByTestId('prog-moment').nth(1).getByRole('button', { name: 'Retirar momento' }).click();
  await studio.getByTestId('prog-create').click();

  await expect(studio.getByTestId('prog-dialog')).toHaveCount(0);
  const created = await studio.evaluate(async () => {
    const [s] = await (await fetch('/api/services')).json();
    const moments = await (await fetch(`/api/services/${s.id}/moments`)).json();
    const slides = await (await fetch(`/api/services/${s.id}/slides`)).json();
    return { name: s.name, moments: moments.map((m: any) => m.title), slides: slides.length };
  });
  expect(created).toEqual({ name: 'Culto de domingo', moments: ['Boas-vindas', 'Louvor', 'Avisos', 'Pregação', 'Encerramento'], slides: 5 });
  await openPanel(studio);
  await studio.screenshot({ path: 'test-results/importar-culto.png' });
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

test('fundo do culto: adicionar imagem do computador e aplicar de uma vez', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-bg-'));
  const { app, studio } = await launch(dir);
  try {
    await studio.evaluate(async () => {
      const moments = [{ kind: 'worship', title: 'Louvor', items: [{ kind: 'song', text: 'Um' }, { kind: 'song', text: 'Dois' }] }, { kind: 'closing', title: 'Encerramento', items: [{ kind: 'notice', text: 'Até breve' }] }];
      await fetch('/api/program/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Culto', moments }) });
    });
    await studio.getByText('Culto', { exact: true }).first().click();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpQcwAAAABJRU5ErkJggg==', 'base64');
    const backgrounds = () => studio.evaluate(async () => {
      const [s] = await (await fetch('/api/services')).json();
      return (await (await fetch(`/api/services/${s.id}/slides`)).json()).map((x: any) => (x.content.backgroundMediaId ? x.content.backgroundKind : null));
    });
    await studio.getByTestId('bg-open').click();
    await studio.getByTestId('bg-scope-service').click();
    await studio.getByTestId('bg-dialog').getByTestId('bg-file').setInputFiles({ name: 'ceu.png', mimeType: 'image/png', buffer: png });
    await expect(studio.getByTestId('bg-dialog')).toHaveCount(0);
    await expect.poll(backgrounds).toEqual(['image', 'image', 'image']);
    // tirar o fundo só de um momento (o do slide em prévia) não toca nos outros
    await studio.getByTestId('bg-open').click();
    await studio.getByTestId('bg-none').click();
    await expect.poll(backgrounds).toEqual([null, null, 'image']);
    await studio.screenshot({ path: 'test-results/fundo.png' });
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('um fundo aplicado pela janela não é apagado pela edição seguinte', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-bged-'));
  const { app, studio } = await launch(dir);
  try {
    await studio.evaluate(async () => {
      await fetch('/api/program/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Culto', moments: [{ kind: 'welcome', title: 'Boas-vindas', items: [{ kind: 'notice', text: 'Olá' }] }] }) });
    });
    await studio.getByText('Culto', { exact: true }).first().click();
    await openPanel(studio);
    const editor = studio.getByTestId('prod-panel');
    await expect(editor.locator('textarea').first()).toHaveValue('Olá');
    await editor.getByTestId('bg-browse').click(); // atalho do editor para os fundos de natureza
    await expect(studio.getByRole('dialog').getByTestId('pexels-setup')).toBeVisible(); // sem chave nos testes
    await studio.keyboard.press('Escape');
    await expect(studio.getByRole('dialog')).toHaveCount(0);
    await studio.getByTestId('bg-open').click();
    await expect(studio.getByTestId('bg-dialog').getByTestId('pexels-panel')).toBeVisible();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpQcwAAAABJRU5ErkJggg==', 'base64');
    await studio.getByTestId('bg-dialog').getByTestId('bg-file').setInputFiles({ name: 'ceu.png', mimeType: 'image/png', buffer: png });
    await expect(studio.getByTestId('bg-dialog')).toHaveCount(0);
    await editor.locator('textarea').first().fill('Olá a todos');
    await expect(studio.getByTestId('save-state')).toHaveAttribute('data-state', 'saved', { timeout: 6000 });
    const content = await studio.evaluate(async () => {
      const [s] = await (await fetch('/api/services')).json();
      return (await (await fetch(`/api/services/${s.id}/slides`)).json())[0].content;
    });
    expect([content.text, content.backgroundKind]).toEqual(['Olá a todos', 'image']);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a prévia mostra o texto mesmo quando o conteúdo chega logo após o monitor aparecer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-preview-'));
  const { app, studio } = await launch(dir);
  try {
    await studio.evaluate(async () => {
      await fetch('/api/program/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Culto', moments: [{ kind: 'welcome', title: 'Boas-vindas', items: [{ kind: 'notice', text: 'PRIMEIRO' }] }] }) });
    });
    await studio.reload();
    await studio.getByText('Culto', { exact: true }).first().click();
    await studio.waitForTimeout(1500);
    // o texto tem de estar na camada VISÍVEL (opacidade 1) do primeiro monitor, não só no DOM
    const visible = await studio.evaluate(() => [...document.querySelector('[style*="width: 1920px"]')!.children].find((l) => (l as HTMLElement).style.opacity === '1')?.textContent);
    expect(visible).toBe('PRIMEIRO');
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a Bíblia rápida usa o fundo do slide que está no ar', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-look-'));
  const { app, studio } = await launch(dir);
  try {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpQcwAAAABJRU5ErkJggg==';
    const r = await studio.evaluate(async (png) => {
      const h = { 'content-type': 'application/json' };
      const post = async (url: string, body: unknown) => (await fetch(url, { method: 'POST', headers: h, body: JSON.stringify(body) })).json();
      const books = { 43: { 3: { 16: 'Texto sintético alfa.' } } };
      const i = await post('/api/bible/inspect', { content: JSON.stringify({ format: 'beamly-bible-1', name: 'S', abbreviation: 'S', language: 'pt', books }) });
      const bible = await post('/api/bible/import', { token: i.token, name: 'S', abbreviation: 'S', language: 'pt', license: 'public-domain', declared: true });
      const media = await (await fetch('/api/media', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Uint8Array.from(atob(png), (c) => c.charCodeAt(0)) })).json();
      await post('/api/program/create', { name: 'Culto', moments: [{ kind: 'welcome', title: 'Boas-vindas', items: [{ kind: 'notice', text: 'Olá' }] }] });
      return { bible: bible.id as string, media: media.hash as string };
    }, png);
    await studio.getByText('Culto', { exact: true }).first().click();
    await studio.getByTestId('bg-open').click();
    await studio.getByTestId('bg-media').first().click();
    await studio.getByRole('button', { name: /^(Mostrar no ecrã|Mostrar na tela)/ }).click();
    const look = () => studio.evaluate(async (bible) => (await (await fetch('/api/bible/show', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref: 'João 3:16', translations: [bible], dryRun: true }) })).json()).content.backgroundMediaId, r.bible);
    await expect.poll(look).toBe(r.media);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('perfil da igreja: o logótipo aparece em espera, no canto se pedido, e a tela preta continua preta', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-profile-'));
  const { app, studio } = await launch(dir);
  try {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpQcwAAAABJRU5ErkJggg==', 'base64');
    await studio.getByTestId('nav-profile').click();
    await studio.getByTestId('profile-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
    await expect(studio.getByTestId('profile-logo')).toBeVisible();
    await studio.getByTestId('profile-name').fill('Igreja Teste');
    await studio.getByTestId('profile-save').click();
    await expect(studio.getByTestId('side-church')).toContainText('Igreja Teste');

    const outs = await studio.evaluate(() => window.beamly!.outputs.list());
    await studio.evaluate((id) => window.beamly!.outputs.open(id), outs[0]!.id);
    const display = await displayWindow(app);
    await expect(display.getByTestId('stage-logo-idle')).toBeAttached();

    await studio.getByTestId('profile-on-slides').check();
    await studio.evaluate(async () => {
      await fetch('/api/program/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Culto', moments: [{ kind: 'welcome', title: 'Boas-vindas', items: [{ kind: 'notice', text: 'Olá' }] }] }) });
    });
    await studio.getByTestId('nav-services').click();
    await studio.getByText('Culto', { exact: true }).first().click();
    await studio.getByRole('button', { name: /^(Mostrar no ecrã|Mostrar na tela)/ }).click();
    await expect(display.getByTestId('stage-logo-corner')).toBeAttached();
    await expect(display.getByTestId('stage-logo-idle')).toHaveCount(0);
    await studio.keyboard.press('b'); // tela preta
    await expect(display.locator('[data-testid^="stage-logo"]')).toHaveCount(0);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('modo evento: escolhido no início, troca o vocabulário e esconde a Bíblia', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-event-'));
  const { app, studio } = await launch(dir);
  try {
    await expect(studio.getByTestId('nav-bible')).toBeVisible();
    await studio.getByTestId('aud-event').click();
    await expect(studio.getByTestId('nav-services')).toHaveText(/Eventos/);
    await expect(studio.getByTestId('nav-bible')).toHaveCount(0);
    await expect(studio.getByTestId('quick-bible-open')).toHaveCount(0);
    await studio.keyboard.press('Control+b');
    await expect(studio.getByTestId('quick-bible')).toHaveCount(0);
    await studio.getByTestId('nav-profile').click();
    await expect(studio.getByTestId('aud-event')).toHaveAttribute('aria-checked', 'true');
    await studio.getByTestId('profile-show-bible').check();
    await expect(studio.getByTestId('nav-bible')).toBeVisible();
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('central: monitor com função de pastor mostra o esboço, que avança à parte; músicos veem cifras e o público não', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-screens-'));
  const { app, studio } = await launch(dir);
  try {
    await studio.evaluate(async () => {
      const post = (url: string, body: unknown) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
      const { song } = (await post('/api/songs/from-text', { title: 'Manhã', text: 'G           D\nManhã clara sobre o monte' })) as { song?: { id: string }; id?: string };
      const id = song?.id ?? ((await (await fetch('/api/songs')).json()) as Array<{ id: string }>)[0]!.id;
      const s = (await post('/api/services', { name: 'Culto' })) as { id: string };
      await post(`/api/songs/${id}/insert`, { serviceId: s.id });
    });
    await studio.getByTestId('nav-devices').click();
    await studio.getByTestId('outline-text').fill('PONTO UM\n\nPONTO DOIS');
    await studio.getByTestId('outline-save').click();
    await expect(studio.getByTestId('outline-page')).toContainText('1');

    const screenWith = async (role: string) => {
      await studio.getByTestId('screen-role').first().selectOption(role);
      if (await studio.getByTestId('screen-open').count()) await studio.getByTestId('screen-open').first().click();
      let found: Page | undefined;
      const layout = role === 'band' ? 'musician' : role;
      await expect.poll(() => (found = app.windows().find((w) => (role === 'public' ? w.url().includes('/display/') : w.url().includes(`layout=${layout}`)))) !== undefined, { timeout: 15_000 }).toBe(true);
      return found!;
    };
    const pastor = await screenWith('pastor');
    await expect(pastor.getByTestId('stage-outline')).toContainText('PONTO UM');
    await expect(studio.getByTestId('screen-thumb')).toHaveAttribute('src', /^data:image\/jpeg/);
    await studio.getByTestId('outline-next').click();
    await expect(pastor.getByTestId('stage-outline')).toContainText('PONTO DOIS');
    await pastor.keyboard.press('ArrowLeft'); // o pastor também vira a página no ecrã dele
    await expect(pastor.getByTestId('stage-outline')).toContainText('PONTO UM');

    await studio.getByTestId('nav-services').click();
    await studio.getByText('Culto', { exact: true }).first().click();
    await studio.getByRole('button', { name: /^(Mostrar no ecrã|Mostrar na tela)/ }).click();
    await studio.getByTestId('nav-devices').click();
    const band = await screenWith('band');
    await expect(band.getByTestId('stage-chords').first()).toContainText('G');
    await expect(band.getByTestId('stage-chords').first()).toContainText('Manhã clara');
    const audience = await screenWith('public');
    await expect(audience.locator('body')).toContainText('Manhã clara sobre o monte');
    await expect(audience.locator('body')).not.toContainText('[G]');
    await studio.getByTestId('screens-close-all').click();
    await expect.poll(() => app.windows().filter((w) => /\/(stage|display)\//.test(w.url())).length).toBe(0);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
