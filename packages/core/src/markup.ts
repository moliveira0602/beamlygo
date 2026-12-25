/**
 * Leitura de marcação em tempo linear. Expressões como `<x>[\s\S]*?</x>` ou `<[^>]*>` demoram o
 * quadrado do tamanho num ficheiro preparado (muitas aberturas sem fecho) e bloqueiam a aplicação.
 */

/** Remove `<...>`, substituindo cada etiqueta por `by`. Um `<` sem `>` fica como texto. */
export function stripTags(s: string, by = ''): string {
  let out = '';
  let from = 0;
  for (;;) {
    const open = s.indexOf('<', from);
    if (open < 0) break;
    const close = s.indexOf('>', open + 1);
    if (close < 0) break;
    out += s.slice(from, open) + (close > open + 1 ? by : '<>');
    from = close + 1;
  }
  return out + s.slice(from);
}

export interface Element { attrs: string; body: string }

/** Elementos `<tag ...>corpo</tag>`, pela ordem do texto, sem contar com elementos iguais dentro uns dos outros. */
export function* elements(xml: string, tag: string): Generator<Element, void> {
  const open = new RegExp(`<${tag}(?![\\w.:-])`, 'gi');
  const close = new RegExp(`</${tag}>`, 'gi');
  while (open.exec(xml)) {
    const end = xml.indexOf('>', open.lastIndex);
    if (end < 0) return;
    if (xml[end - 1] === '/') { open.lastIndex = end + 1; continue; } // <tag/> não tem corpo
    close.lastIndex = end + 1;
    const c = close.exec(xml);
    if (!c) return; // sem fecho daqui em diante: nenhuma abertura posterior o terá
    yield { attrs: xml.slice(open.lastIndex, end), body: xml.slice(end + 1, c.index) };
    open.lastIndex = close.lastIndex;
  }
}
