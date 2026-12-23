import { describe, expect, it } from 'vitest';
import { initialLiveState } from '@beamly/protocol';
import { applyCommand, stateForRecovery, type OrderedSlides } from '../src/index';

const slides: OrderedSlides = [
  { id: 'a', rev: 1 },
  { id: 'b', rev: 1 },
  { id: 'c', rev: 3 },
];
const loaded = () => {
  const r = applyCommand(initialLiveState(), { type: 'service.load', serviceId: 's1' }, slides);
  if (!r.ok) throw new Error('load');
  return r.state;
};

describe('máquina de estado ao vivo', () => {
  it('carregar um culto põe o 1º slide em Preview e nada no ar', () => {
    const s = loaded();
    expect(s.preview).toEqual({ slideId: 'a', rev: 1 });
    expect(s.live).toBeNull();
  });

  it('selecionar só muda o Preview; o Display só muda com Take', () => {
    let s = loaded();
    const r = applyCommand(s, { type: 'preview.select', slideId: 'b' }, slides);
    expect(r.ok && r.state.live).toBeNull();
    s = (r as { state: typeof s }).state;
    const t = applyCommand(s, { type: 'live.take' }, slides);
    expect(t.ok && t.state.live).toEqual({ slideId: 'b', rev: 1 });
  });

  it('modo direto: selecionar coloca logo no ar', () => {
    let s = loaded();
    s = (applyCommand(s, { type: 'live.direct', on: true }, slides) as { state: typeof s }).state;
    const r = applyCommand(s, { type: 'preview.select', slideId: 'c' }, slides);
    expect(r.ok && r.state.live).toEqual({ slideId: 'c', rev: 3 });
  });

  it('next/prev navegam no ar e respeitam os limites', () => {
    let s = loaded();
    s = (applyCommand(s, { type: 'live.next' }, slides) as { state: typeof s }).state; // primeiro Take = slide a
    expect(s.live?.slideId).toBe('a');
    s = (applyCommand(s, { type: 'live.next' }, slides) as { state: typeof s }).state;
    expect(s.live?.slideId).toBe('b');
    expect(applyCommand(s, { type: 'live.prev' }, slides).ok).toBe(true);
    const atStart = applyCommand({ ...s, live: { slideId: 'a', rev: 1 } }, { type: 'live.prev' }, slides);
    expect(!atStart.ok && atStart.code).toBe('start_of_service');
    const atEnd = applyCommand({ ...s, live: { slideId: 'c', rev: 3 } }, { type: 'live.next' }, slides);
    expect(!atEnd.ok && atEnd.code).toBe('end_of_service');
  });

  it('o slide no ar mantém a revisão mesmo que o slide seja editado depois', () => {
    let s = loaded();
    s = (applyCommand(s, { type: 'live.goto', slideId: 'a' }, slides) as { state: typeof s }).state;
    const edited: OrderedSlides = [{ id: 'a', rev: 2 }, ...slides.slice(1)];
    const r = applyCommand(s, { type: 'live.blank', on: false }, edited);
    expect(r.ok && r.state.live).toEqual({ slideId: 'a', rev: 1 }); // continua na rev 1
    const retake = applyCommand(s, { type: 'live.take' }, edited);
    expect(retake.ok && retake.state.live).toEqual({ slideId: 'a', rev: 2 }); // Take explícito adota a nova rev
  });

  it('blank alterna e não perde a posição', () => {
    let s = loaded();
    s = (applyCommand(s, { type: 'live.goto', slideId: 'b' }, slides) as { state: typeof s }).state;
    s = (applyCommand(s, { type: 'live.blank' }, slides) as { state: typeof s }).state;
    expect(s.blank).toBe(true);
    expect(s.live?.slideId).toBe('b');
    s = (applyCommand(s, { type: 'live.blank' }, slides) as { state: typeof s }).state;
    expect(s.blank).toBe(false);
  });

  it('rejeita slide desconhecido e comandos sem culto', () => {
    expect(applyCommand(initialLiveState(), { type: 'live.next' }, slides).ok).toBe(false);
    const r = applyCommand(loaded(), { type: 'live.goto', slideId: 'zzz' }, slides);
    expect(!r.ok && r.code).toBe('unknown_slide');
  });

  it('recuperação: após falha nada vai para o ar até confirmar', () => {
    let s = loaded();
    s = (applyCommand(s, { type: 'live.goto', slideId: 'b' }, slides) as { state: typeof s }).state;
    const rec = stateForRecovery(s);
    expect(rec.live).toBeNull();
    expect(rec.recovery).toEqual({ slideId: 'b', rev: 1 });
    const blocked = applyCommand(rec, { type: 'live.next' }, slides);
    expect(!blocked.ok && blocked.code).toBe('recovery_pending');
    const resumed = applyCommand(rec, { type: 'live.resume' }, slides);
    expect(resumed.ok && resumed.state.live?.slideId).toBe('b');
    const discarded = applyCommand(rec, { type: 'live.discard' }, slides);
    expect(discarded.ok && discarded.state.recovery).toBeNull();
  });
});
