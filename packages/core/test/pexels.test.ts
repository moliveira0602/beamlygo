import { describe, expect, it } from 'vitest';
import { isNaturePhoto, PEXELS_CATEGORIES } from '../src/index';

describe('isNaturePhoto', () => {
  it('aceita descrições só de natureza', () => {
    for (const alt of ['Brown Rocks During Golden Hour', 'Green trees near a lake under blue sky', 'Snow covered mountains at sunrise', 'Waterfall in the middle of a forest', 'Árvores verdes junto ao lago'])
      expect(isNaturePhoto(alt), alt).toBe(true);
  });
  it('recusa pessoas, em várias formas', () => {
    for (const alt of ['A person standing on a mountain', 'Man hiking in the forest', 'Two women walking on the beach', 'Silhouette of mountains during sunset', 'Hikers at sunrise', 'Family on a meadow', 'Girl in a field of flowers', 'Tourists near the waterfall'])
      expect(isNaturePhoto(alt), alt).toBe(false);
  });
  it('recusa objetos, construções, veículos e animais domésticos', () => {
    for (const alt of ['Aerial view of a forest with a road', 'Tent on a mountain at night', 'Boat on a calm lake', 'House near the sea', 'Car parked beside a lake', 'Cows grazing on a green field', 'Bridge over a river in autumn', 'Lighthouse on a cliff', 'Hot air balloons above the valley', 'Bench in a park with trees'])
      expect(isNaturePhoto(alt), alt).toBe(false);
  });
  it('recusa texto alternativo em falta ou curto demais', () => {
    expect(isNaturePhoto('')).toBe(false);
    expect(isNaturePhoto(null)).toBe(false);
    expect(isNaturePhoto(undefined)).toBe(false);
    expect(isNaturePhoto('Sea')).toBe(false);
  });
  it('não recusa palavras que só parecem pessoas ou objetos', () => {
    expect(isNaturePhoto('Dark clouds over a green meadow')).toBe(true);
    expect(isNaturePhoto('Sunlight through the leaves of a tall tree')).toBe(true);
  });
  it('as categorias são fixas e únicas', () => {
    expect(new Set(PEXELS_CATEGORIES.map((c) => c.id)).size).toBe(PEXELS_CATEGORIES.length);
    for (const c of PEXELS_CATEGORIES) expect(c.query).toMatch(/^[a-z ]+$/);
  });
});
