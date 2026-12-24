import { describe, expect, it } from 'vitest';
import { chordLines, findChords, isChord, outlinePages, songFromText, songToSlides, stripChords, toChordPro } from '../src/index';

// letra inventada para os testes
const CIFRA = ['[Intro]', 'G  D  Em  C', '', '[Verso 1]', 'G           D', 'Manhã clara sobre o monte', 'Em          C', 'Canto ao Deus que me guardou'].join('\n');

describe('cifras', () => {
  it('reconhece acordes e não confunde palavras', () => {
    for (const c of ['C', 'Am', 'F#m7', 'Bb', 'D4', 'C7M', 'G/B', 'A7(9)', 'Dsus4']) expect(isChord(c), c).toBe(true);
    for (const w of ['Eu', 'Amor', 'Deus', 'É', 'Coda', 'Bridge', 'Ele']) expect(isChord(w), w).toBe(false);
  });

  it('junta os acordes à letra na coluna certa e tira-os para o público', () => {
    expect(toChordPro('G           D\nManhã clara sobre o monte')).toBe('[G]Manhã clara [D]sobre o monte');
    expect(stripChords('G           D\nManhã clara sobre o monte')).toBe('Manhã clara sobre o monte');
    expect(stripChords('[G] [D]\n[Em]Canto ao [C]Deus')).toBe('Canto ao Deus');
    expect(stripChords('E eu vou\nA ti clamei')).toBe('E eu vou\nA ti clamei'); // letra normal fica igual
    expect(chordLines('[G]Manhã [D]clara')[0]).toEqual([{ chord: 'G', text: 'Manhã ' }, { chord: 'D', text: 'clara' }]);
  });

  it('louvor com cifra: o slide do público só tem letra e o palco recupera os acordes', () => {
    const song = songFromText(CIFRA, 'Manhã');
    const slides = songToSlides(song);
    expect(slides.map((s) => s.text).join('\n')).toBe('Manhã clara sobre o monte\nCanto ao Deus que me guardou');
    expect(findChords(slides[0]!.text, song.sections)).toBe('[G]Manhã clara [D]sobre o monte\n[Em]Canto ao Deu[C]s que me guardou');
    expect(findChords('Canto ao Deus que me guardou', song.sections)).toBe('[Em]Canto ao Deu[C]s que me guardou');
    expect(findChords('outra letra', song.sections)).toBeNull();
    expect(findChords('só letra', [{ text: 'só letra' }])).toBeNull();
  });

  it('páginas do esboço', () => {
    expect(outlinePages('Um\n\nDois\nlinha\n\n\nTrês')).toEqual(['Um', 'Dois\nlinha', 'Três']);
    expect(outlinePages('Ponto 1\n\ntexto\n---\nPonto 2')).toEqual(['Ponto 1\n\ntexto', 'Ponto 2']);
    expect(outlinePages('  ')).toEqual([]);
  });
});
