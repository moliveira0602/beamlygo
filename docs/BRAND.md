# Marca — como o Brand Kit v1.0 está aplicado

Fonte: `Beamly-Brandkit/` (na raiz do repositório; ver o `LEIA-ME.md` dele).

## Aplicado
| Onde | O quê |
|---|---|
| App desktop | `apps/desktop/build/icon.icns` (macOS), `icon.ico` (Windows), `icon.png` (1024). Verificado: o `.icns` dentro do `.dmg` é idêntico ao do kit. |
| Studio | Logótipo invertido (`renderer/src/assets/beamly-logo.svg`) na barra lateral; acento `--color-brand #399777`, botão primário `--color-brand-deep #28765F` com texto branco |
| Remote (PWA) | Ícones 192/512, `apple-touch-icon`, favicon SVG, `theme_color #1C2522`; mesmos acentos |
| Avisos | `--color-warn #f5c451` (âmbar) — papel semântico separado da marca: Ready Check "atenção", excesso de texto, Safe Mode, chip EDIT |

## Decisões
- O verde `#28765F` sobre o fundo escuro do Studio tem contraste baixo para texto; por isso o texto/realces usam a variante **"green on dark" `#399777`** do kit e o `#28765F` fica só como fundo de botão com texto branco.
- As superfícies do Studio (`--color-bg`, `--color-panel`…) mantêm-se neutras: o kit só define 5 cores e não define superfícies da app. A imagem de referência mostra painéis esverdeados; derivá-los seria inventar valores.

## Não feito / por validar
- **Tipografia**: Manrope (títulos, 600) e Inter (interface e texto) **estão embutidas** (variáveis, subconjuntos latin e latin-ext, licença OFL 1.1; licenças em `packages/ui/fonts/`), por isso funcionam offline no Studio, Remote e Stage. Nunca usar CDN. Os subconjuntos só cobrem alfabeto latino; cirílico/grego/árabe caem na fonte do sistema (revisitar com a expansão de idiomas).
- **Display** (projeção): o texto/estilo dos slides ainda não usa a marca (temas são da Fase 2/5); o realce da referência bíblica continua âmbar.
- Os vetores do kit foram **reconstruídos** a partir da imagem aprovada (nota do próprio kit); podem diferir subtilmente de um desenho original.
- **Disponibilidade e registo da marca "Beamly" não verificados** (INPI/EUIPO/USPTO).
- Ícone testado só no `.dmg` de macOS; o `.ico` nunca foi testado num instalador Windows real.
- Contraste não auditado de forma sistemática (só o caso do verde acima).
