/** Temas visuais do Display: dados puros (sem DOM), validados por testes. Só fontes embutidas (offline). */

export type FontKey = 'inter' | 'manrope' | 'lora' | 'oswald';

/** Pilhas de fontes: a primeira é embutida; as outras são só reserva se o ficheiro falhar. */
export const FONT_STACKS: Record<FontKey, string> = {
  inter: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  manrope: "'Manrope', 'Inter', system-ui, sans-serif",
  lora: "'Lora', Georgia, 'Times New Roman', serif",
  oswald: "'Oswald', 'Arial Narrow', Impact, sans-serif",
};

export interface DisplayTheme {
  id: string;
  font: FontKey;
  weight: number;
  /** cor do texto e da referência bíblica */
  color: string;
  refColor: string;
  align: 'center' | 'left';
  uppercase: boolean;
  lineHeight: number;
  /** sombra no texto (útil sobre fotografias; desligada em fundos lisos) */
  shadow: boolean;
  /** véu por cima do fundo de imagem/vídeo para garantir leitura */
  overlay: { color: string; opacity: number };
  /** fundo quando o slide não tem imagem nem vídeo (CSS `background`) */
  background: string;
}

export const DEFAULT_THEME_ID = 'classico';

export const THEMES: readonly DisplayTheme[] = [
  { id: 'classico', font: 'inter', weight: 700, color: '#ffffff', refColor: '#f5c451', align: 'center', uppercase: false, lineHeight: 1.3, shadow: true, overlay: { color: '#000000', opacity: 0.45 }, background: '#000000' },
  { id: 'sobrio', font: 'lora', weight: 600, color: '#f4efe6', refColor: '#d9b878', align: 'center', uppercase: false, lineHeight: 1.35, shadow: false, overlay: { color: '#0b0d10', opacity: 0.55 }, background: '#10141a' },
  { id: 'impacto', font: 'oswald', weight: 600, color: '#ffffff', refColor: '#399777', align: 'center', uppercase: true, lineHeight: 1.15, shadow: true, overlay: { color: '#000000', opacity: 0.5 }, background: '#000000' },
  { id: 'luz', font: 'manrope', weight: 700, color: '#14181d', refColor: '#28765F', align: 'center', uppercase: false, lineHeight: 1.3, shadow: false, overlay: { color: '#ffffff', opacity: 0.6 }, background: '#f6f4ef' },
  { id: 'noturno', font: 'manrope', weight: 600, color: '#eaf2f5', refColor: '#3ddc97', align: 'left', uppercase: false, lineHeight: 1.35, shadow: false, overlay: { color: '#06121c', opacity: 0.5 }, background: 'linear-gradient(135deg, #0b1b2b 0%, #133a4a 100%)' },
] as const;

/** Resolve um id (possivelmente vazio ou desconhecido) para um tema válido: nunca falha nem mostra um ecrã quebrado. */
export function resolveTheme(id: string | null | undefined): DisplayTheme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]!;
}
