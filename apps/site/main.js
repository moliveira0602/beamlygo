/* global gsap, ScrollTrigger, SplitText, Lenis, Motion */
const $ = (s, el = document) => [...el.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let rolagem; // rolagem suave, parada enquanto o formulário está aberto

// Perguntas: abrem e fecham com a altura animada.
for (const d of $('.faq details')) {
  const sum = d.querySelector('summary'), ans = d.querySelector('.ans');
  sum.addEventListener('click', (e) => {
    if (still || !window.gsap) return;
    e.preventDefault();
    gsap.killTweensOf(ans);
    if (d.open && !d.classList.contains('closing')) {
      d.classList.add('closing');
      gsap.to(ans, { height: 0, duration: .5, ease: 'power1.out', onComplete: () => { d.open = false; d.classList.remove('closing'); ScrollTrigger.refresh(); } });
    } else {
      const from = d.open ? ans.offsetHeight : 0;
      d.open = true; d.classList.remove('closing');
      gsap.fromTo(ans, { height: from }, { height: 'auto', duration: .5, ease: 'power1.out', onComplete: () => ScrollTrigger.refresh() });
    }
  });
}

if (window.gsap && !still) {
  gsap.registerPlugin(ScrollTrigger, SplitText);

  // Rolagem suave
  const lenis = new Lenis({ duration: 1.8, wheelMultiplier: 0.8, easing: (t) => Math.min(1, 1.001 - 2 ** (-10 * t)), smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  rolagem = lenis;
  for (const a of $('a[href^="#"]:not([data-form])')) a.addEventListener('click', (e) => {
    const target = document.querySelector(a.getAttribute('href'));
    if (target) { e.preventDefault(); lenis.scrollTo(target, { offset: -90 }); }
  });

  const onView = (el) => ({ scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
  const rise = { opacity: 0, y: 24, duration: .7, ease: 'power3.out' };

  document.fonts.ready.then(() => {
    // a entrada do topo começa quando o preloader se abre
    const espera = Math.max(0, 3.45 - performance.now() / 1000);
    // Entrada do topo
    // Título cinematográfico: cada palavra surge do desfoque e sai a subir, frase após frase
    const frases = $('.rotativo .frase').map((el) => ({ el, palavras: new SplitText(el, { type: 'words', aria: 'none' }).words }));
    const entrar = (f) => {
      gsap.set(f.el, { visibility: 'visible' });
      return gsap.fromTo(f.palavras, { opacity: 0, yPercent: 45, scale: 1.12, filter: 'blur(16px)' },
        { opacity: 1, yPercent: 0, scale: 1, filter: 'blur(0px)', duration: 1.3, stagger: .09, ease: 'power3.out', onComplete: () => gsap.set(f.palavras, { clearProps: 'filter,transform' }) });
    };
    const sair = (f) => gsap.to(f.palavras, { opacity: 0, yPercent: -35, scale: .96, filter: 'blur(14px)', duration: .7, stagger: .05, ease: 'power2.in', onComplete: () => gsap.set(f.el, { visibility: 'hidden' }) });
    gsap.set(frases[0].palavras, { opacity: 0 });
    let atual = 0;
    const seguinte = () => sair(frases[atual]).then(() => {
      atual = (atual + 1) % frases.length;
      entrar(frases[atual]);
      gsap.delayedCall(4.6, seguinte);
    });
    gsap.delayedCall(espera + .1, () => { entrar(frases[0]); if (frases.length > 1) gsap.delayedCall(4.6, seguinte); });
    gsap.from('[data-reveal-load="fade"]', { ...rise, stagger: .08, delay: espera + .35 });
    gsap.from('[data-reveal-load="image"]', { opacity: 0, scale: 1.06, duration: .9, delay: espera + .35, ease: 'power3.out' });

    // Entradas ao rolar
    for (const el of $('[data-reveal="text"]')) {
      const s = new SplitText(el, { type: 'lines', mask: 'lines', linesClass: 'line' });
      gsap.from(s.lines, { yPercent: 100, duration: .8, stagger: .08, ease: 'power3.out', ...onView(el), onComplete: () => s.revert() });
    }
    for (const el of $('[data-reveal="fade"]')) gsap.from(el, { ...rise, ...onView(el) });
    for (const el of $('[data-reveal="group"]')) gsap.from(el.children, { ...rise, stagger: .1, clearProps: 'transform,opacity', ...onView(el) });
    for (const el of $('[data-reveal="image"]')) gsap.from(el, { opacity: 0, scale: 1.06, duration: .9, ease: 'power3.out', ...onView(el) });
    ScrollTrigger.refresh();
  });

  // Destaques: os elementos de cada ilustração entram um a um e o momento em curso vai avançando
  for (const card of $('.bx')) {
    const itens = $('[data-pop]', card);
    if (itens.length) gsap.from(itens, { opacity: 0, y: 18, duration: .6, stagger: .12, delay: .25, ease: 'power3.out', scrollTrigger: { trigger: card, start: 'top 75%', once: true } });
  }
  gsap.fromTo('.tl .now', { '--p': '8%' }, { '--p': '92%', duration: 12, ease: 'none', repeat: -1 });

  // Cartões ilustrados
  for (const card of $('.fx-card')) {
    const q = (s) => $(s, card);
    const tl = gsap.timeline(onView(card));
    if (q('.team-row').length) tl.from(q('.team-row'), { xPercent: -14, opacity: 0, duration: .8, stagger: .14, ease: 'power3.out' }, 0);
    if (q('.proc-step').length) {
      tl.from(q('.proc-step'), { yPercent: 30, opacity: 0, duration: .7, stagger: .16, ease: 'power3.out' }, 0);
      tl.from(q('.proc-bracket'), { scaleY: 0, transformOrigin: '50% 0', duration: .9, stagger: .25, ease: 'power2.inOut' }, .45);
    }
  }
  gsap.to('.fx-layer', { opacity: .55, duration: 3.2, repeat: -1, yoyo: true, stagger: { each: .35, from: 'random' }, ease: 'sine.inOut' });
  gsap.to('.team-row', { y: -5, duration: 2.6, repeat: -1, yoyo: true, stagger: .6, ease: 'sine.inOut', delay: 1.2 });
  gsap.fromTo('.proc-glow', { opacity: 0 }, { opacity: 1, duration: .9, repeat: -1, yoyo: true, stagger: .9, ease: 'sine.inOut' });
  for (const row of $('.team-row')) {
    const av = row.querySelector('i');
    row.addEventListener('mouseenter', () => { gsap.to(row, { xPercent: 4, scale: 1.03, zIndex: 2, duration: .45, ease: 'power3.out' }); gsap.to(av, { scale: 1.12, rotation: -6, duration: .4, ease: 'back.out' }); });
    row.addEventListener('mouseleave', () => { gsap.to(row, { xPercent: 0, scale: 1, zIndex: 1, duration: .45, ease: 'power3.out' }); gsap.to(av, { scale: 1, rotation: 0, duration: .4, ease: 'power2.out' }); });
  }
  for (const step of $('.proc-step')) {
    const ic = step.querySelector('.step-ic');
    step.addEventListener('mouseenter', () => { gsap.to(step, { xPercent: 2.5, duration: .4, ease: 'power3.out' }); gsap.to(ic, { scale: 1.15, rotation: 8, ease: 'back.out' }); });
    step.addEventListener('mouseleave', () => { gsap.to(step, { xPercent: 0, duration: .4, ease: 'power3.out' }); gsap.to(ic, { scale: 1, rotation: 0, ease: 'power2.out' }); });
  }

  // Órbita
  gsap.to('.orbit-ring', { rotation: 360, duration: 40, repeat: -1, ease: 'none' });
  gsap.to('.orbit-hit', { rotation: -360, duration: 40, repeat: -1, ease: 'none' });
  gsap.to('.orbit-float', { yPercent: -12, duration: 1.8, repeat: -1, yoyo: true, stagger: .3, ease: 'sine.inOut' });
  gsap.to('.orbit-glow-top', { opacity: .7, duration: 3, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  gsap.fromTo('.orbit-beam', { opacity: .75 }, { opacity: 1, duration: 3.6, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  gsap.fromTo('.orbit-wave', { scale: 1, opacity: .7 }, { scale: 2.6, opacity: 0, duration: 3.2, repeat: -1, stagger: 1.6, ease: 'expo.out' });
  const orbit = document.querySelector('.orbit');
  const stage = orbit.querySelector('.orbit-stage');
  orbit.addEventListener('pointermove', (e) => {
    const r = orbit.getBoundingClientRect();
    gsap.to(stage, { x: -((e.clientX - r.left) / r.width - .5) * 16, y: -((e.clientY - r.top) / r.height - .5) * 14, duration: .6 });
  });
  orbit.addEventListener('pointerleave', () => gsap.to(stage, { x: 0, y: 0, duration: .8 }));
  orbit.querySelector('.orbit-core').addEventListener('click', () => {
    gsap.fromTo('.orbit-ping', { scale: 1, opacity: .9 }, { scale: 5, opacity: 0, duration: .9, ease: 'expo.out' });
    gsap.fromTo('.orbit-hit .ic', { scale: 1.35 }, { scale: 1, duration: .4, stagger: .07, delay: .12 });
  });
}

// Créditos: fecham com um clique fora ou com Esc.
const creditos = document.querySelector('.credits');
document.addEventListener('click', (e) => { if (!creditos.contains(e.target)) creditos.open = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') creditos.open = false; });

// Motion (a antiga Framer Motion, sem React): molas nos cartões e botões, e a barra de progresso da página.
if (window.Motion && !still) {
  const { animate, hover, press, scroll } = Motion;
  const mola = { type: 'spring', stiffness: 260, damping: 20 };
  scroll(animate('.progresso', { scaleX: [0, 1] }, { ease: 'linear' }));
  hover('.bx, .all > div, .modes .plans article, .col article', (el) => {
    animate(el, { y: -6 }, mola);
    return () => animate(el, { y: 0 }, mola);
  });
  press('.btn', (el) => {
    animate(el, { scale: 0.95 }, mola);
    return () => animate(el, { scale: 1 }, mola);
  });
}

// botão "voltar ao topo": só a partir da penúltima secção
const subir = document.querySelector('.subir');
const penultima = [...document.querySelectorAll('section')].at(-2);
const verSubir = () => subir.classList.toggle('visivel', penultima.getBoundingClientRect().top < window.innerHeight * 0.75);
window.addEventListener('scroll', verSubir, { passive: true });
window.addEventListener('resize', verSubir);
verSubir();

// Formulário "Testar na minha igreja"
const pedido = document.getElementById('pedido');
const form = pedido.querySelector('form');
const feito = pedido.querySelector('.feito');
const erro = form.querySelector('.erro');
let abertoEm = 0;
for (const a of $('[data-form]')) a.addEventListener('click', (e) => {
  e.preventDefault();
  if (!feito.hidden) { form.hidden = false; feito.hidden = true; }
  abertoEm = performance.now();
  pedido.showModal();
  rolagem?.stop();
});
pedido.addEventListener('close', () => rolagem?.start());
for (const b of $('.fechar, .fechar-feito', pedido)) b.addEventListener('click', () => pedido.close());
// clique no fundo escuro fecha; dentro do painel não
pedido.addEventListener('pointerdown', (e) => {
  const r = pedido.getBoundingClientRect();
  if (e.target === pedido && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) pedido.close();
});
form.addEventListener('input', (e) => e.target.removeAttribute('aria-invalid'));
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  erro.textContent = '';
  const maus = [...form.elements].filter((el) => el.willValidate && !el.validity.valid);
  for (const el of maus) el.setAttribute('aria-invalid', 'true');
  if (maus.length) {
    erro.textContent = maus[0].type === 'checkbox' ? 'Falta aceitar o uso dos dados para responder.' : 'Preencha o nome, um email válido, a igreja e a cidade.';
    maus[0].focus();
    return;
  }
  const botao = form.querySelector('.enviar');
  botao.disabled = true; botao.textContent = 'A enviar…';
  const dados = new FormData(form);
  dados.set('demorou', Math.round(performance.now() - abertoEm));
  try {
    const r = await fetch(form.action, { method: 'POST', body: dados });
    const j = await r.json();
    if (!j.ok) throw new Error(j.mensagem);
    form.reset(); form.hidden = true; feito.hidden = false; feito.focus();
  } catch (falha) {
    erro.textContent = falha instanceof Error && !(falha instanceof SyntaxError || falha instanceof TypeError) && falha.message ? falha.message : 'Não foi possível enviar. Tente de novo ou escreva para ola@beamly.live.';
  } finally {
    botao.disabled = false; botao.textContent = 'Enviar pedido';
  }
});

// Menu do telemóvel
const nav = document.querySelector('.nav');
const botaoMenu = nav.querySelector('.menu');
const menu = (aberto) => { nav.classList.toggle('aberta', aberto); botaoMenu.setAttribute('aria-expanded', aberto); };
botaoMenu.addEventListener('click', () => menu(!nav.classList.contains('aberta')));
for (const a of $('a', nav)) a.addEventListener('click', () => menu(false));
document.addEventListener('click', (e) => { if (!nav.contains(e.target)) menu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu(false); });

// "Tudo o que o Beamly faz": no telemóvel cada grupo abre ao toque
const tudo = document.querySelector('.all');
const estreito = matchMedia('(max-width: 640px)');
const grupos = $('.ac', tudo);
const acordeao = () => {
  tudo.classList.toggle('acordeao', estreito.matches);
  grupos.forEach((b, i) => {
    b.tabIndex = estreito.matches ? 0 : -1;
    b.closest('h3').parentElement.classList.toggle('aberto', i === 0);
    if (estreito.matches) b.setAttribute('aria-expanded', i === 0); else b.removeAttribute('aria-expanded');
  });
  window.ScrollTrigger?.refresh();
};
for (const b of grupos) b.addEventListener('click', () => {
  if (!estreito.matches) return;
  b.setAttribute('aria-expanded', b.closest('h3').parentElement.classList.toggle('aberto'));
  window.ScrollTrigger?.refresh();
});
estreito.addEventListener('change', acordeao);
acordeao();
