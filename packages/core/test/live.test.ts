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

describe('extra culto (overlay)', () => {
  const content = { kind: 'verse' as const, title: 'João 3:16', text: 'Porque Deus amou…', reference: 'João 3:16 · X', groupLabel: null, backgroundMediaId: null, backgroundKind: null, themeId: null };
  const onAir = () => {
    const r = applyCommand(loaded(), { type: 'live.goto', slideId: 'b' }, slides);
    if (!r.ok) throw new Error('goto');
    return r.state;
  };

  it('mostra por cima do culto sem mexer no slide do programa', () => {
    const r = applyCommand(onAir(), { type: 'overlay.show', content }, slides);
    expect(r.ok && r.state.overlay?.content.title).toBe('João 3:16');
    expect(r.ok && r.state.live?.slideId).toBe('b');            // o programa fica onde estava
  });
  it('limpar volta ao slide do programa; limpar sem extra não faz nada', () => {
    const shown = applyCommand(onAir(), { type: 'overlay.show', content }, slides);
    if (!shown.ok) throw new Error('show');
    const cleared = applyCommand(shown.state, { type: 'overlay.clear' }, slides);
    expect(cleared.ok && cleared.state.overlay).toBeNull();
    expect(cleared.ok && cleared.state.live?.slideId).toBe('b');
    const again = applyCommand(cleared.ok ? cleared.state : onAir(), { type: 'overlay.clear' }, slides);
    expect(again.ok && again.changed).toBe(false);
  });
  it('funciona sem culto carregado (pastor lê um texto antes de abrir o programa)', () => {
    const r = applyCommand(initialLiveState(), { type: 'overlay.show', content }, []);
    expect(r.ok && r.state.overlay?.content.text).toBe('Porque Deus amou…');
  });
  it('cada extra tem um id novo (o Display faz o crossfade)', () => {
    const a = applyCommand(onAir(), { type: 'overlay.show', content }, slides);
    if (!a.ok) throw new Error('a');
    const b = applyCommand(a.state, { type: 'overlay.show', content: { ...content, title: 'João 3:17' } }, slides);
    expect(b.ok && b.state.overlay?.id).not.toBe(a.state.overlay?.id);
  });
  it('ir a outro slide do programa (Take, ir para, próximo, parar) retira o extra', () => {
    const shown = applyCommand(onAir(), { type: 'overlay.show', content }, slides);
    if (!shown.ok) throw new Error('show');
    for (const cmd of [{ type: 'live.goto', slideId: 'c' }, { type: 'live.next' }, { type: 'live.prev' }, { type: 'live.stop' }] as const) {
      const r = applyCommand(shown.state, cmd, slides);
      expect(r.ok && r.state.overlay, cmd.type).toBeNull();
    }
    const withPreview = applyCommand(shown.state, { type: 'preview.select', slideId: 'c' }, slides);
    expect(withPreview.ok && withPreview.state.overlay).not.toBeNull(); // só escolher no Preview não tira o extra
    const take = applyCommand(withPreview.ok ? withPreview.state : shown.state, { type: 'live.take' }, slides);
    expect(take.ok && take.state.overlay).toBeNull();
  });
  it('o ecrã preto continua a funcionar com extra', () => {
    const shown = applyCommand(onAir(), { type: 'overlay.show', content }, slides);
    if (!shown.ok) throw new Error('show');
    const b = applyCommand(shown.state, { type: 'live.blank' }, slides);
    expect(b.ok && b.state.blank).toBe(true);
    expect(b.ok && b.state.overlay).not.toBeNull();
  });
  it('após falha o extra não é retomado (só o programa)', () => {
    const shown = applyCommand(onAir(), { type: 'overlay.show', content }, slides);
    if (!shown.ok) throw new Error('show');
    const rec = stateForRecovery(shown.state);
    expect(rec.overlay).toBeNull();
    expect(rec.recovery?.slideId).toBe('b');
  });
});
