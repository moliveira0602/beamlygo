import { describe, expect, it } from 'vitest';
import { parseProgram } from '../src/index';

const DOC = `Culto de Domingo — 4 de janeiro
Igreja Central

19:00 - Boas-vindas - Pr. João Silva
Lembrar os visitantes
19:05 Oração inicial
19:10 Louvor (20 min) - Ministério de Louvor
1. Grande é o Senhor
2. Porque Ele vive - G
Salmo 100
19:30 | Avisos | Ana Costa
• Reunião de oração na quarta às 19h30
Oração pelos jovens no sábado
19:40 Ofertas
Leitura: 2 Coríntios 9:7
19:50 Pregação: A graça que nos sustenta
Pregador: Pr. Marcos
Texto base: Romanos 8:28-31
20:30 Encerramento
Página 1 de 1`;

describe('importação da programação', () => {
  const d = parseProgram(DOC);
  const by = (kind: string) => d.moments.find((m) => m.kind === kind)!;

  it('reconhece os momentos pela ordem do documento, com o nome do culto à parte', () => {
    expect(d.title).toBe('Culto de Domingo — 4 de janeiro');
    expect(d.ignored).toEqual(['Igreja Central']);
    expect(d.moments.map((m) => m.kind)).toEqual(['welcome', 'prayer', 'worship', 'announcements', 'offering', 'sermon', 'closing']);
  });

  it('responsáveis e durações (escritas ou deduzidas das horas)', () => {
    expect(by('welcome')).toMatchObject({ responsible: 'Pr. João Silva', plannedSeconds: 300, notes: 'Lembrar os visitantes' });
    expect(by('worship')).toMatchObject({ responsible: 'Ministério de Louvor', plannedSeconds: 1200 });
    expect(by('announcements').responsible).toBe('Ana Costa');
    expect(by('sermon')).toMatchObject({ responsible: 'Pr. Marcos', plannedSeconds: 2400 });
  });

  it('louvores, avisos, referências e tema', () => {
    expect(by('worship').items).toEqual([
      { kind: 'song', text: 'Grande é o Senhor' }, { kind: 'song', text: 'Porque Ele vive - G' }, { kind: 'verse', text: 'Salmos 100' },
    ]);
    expect(by('announcements').items.map((i) => i.kind)).toEqual(['notice', 'notice']); // "Oração…" sem hora não abre um momento
    expect(by('offering').items).toEqual([{ kind: 'verse', text: '2 Coríntios 9:7' }]);
    expect(by('sermon').items).toEqual([{ kind: 'topic', text: 'A graça que nos sustenta' }, { kind: 'verse', text: 'Romanos 8:28–31' }]);
  });

  it('um louvor cujo título começa como um momento continua a ser louvor', () => {
    const m = parseProgram('Louvor\nMensagem da cruz\nPalavra de Deus é viva\nPregação').moments;
    expect(m.map((x) => x.kind)).toEqual(['worship', 'sermon']);
    expect(m[0]!.items.map((i) => i.text)).toEqual(['Mensagem da cruz', 'Palavra de Deus é viva']);
  });

  it('texto sem momentos reconhecíveis não inventa nenhum', () => {
    const r = parseProgram('Ata da reunião\nEstiveram presentes dez pessoas.');
    expect(r.moments).toEqual([]);
    expect(r.ignored).toEqual(['Estiveram presentes dez pessoas.']);
  });
});
