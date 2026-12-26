export interface OutputInfo { id: number; label: string; primary: boolean; width: number; height: number; scale: number; open: boolean; role: ScreenRole }
export type ScreenRole = 'public' | 'pastor' | 'band' | 'timer' | 'off';
export type BiblePick =
  | { ok: true; fileName: string; token: string; format: string; verseCount: number; books: number[]; suggestedId: string; meta: { name: string; abbreviation: string; language: string; source: string; hint: string } }
  | { ok: false; canceled?: boolean; error?: string; code?: string; status?: number };
export interface BeamlyBridge {
  version: string;
  platform: string;
  dataDir: string;
  /** muda a letra do atalho global de projeção; false se estiver ocupada por outra aplicação */
  setProjectionKey(key: string): Promise<boolean>;
  outputs: {
    list(): Promise<OutputInfo[]>;
    open(id: number): Promise<void>;
    close(id: number): Promise<void>;
    test(id: number): Promise<void>;
    /** abre a projeção (monitor externo, ou o principal se só houver um) ou, se já estiver aberta, fecha todas */
    toggle(): Promise<void>;
    stop(): Promise<void>;
    /** define o que um monitor mostra (fica guardado) */
    assign(id: number, role: ScreenRole): Promise<void>;
    openAll(): Promise<void>;
    identify(): Promise<void>;
    /** miniatura (data URL) de cada monitor com janela aberta */
    thumbnails(): Promise<Record<number, string>>;
    setMargin(pct: number): Promise<void>;
    onChange(cb: () => void): () => void;
  };
  update: {
    /** versão nova disponível; canInstall: a app descarrega e abre o instalador */
    check(): Promise<{ version: string; canInstall: boolean } | null>;
    install(): Promise<'ok' | 'opened' | 'on_air' | 'failed'>;
  };
  bible: {
    /** abre o diálogo de ficheiros, lê e analisa a Bíblia no servidor local; devolve só o resumo */
    pick(): Promise<BiblePick>;
  };
  stage: {
    /** abre (ou recarrega com outro layout) a janela do monitor de palco neste computador */
    open(layout: string): Promise<void>;
    close(): Promise<void>;
    state(): Promise<{ open: boolean; layout: string }>;
    /** guarda o layout e, se a janela estiver aberta, recarrega-a com ele */
    setLayout(layout: string): Promise<void>;
    onChange(cb: () => void): () => void;
  };
  /** abre uma página da Pexels no navegador do sistema; devolve false se o endereço não for permitido */
  openExternal(url: string): Promise<boolean>;
  /** teclas carregadas nas janelas de projeção (o Studio decide a ação com os atalhos do utilizador) */
  onShortcut(cb: (key: string) => void): () => void;
}
declare global { interface Window { beamly?: BeamlyBridge } }
