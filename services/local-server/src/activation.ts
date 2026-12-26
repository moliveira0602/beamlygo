/**
 * Ativação: uma instalação nova prepara tudo, mas só projeta depois de a equipa do Beamly aceitar o pedido.
 * Precisa de internet só até ser aceite. Uma vez ativa, funciona sem rede.
 * A equipa pode bloquear uma instalação no painel; com internet, a app sabe em segundos e tira do ecrã o que estiver no ar.
 * As instalações anteriores a esta função contam como ativas.
 */
import { platform } from 'node:os';
import { z } from 'zod';
import type { BeamlyDb } from '@beamly/database';
import { Profile } from '@beamly/protocol';
import type { Cloud } from './cloud.ts';

export const ActivationRequest = z.object({
  churchName: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(80),
  contactName: z.string().trim().min(1).max(80),
  email: z.string().trim().max(120).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
  phone: z.string().trim().max(40).default(''),
});
export type ActivationRequest = z.infer<typeof ActivationRequest>;
type Status = 'none' | 'pending' | 'denied' | 'active';
interface State { status: Status; request: ActivationRequest | null; notified: boolean }

export interface ActivationDeps {
  db: BeamlyDb;
  cloud: Cloud;
  version: string;
  identity(): { installationId: string; secret: string };
  /** o estado da instalação está a ser enviado: o painel conhece-a */
  shares(): boolean;
  /** a instalação foi bloqueada: tirar tudo do ecrã */
  onBlocked(): void;
  /** a app passou a poder projetar */
  onActive(): void;
  onChange(): void;
}

const KEY = 'activation';
const POLL_MS = 2 * 60_000;
const BLOCK_KEY = 'access.blocked';
const BLOCK_MS = 15_000;

export function createActivation(deps: ActivationDeps) {
  const { db, cloud } = deps;
  // Primeira vez com esta versão: se já havia dados, é uma instalação que já estava em uso.
  if (cloud.configured && !db.getSetting<State | null>(KEY, null)) {
    const inUse = db.listDevices().length > 0 || db.listServices().length > 0;
    db.setSetting(KEY, { status: inUse ? 'active' : 'none', request: null, notified: true } satisfies State);
  }
  const load = (): State => db.getSetting<State | null>(KEY, null) ?? { status: 'none', request: null, notified: true };
  const locked = () => cloud.configured && load().status !== 'active';

  function apply(answer: unknown) {
    const s = load();
    if (s.status === 'active') return;
    const next = ({ approved: 'active', denied: 'denied', pending: 'pending', unknown: 'none' } as Record<string, Status>)[String(answer)];
    if (!next || next === s.status) return; // uma resposta estranha não muda nada
    db.setSetting(KEY, { ...s, status: next } satisfies State);
    if (next === 'active') deps.onActive();
    deps.onChange();
  }
  const blocked = () => cloud.configured && db.getSetting<boolean>(BLOCK_KEY, false) === true;
  async function checkBlock() {
    // quem nunca pediu ativação nem partilha o estado não envia nada
    if (!cloud.configured || (!load().request && !deps.shares())) return;
    const answer = await cloud.rpc('installation_blocked', { p_id: deps.identity().installationId });
    if (typeof answer !== 'boolean' || answer === blocked()) return; // sem rede ou resposta estranha: fica como está
    db.setSetting(BLOCK_KEY, answer);
    if (answer) deps.onBlocked();
    deps.onChange();
  }
  async function notify() {
    const { installationId, secret } = deps.identity();
    if (await cloud.notify(installationId, secret).catch(() => false)) db.setSetting(KEY, { ...load(), notified: true } satisfies State);
  }
  async function check() {
    const s = load();
    if (!cloud.configured || s.status === 'none') return;
    if (s.status === 'active') return checkBlock();
    const { installationId, secret } = deps.identity();
    apply(await cloud.rpc('activation_status', { p_id: installationId, p_secret: secret }));
    if (load().status === 'pending' && !load().notified) await notify();
  }
  const status = () => {
    const s = load();
    return { required: locked(), status: cloud.configured ? s.status : 'active' as Status, request: s.request, blocked: blocked() };
  };

  let timer: NodeJS.Timeout | undefined;
  let blockTimer: NodeJS.Timeout | undefined;
  return {
    locked, blocked, status,
    async check() { await check(); return status(); },
    async request(r: ActivationRequest) {
      if (!locked()) return status();
      const { installationId, secret } = deps.identity();
      const answer = await cloud.rpc('request_activation', { p_id: installationId, p_secret: secret, p_request: { ...r, appVersion: deps.version, platform: platform() } });
      db.setSetting(KEY, { ...load(), request: r, notified: false } satisfies State);
      // o perfil fica preenchido, sem mudar o que já lá estiver
      const p = Profile.parse(db.getSetting('profile', null) ?? {});
      db.setSetting('profile', { ...p, name: p.name || r.churchName, city: p.city || r.city, responsible: p.responsible || r.contactName, email: p.email || r.email, phone: p.phone || r.phone });
      apply(answer);
      if (load().status === 'pending') await notify();
      deps.onChange();
      return status();
    },
    start() {
      if (!cloud.configured) return;
      const ask = () => void checkBlock().catch(() => {});
      blockTimer = setInterval(ask, BLOCK_MS);
      blockTimer.unref();
      ask();
      if (!locked()) return;
      const poll = () => { if (locked()) void check().catch(() => {}); else clearInterval(timer); };
      timer = setInterval(poll, POLL_MS);
      timer.unref();
      poll();
    },
    stop() { clearInterval(timer); clearInterval(blockTimer); },
  };
}
