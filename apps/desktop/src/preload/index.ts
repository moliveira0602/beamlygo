import { contextBridge, ipcRenderer } from 'electron';

/**
 * Superfície mínima exposta ao renderer. Sem acesso a fs, processos nem tokens:
 * a autenticação é um cookie httpOnly que o renderer nem consegue ler.
 */
const info = ipcRenderer.sendSync('app:info') as { version: string; platform: string; dataDir: string };

const subscribe = (channel: string, cb: (...a: unknown[]) => void) => {
  const h = (_e: unknown, ...a: unknown[]) => cb(...a);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('beamly', {
  version: info.version,
  platform: info.platform,
  dataDir: info.dataDir,
  outputs: {
    list: () => ipcRenderer.invoke('outputs:list'),
    open: (id: number) => ipcRenderer.invoke('outputs:open', id),
    close: (id: number) => ipcRenderer.invoke('outputs:close', id),
    test: (id: number) => ipcRenderer.invoke('outputs:test', id),
    toggle: () => ipcRenderer.invoke('outputs:toggle'),
    stop: () => ipcRenderer.invoke('outputs:stop'),
    assign: (id: number, role: string) => ipcRenderer.invoke('outputs:assign', id, role),
    openAll: () => ipcRenderer.invoke('outputs:openAll'),
    identify: () => ipcRenderer.invoke('outputs:identify'),
    thumbnails: () => ipcRenderer.invoke('outputs:thumbnails'),
    setMargin: (pct: number) => ipcRenderer.invoke('outputs:margin', pct),
    onChange: (cb: () => void) => subscribe('outputs:changed', cb),
  },
  bible: { pick: () => ipcRenderer.invoke('bible:pick') },
  update: { check: () => ipcRenderer.invoke('update:check'), install: () => ipcRenderer.invoke('update:install') },
  /** abre no navegador só páginas da Pexels (crédito e chave); o resto é recusado no processo principal */
  openExternal: (url: string) => ipcRenderer.invoke('external:open', url) as Promise<boolean>,
  stage: {
    open: (layout: string) => ipcRenderer.invoke('stage:open', layout),
    close: () => ipcRenderer.invoke('stage:close'),
    state: () => ipcRenderer.invoke('stage:state'),
    setLayout: (layout: string) => ipcRenderer.invoke('stage:layout', layout),
    onChange: (cb: () => void) => subscribe('stage:changed', cb),
  },
  setProjectionKey: (key: string) => ipcRenderer.invoke('shortcuts:projection', key) as Promise<boolean>,
  onShortcut: (cb: (key: string) => void) => subscribe('shortcut', (a) => cb(String(a))),
});
