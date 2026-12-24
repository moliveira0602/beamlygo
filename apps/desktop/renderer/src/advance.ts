import type { LiveState, Slide } from '@beamly/protocol';

/**
 * Regra do Modo Voluntário: "Avançar" põe no ecrã o que está em "A seguir". É a passagem escolhida na lista,
 * ou, sem escolha, a que vem depois da que está no ar. O botão e o teclado usam a mesma função.
 */
export function upNext(slides: readonly Slide[], live: LiveState | null): { slide: Slide | null; chosen: boolean } {
  const chosen = live?.preview && live.preview.slideId !== live.live?.slideId ? slides.find((s) => s.id === live.preview!.slideId) : undefined;
  if (chosen) return { slide: chosen, chosen: true };
  const at = slides.findIndex((s) => s.id === live?.live?.slideId);
  return { slide: slides[at + 1] ?? null, chosen: false };
}
