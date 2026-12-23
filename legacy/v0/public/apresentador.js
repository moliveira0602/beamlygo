const telaSelecao = document.getElementById('tela-selecao');
const listaSelecaoEl = document.getElementById('lista-sessoes-selecao');
const painelEl = document.getElementById('painel');

const statusEl = document.getElementById('status');
const nomeSessaoEl = document.getElementById('nome-sessao');
const progressoEl = document.getElementById('progresso');
const atualTextoEl = document.getElementById('atual-texto');
const atualRefEl = document.getElementById('atual-referencia');
const proximoTextoEl = document.getElementById('proximo-texto');
const proximoRefEl = document.getElementById('proximo-referencia');
const notaTextoEl = document.getElementById('nota-texto');
const tiraMiniaturasEl = document.getElementById('tira-miniaturas');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnBranco = document.getElementById('btn-branco');
const btnTrocarSessao = document.getElementById('btn-trocar-sessao');

let estadoAtual = { session: null, currentIndex: 0, blank: false };
let editandoNota = false; // evita que o estado remoto sobrescreva o textarea enquanto o usuário digita

const conexao = connectBeamly({
  onState(state) {
    estadoAtual = state;
    statusEl.textContent = 'conectado';
    statusEl.classList.add('ok');

    if (!state.session) {
      painelEl.classList.add('oculto');
      telaSelecao.classList.remove('oculto');
      carregarListaSelecao();
    } else {
      telaSelecao.classList.add('oculto');
      painelEl.classList.remove('oculto');
      renderizarPainel(state);
    }
  },
});

// --- Tela de seleção de sessão ---

async function carregarListaSelecao() {
  const res = await fetch('/api/sessions');
  const sessoes = await res.json();

  listaSelecaoEl.innerHTML = '';
  if (sessoes.length === 0) {
    listaSelecaoEl.innerHTML = '<li class="lista-vazia-selecao">Nenhuma sessão pronta ainda.</li>';
    return;
  }

  sessoes.forEach((s) => {
    const li = document.createElement('li');
    li.innerHTML = `<strong>${escapeHtml(s.name)}</strong><span>${s.slideCount} slide(s)</span>`;
    li.addEventListener('click', () => conexao.send({ type: 'load_session', id: s.id }));
    listaSelecaoEl.appendChild(li);
  });
}

btnTrocarSessao.addEventListener('click', () => {
  painelEl.classList.add('oculto');
  telaSelecao.classList.remove('oculto');
  carregarListaSelecao();
});

// --- Painel principal ---

function renderizarPainel(state) {
  const { session, currentIndex, blank } = state;
  const slides = session.slides;
  const atual = slides[currentIndex];
  const proximo = slides[currentIndex + 1];

  nomeSessaoEl.textContent = session.name;
  progressoEl.textContent = `Slide ${currentIndex + 1} de ${slides.length}`;

  const previewAtualEl = document.getElementById('preview-atual');

  if (blank) {
    atualTextoEl.textContent = '(projeção em branco)';
    atualRefEl.classList.add('oculto');
    aplicarFundoPreview(previewAtualEl, null);
  } else if (atual) {
    atualTextoEl.textContent = atual.text;
    if (atual.reference) {
      atualRefEl.textContent = atual.reference;
      atualRefEl.classList.remove('oculto');
    } else {
      atualRefEl.classList.add('oculto');
    }
    aplicarFundoPreview(previewAtualEl, atual.backgroundImage);
  }

  const previewProximoEl = document.querySelector('.preview-proximo');
  if (proximo) {
    proximoTextoEl.textContent = proximo.text;
    if (proximo.reference) {
      proximoRefEl.textContent = proximo.reference;
      proximoRefEl.classList.remove('oculto');
    } else {
      proximoRefEl.classList.add('oculto');
    }
    aplicarFundoPreview(previewProximoEl, proximo.backgroundImage);
  } else {
    proximoTextoEl.textContent = '(fim da sessão)';
    proximoRefEl.classList.add('oculto');
    aplicarFundoPreview(previewProximoEl, null);
  }

  if (!editandoNota) {
    notaTextoEl.value = (atual && atual.note) || '';
  }

  btnPrev.disabled = currentIndex <= 0;
  btnNext.disabled = currentIndex >= slides.length - 1;
  btnBranco.classList.toggle('ativo', blank);

  renderizarMiniaturas(slides, currentIndex);
}

function aplicarFundoPreview(el, backgroundImage) {
  if (!el) return;
  if (backgroundImage) {
    el.style.backgroundImage = `url("${backgroundImage}")`;
    el.classList.add('tem-fundo');
  } else {
    el.style.backgroundImage = '';
    el.classList.remove('tem-fundo');
  }
}

function renderizarMiniaturas(slides, currentIndex) {
  // Evita re-renderizar a tira inteira a cada mudança (ela é rolável e
  // recriar os nós perderia a posição de rolagem) — só atualiza quando o
  // número de slides muda; a marcação do "atual" é feita à parte.
  if (tiraMiniaturasEl.childElementCount !== slides.length) {
    tiraMiniaturasEl.innerHTML = '';
    slides.forEach((slide, i) => {
      const li = document.createElement('li');
      li.className = 'miniatura';
      li.innerHTML = `<span class="num">${i + 1}</span><span class="txt">${escapeHtml(slide.title || slide.text)}</span>`;
      li.addEventListener('click', () => conexao.send({ type: 'go_to_slide', index: i }));
      tiraMiniaturasEl.appendChild(li);
    });
  }

  Array.from(tiraMiniaturasEl.children).forEach((li, i) => {
    li.classList.toggle('atual', i === currentIndex);
  });

  const atualEl = tiraMiniaturasEl.children[currentIndex];
  if (atualEl) atualEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
}

// --- Ações ---

btnPrev.addEventListener('click', () => conexao.send({ type: 'prev' }));
btnNext.addEventListener('click', () => conexao.send({ type: 'next' }));
btnBranco.addEventListener('click', () => conexao.send({ type: 'toggle_blank' }));

// Nota privada: envia com debounce pra não disparar uma mensagem WS a cada
// tecla digitada, mas ainda parecer instantâneo pra quem está usando.
let debounceNota = null;
notaTextoEl.addEventListener('focus', () => { editandoNota = true; });
notaTextoEl.addEventListener('blur', () => { editandoNota = false; });
notaTextoEl.addEventListener('input', () => {
  clearTimeout(debounceNota);
  debounceNota = setTimeout(() => {
    conexao.send({ type: 'update_note', index: estadoAtual.currentIndex, note: notaTextoEl.value });
  }, 400);
});

// --- Swipe (horizontal) na área de preview, como alternativa aos botões ---

let toqueInicioX = null;
const areaPrevisualizacao = document.querySelector('.previews');
areaPrevisualizacao.addEventListener('touchstart', (e) => {
  toqueInicioX = e.touches[0].clientX;
});
areaPrevisualizacao.addEventListener('touchend', (e) => {
  if (toqueInicioX === null) return;
  const deltaX = e.changedTouches[0].clientX - toqueInicioX;
  const LIMIAR = 60; // px mínimos para contar como swipe (evita confundir com scroll/tap)
  if (deltaX > LIMIAR) conexao.send({ type: 'prev' });
  else if (deltaX < -LIMIAR) conexao.send({ type: 'next' });
  toqueInicioX = null;
});

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}
