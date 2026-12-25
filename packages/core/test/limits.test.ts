import { describe, expect, it } from 'vitest';
import { parseBibleFile, parseOpenLyrics, parseProgram } from '../src/index';
import { elements, stripTags } from '../src/markup';

/** Ficheiros preparados para prender a aplicação: têm de ser tratados em tempo linear. */
const quick = (job: () => unknown) => {
  const t = performance.now();
  try { job(); } catch { /* recusar também serve */ }
  expect(performance.now() - t).toBeLessThan(1500);
};

describe('ficheiros preparados não bloqueiam', () => {
  it('Bíblia XML com aberturas sem fecho', () => {
    quick(() => parseBibleFile('<XMLBIBLE>' + '<BIBLEBOOK bnumber="1">'.repeat(60_000)));
    quick(() => parseBibleFile('<XMLBIBLE><BIBLEBOOK bnumber="1"><CHAPTER cnumber="1"><VERS vnumber="1">' + '<'.repeat(400_000) + '</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>'));
    quick(() => parseBibleFile('<XMLBIBLE>' + '<title>'.repeat(1100) + '</XMLBIBLE>'));
  });
  it('louvor OpenLyrics', () => {
    for (const part of ['<verse name="v1">', '<title>', '<lines>', '<![CDATA[', '<chord ', '<'])
      quick(() => parseOpenLyrics('<song><lyrics><verse name="v1">' + part.repeat(60_000) + '</verse></lyrics></song>'));
  });
  it('programa com uma linha enorme', () => {
    quick(() => parseProgram('Louvor (5 min) ' + ' | '.repeat(100_000) + 'x'));
    quick(() => parseProgram('a' + ' '.repeat(200_000) + 'b'));
  });
  it('a leitura de marcação continua igual nos casos normais', () => {
    expect(stripTags('a <b>x</b> c < d')).toBe('a x c < d');
    expect([...elements('<a n="1">um</a><ab>não</ab><a/><A>dois</A>', 'a')]).toEqual([{ attrs: ' n="1"', body: 'um' }, { attrs: '', body: 'dois' }]);
  });
});
