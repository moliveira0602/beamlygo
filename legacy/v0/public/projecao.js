const fundoEl = document.getElementById('fundo');
const conteudoEl = document.getElementById('conteudo');
const referenciaEl = document.getElementById('referencia');
const textoEl = document.getElementById('texto');

const DURACAO_FADE = 350; // precisa bater com a transition do CSS

let chaveExibida = null; // evita refazer o fade se o estado chegou igual (ex: nota privada mudou)

connectBeamly({
  onState(state) {
    const slide = !state.blank && state.session ? state.session.slides[state.currentIndex] : null;
    const chave = slide ? `${state.currentIndex}:${slide.text}:${slide.reference || ''}:${slide.backgroundImage || ''}` : 'branco';

    if (chave === chaveExibida) return; // nada mudou visualmente, não refaz o fade
    chaveExibida = chave;

    // Cross-fade: esconde texto e fundo, troca por baixo, e revela de novo —
    // dá a sensação de transição suave em vez de tudo "piscar" trocado.
    conteudoEl.classList.add('transicionando');
    fundoEl.classList.add('transicionando');
    setTimeout(() => {
      referenciaEl.textContent = slide && slide.reference ? slide.reference : '';
      textoEl.textContent = slide ? slide.text : '';
      fundoEl.style.backgroundImage = slide && slide.backgroundImage ? `url("${slide.backgroundImage}")` : 'none';
      conteudoEl.classList.remove('transicionando');
      fundoEl.classList.remove('transicionando');
    }, DURACAO_FADE);
  },
});
