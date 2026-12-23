/** Janela de arranque: HTML e textos puros (sem electron), para poderem ser testados. */
export type SplashStep = 'starting' | 'server' | 'studio';
export type SplashLang = 'pt' | 'en' | 'es';

const TEXT: Record<SplashLang, Record<SplashStep, string>> = {
  pt: { starting: 'A iniciar…', server: 'A iniciar o servidor local…', studio: 'A abrir o Studio…' },
  en: { starting: 'Starting…', server: 'Starting the local server…', studio: 'Opening Studio…' },
  es: { starting: 'Iniciando…', server: 'Iniciando el servidor local…', studio: 'Abriendo el Studio…' },
};

export function splashLang(locale: string): SplashLang {
  const l = locale.toLowerCase();
  return l.startsWith('pt') ? 'pt' : l.startsWith('es') ? 'es' : 'en';
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Página completa e autónoma: logótipo inline, barra indeterminada, sem rede nem scripts. */
export function splashHtml(o: { lang: SplashLang; logoSvg: string; version: string }): string {
  const logo = o.logoSvg.trim().startsWith('<svg') ? o.logoSvg.replace(/<svg /, '<svg class="logo" aria-label="Beamly" ') : '<div class="logo-text">beamly</div>';
  return `<!doctype html><html lang="${o.lang}"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Beamly</title>
<style>
html,body{margin:0;height:100%;background:#0b0d10;color:#e8ebf0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;-webkit-user-select:none;user-select:none;-webkit-app-region:drag;cursor:default}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px}
.logo{height:56px;width:auto}.logo-text{font-size:40px;font-weight:700}
.bar{width:190px;height:3px;border-radius:3px;background:#232830;overflow:hidden}
.bar>span{display:block;height:100%;width:40%;border-radius:3px;background:#399777;animation:slide 1.3s ease-in-out infinite}
@keyframes slide{0%{transform:translateX(-110%)}100%{transform:translateX(280%)}}
#st{font-size:12px;color:#8b93a1;min-height:16px}
.ver{position:fixed;bottom:12px;font-size:11px;color:#5d6674}
@media (prefers-reduced-motion:reduce){.bar>span{animation:none;width:100%;opacity:.6}}
</style>
<body role="status" aria-busy="true" aria-live="polite">
${logo}
<div class="bar" role="progressbar" aria-label="Beamly"><span></span></div>
<div id="st">${esc(TEXT[o.lang].starting)}</div>
<div class="ver">v${esc(o.version)}</div>
</body></html>`;
}

/** Script que actualiza a linha de estado (corre no splash a partir do processo principal). */
export function splashStepScript(lang: SplashLang, step: SplashStep): string {
  return `(()=>{const e=document.getElementById('st');if(e)e.textContent=${JSON.stringify(TEXT[lang][step])}})()`;
}
