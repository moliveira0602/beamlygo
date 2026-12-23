/** Categorias fixas de fundos: o utilizador nunca escreve a pesquisa, por isso só aparece natureza. */
export const PEXELS_CATEGORIES = [
  { id: 'landscape', query: 'nature landscape' },
  { id: 'forest', query: 'forest trees' },
  { id: 'mountains', query: 'mountains landscape' },
  { id: 'sea', query: 'ocean waves' },
  { id: 'sky', query: 'sky clouds' },
  { id: 'sunrise', query: 'sunrise sky' },
  { id: 'lake', query: 'lake water' },
  { id: 'waterfall', query: 'waterfall' },
  { id: 'meadow', query: 'meadow wildflowers' },
  { id: 'night', query: 'starry night sky' },
  { id: 'autumn', query: 'autumn leaves' },
  { id: 'snow', query: 'snow landscape' },
] as const;
export type PexelsCategoryId = (typeof PEXELS_CATEGORIES)[number]['id'];

/**
 * A Pexels não permite excluir termos na pesquisa, por isso filtramos pelo texto alternativo (`alt`) de cada foto:
 * qualquer menção a pessoas, objetos, construções, veículos ou animais domésticos exclui a foto.
 * É um filtro conservador (fotos sem texto também ficam de fora) e NÃO é uma garantia: o utilizador vê sempre a
 * miniatura antes de guardar.
 */
const BLOCKED = new Set((
  // pessoas
  'people person persons man men woman women lady ladies girl girls boy boys child children kid kids baby babies toddler teenager teen teens couple couples family families friends group crowd ' +
  'hiker hikers hiking traveler travelers traveller travellers tourist tourists climber climbers camper campers silhouette silhouettes human humans portrait face faces hand hands selfie surfer surfers ' +
  'swimmer swimmers runner runners rider riders cyclist cyclists photographer photographers model models wedding bride groom dancer dancers walking standing sitting running jumping holding wearing posing ' +
  // objetos, construções e veículos
  'tent tents car cars truck trucks vehicle vehicles bike bikes bicycle bicycles motorcycle bus van boat boats ship ships sailboat yacht canoe kayak raft building buildings house houses home homes cabin cabins ' +
  'cottage hut huts barn church chapel temple mosque castle castles ruins ruin tower towers lighthouse windmill bridge bridges road roads street streets highway city cities town village skyline fence fences ' +
  'bench benches chair chairs table umbrella flag flags sign signs signpost drone airplane plane aircraft helicopter train railway balloon balloons lantern lanterns candle candles cup bottle book phone laptop ' +
  'camera bag backpack swing hammock pier dock boardwalk jetty tractor farm statue sculpture cross wire wires pole poles powerline lamp lamps bonfire campfire fire ' +
  // animais domésticos e de quinta
  'cow cows horse horses sheep goat goats dog dogs cat cats pet pets cattle ' +
  // imagens com texto ou desenho
  'text quote quotes logo illustration painting drawing poster collage'
).split(/\s+/));
const BLOCKED_PREFIX = ['hik', 'climb', 'swim', 'surf', 'camp', 'tour', 'photograph', 'silhouet', 'peopl', 'person', 'child', 'famil', 'friend', 'buildi', 'hous', 'bicyc', 'motorcyc'];

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Verdadeiro se o texto alternativo descreve só natureza (sem pessoas nem objetos). Sem texto, recusa. */
export function isNaturePhoto(alt: string | null | undefined): boolean {
  const text = fold(alt ?? '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length < 8) return false;
  for (const w of text.split(' ')) {
    if (BLOCKED.has(w) || BLOCKED_PREFIX.some((p) => w.startsWith(p))) return false;
  }
  return true;
}
