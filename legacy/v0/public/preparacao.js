// --- Estado local do editor (só existe nesta aba; é salvo no servidor
// explicitamente pelo botão "Salvar", via HTTP, não WebSocket) ---
let sessaoAtual = null; // { id, name, slides }
let tipoAtivo = 'song';
let arrastandoIndex = null;
let fundoSelecionado = null; // { fullSize, photographer } — aplicado ao(s) próximo(s) slide(s) adicionado(s)

const telaLista = document.getElementById('tela-lista');
const telaEditor = document.getElementById('tela-editor');
const listaSessoesEl = document.getElementById('lista-sessoes');
const listaSlidesEl = document.getElementById('lista-slides');
const slidesVazioEl = document.getElementById('slides-vazio');
const contadorSlidesEl = document.getElementById('contador-slides');
const inputNomeEl = document.getElementById('input-nome-sessao');
const listaBibliotecaEl = document.getElementById('lista-biblioteca');

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
}

// --- Navegação entre lista de sessões e editor ---

function mostrarLista() {
  telaLista.classList.remove('oculto');
  telaEditor.classList.add('oculto');
  carregarListaSessoes();
}

function mostrarEditor() {
  telaLista.classList.add('oculto');
  telaEditor.classList.remove('oculto');
  renderizarSlides();
  carregarBiblioteca();
}

async function carregarListaSessoes() {
  const res = await fetch('/api/sessions');
  const sessoes = await res.json();

  listaSessoesEl.innerHTML = '';
  if (sessoes.length === 0) {
    listaSessoesEl.innerHTML = '<li class="lista-vazia">Nenhuma sessão salva ainda. Clique em "+ Nova sessão" para começar.</li>';
    return;
  }

  sessoes.forEach((s) => {
    const li = document.createElement('li');
    const data = new Date(s.updatedAt).toLocaleString('pt-BR');
    li.innerHTML = `
      <div class="sessao-info">
        <strong>${escapeHtml(s.name)}</strong>
        <span>${s.slideCount} slide(s) · atualizado em ${data}</span>
      </div>
      <div class="sessao-acoes">
        <button class="btn btn-secundario" data-abrir="${s.id}">Abrir</button>
        <button class="btn btn-excluir" data-excluir="${s.id}">Excluir</button>
      </div>
    `;
    listaSessoesEl.appendChild(li);
  });

  listaSessoesEl.querySelectorAll('[data-abrir]').forEach((btn) => {
    btn.addEventListener('click', () => abrirSessao(btn.dataset.abrir));
  });
  listaSessoesEl.querySelectorAll('[data-excluir]').forEach((btn) => {
    btn.addEventListener('click', () => excluirSessao(btn.dataset.excluir));
  });
}

async function abrirSessao(id) {
  const res = await fetch(`/api/sessions/${id}`);
  sessaoAtual = await res.json();
  inputNomeEl.value = sessaoAtual.name;
  mostrarEditor();
}

async function excluirSessao(id) {
  if (!confirm('Excluir esta sessão? Essa ação não pode ser desfeita.')) return;
  await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
  carregarListaSessoes();
}

document.getElementById('btn-nova-sessao').addEventListener('click', () => {
  sessaoAtual = { id: null, name: '', slides: [] };
  inputNomeEl.value = '';
  mostrarEditor();
});

document.getElementById('btn-voltar-lista').addEventListener('click', mostrarLista);

document.getElementById('btn-salvar-sessao').addEventListener('click', async () => {
  const nome = inputNomeEl.value.trim() || 'Sessão sem nome';
  const payload = { name: nome, slides: sessaoAtual.slides };

  const res = await fetch(sessaoAtual.id ? `/api/sessions/${sessaoAtual.id}` : '/api/sessions', {
    method: sessaoAtual.id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  sessaoAtual = await res.json();
  mostrarLista();
});

// --- Lista de slides da sessão (com reordenação via drag-and-drop) ---

const ROTULOS_TIPO = { song: 'Música', verse: 'Versículo', topic: 'Tópico', notice: 'Aviso' };

function renderizarSlides() {
  listaSlidesEl.innerHTML = '';
  contadorSlidesEl.textContent = sessaoAtual.slides.length;
  slidesVazioEl.classList.toggle('oculto', sessaoAtual.slides.length > 0);

  sessaoAtual.slides.forEach((slide, i) => {
    const li = document.createElement('li');
    li.className = 'slide-item';
    li.draggable = true;
    li.dataset.index = i;

    const rotuloTitulo = slide.groupLabel ? `${slide.groupLabel} — ${slide.title}` : slide.title;

    if (slide.backgroundImage) {
      li.classList.add('tem-fundo');
      li.style.backgroundImage = `url("${slide.backgroundImage}")`;
    }

    li.innerHTML = `
      <span class="alca">⠿</span>
      <div class="conteudo">
        <span class="tipo tipo-${slide.type}">${ROTULOS_TIPO[slide.type]}</span>
        <div class="titulo">${escapeHtml(rotuloTitulo)}</div>
        <div class="preview">${escapeHtml(slide.text)}</div>
      </div>
      <button class="btn-remover" title="Remover slide">✕</button>
    `;

    li.querySelector('.btn-remover').addEventListener('click', () => {
      sessaoAtual.slides.splice(i, 1);
      renderizarSlides();
    });

    // Reordenação: HTML5 drag-and-drop nativo, sem biblioteca externa —
    // suficiente para reordenar uma lista simples dentro da mesma coluna.
    li.addEventListener('dragstart', () => {
      arrastandoIndex = i;
      li.classList.add('arrastando');
    });
    li.addEventListener('dragend', () => li.classList.remove('arrastando'));
    li.addEventListener('dragover', (e) => e.preventDefault());
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      if (arrastandoIndex === null || arrastandoIndex === i) return;
      const [movido] = sessaoAtual.slides.splice(arrastandoIndex, 1);
      sessaoAtual.slides.splice(i, 0, movido);
      arrastandoIndex = null;
      renderizarSlides();
    });

    listaSlidesEl.appendChild(li);
  });
}

function adicionarSlide(slide) {
  sessaoAtual.slides.push(slide);
  renderizarSlides();
}

// --- Abas de tipo de slide ---

document.querySelectorAll('.aba-tipo').forEach((btn) => {
  btn.addEventListener('click', () => {
    tipoAtivo = btn.dataset.tipo;
    document.querySelectorAll('.aba-tipo').forEach((b) => b.classList.toggle('ativa', b === btn));
    document.querySelectorAll('.form-tipo').forEach((f) => f.classList.add('oculto'));
    document.getElementById(`form-${tipoAtivo}`).classList.remove('oculto');
  });
});

// --- Formulário: Música (divide a letra em blocos por linha em branco) ---

document.getElementById('btn-add-song').addEventListener('click', () => {
  const titulo = document.getElementById('song-titulo').value.trim() || 'Música sem nome';
  const letra = document.getElementById('song-letra').value.trim();
  if (!letra) return;

  const blocos = letra.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  blocos.forEach((bloco, i) => {
    adicionarSlide({
      id: uid(),
      type: 'song',
      title: `Bloco ${i + 1}`,
      text: bloco,
      note: '',
      groupLabel: titulo,
      backgroundImage: fundoSelecionado ? fundoSelecionado.fullSize : null,
    });
  });

  if (document.getElementById('song-salvar-biblioteca').checked) {
    salvarNaBiblioteca({ type: 'song', title: titulo, rawText: letra });
  }

  document.getElementById('song-titulo').value = '';
  document.getElementById('song-letra').value = '';
  document.getElementById('song-salvar-biblioteca').checked = false;
  limparFundoSelecionado();
});

// --- Formulário: Versículo ---

document.getElementById('btn-add-verse').addEventListener('click', () => {
  const ref = document.getElementById('verse-ref').value.trim();
  const texto = document.getElementById('verse-texto').value.trim();
  if (!ref || !texto) return;

  adicionarSlide({
    id: uid(),
    type: 'verse',
    title: ref,
    text: texto,
    reference: ref,
    note: '',
    backgroundImage: fundoSelecionado ? fundoSelecionado.fullSize : null,
  });

  if (document.getElementById('verse-salvar-biblioteca').checked) {
    salvarNaBiblioteca({ type: 'verse', title: ref, reference: ref, text: texto });
  }

  document.getElementById('verse-ref').value = '';
  document.getElementById('verse-texto').value = '';
  document.getElementById('verse-salvar-biblioteca').checked = false;
  limparFundoSelecionado();
});

// --- Formulário: Tópico ---

document.getElementById('btn-add-topic').addEventListener('click', () => {
  const titulo = document.getElementById('topic-titulo').value.trim() || 'Tópico';
  const texto = document.getElementById('topic-texto').value.trim();
  if (!texto) return;

  adicionarSlide({
    id: uid(),
    type: 'topic',
    title: titulo,
    text: texto,
    note: '',
    backgroundImage: fundoSelecionado ? fundoSelecionado.fullSize : null,
  });

  document.getElementById('topic-titulo').value = '';
  document.getElementById('topic-texto').value = '';
  limparFundoSelecionado();
});

// --- Formulário: Aviso ---

document.getElementById('btn-add-notice').addEventListener('click', () => {
  const texto = document.getElementById('notice-texto').value.trim();
  if (!texto) return;

  adicionarSlide({
    id: uid(),
    type: 'notice',
    title: 'Aviso',
    text: texto,
    note: '',
    backgroundImage: fundoSelecionado ? fundoSelecionado.fullSize : null,
  });

  document.getElementById('notice-texto').value = '';
  limparFundoSelecionado();
});

// --- Biblioteca (conteúdo reaproveitável entre sessões) ---

async function carregarBiblioteca() {
  const res = await fetch('/api/library');
  const itens = await res.json();

  listaBibliotecaEl.innerHTML = '';
  if (itens.length === 0) {
    listaBibliotecaEl.innerHTML = '<li style="cursor:default">Nada salvo ainda.</li>';
    return;
  }

  itens.forEach((item) => {
    const li = document.createElement('li');
    const rotulo = item.type === 'song' ? `🎵 ${item.title}` : `📖 ${item.title}`;
    li.innerHTML = `<span>${escapeHtml(rotulo)}</span><button class="btn-excluir-lib" title="Remover da biblioteca">✕</button>`;

    li.querySelector('span').addEventListener('click', () => inserirDaBiblioteca(item));
    li.querySelector('.btn-excluir-lib').addEventListener('click', async (e) => {
      e.stopPropagation();
      await fetch(`/api/library/${item.id}`, { method: 'DELETE' });
      carregarBiblioteca();
    });

    listaBibliotecaEl.appendChild(li);
  });
}

function inserirDaBiblioteca(item) {
  if (item.type === 'song') {
    const blocos = item.rawText.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    blocos.forEach((bloco, i) => {
      adicionarSlide({ id: uid(), type: 'song', title: `Bloco ${i + 1}`, text: bloco, note: '', groupLabel: item.title });
    });
  } else {
    adicionarSlide({ id: uid(), type: 'verse', title: item.reference, text: item.text, reference: item.reference, note: '' });
  }
}

async function salvarNaBiblioteca(item) {
  await fetch('/api/library', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(item),
  });
  carregarBiblioteca();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

// --- Fundo de tela (busca num banco de imagens gratuito, via servidor) ---

const fundoBuscaEl = document.getElementById('fundo-busca');
const fundoResultadosEl = document.getElementById('fundo-resultados');
const fundoErroEl = document.getElementById('fundo-erro');
const fundoSelecionadoBoxEl = document.getElementById('fundo-selecionado-box');
const fundoSelecionadoImgEl = document.getElementById('fundo-selecionado-img');

document.getElementById('btn-buscar-fundo').addEventListener('click', buscarFundos);
fundoBuscaEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') buscarFundos();
});

async function buscarFundos() {
  const termo = fundoBuscaEl.value.trim();
  fundoErroEl.classList.add('oculto');
  fundoResultadosEl.innerHTML = '';
  if (!termo) return;

  const res = await fetch(`/api/backgrounds/search?q=${encodeURIComponent(termo)}`);
  if (!res.ok) {
    const erro = await res.json().catch(() => ({}));
    fundoErroEl.textContent = erro.error || 'Não foi possível buscar imagens agora.';
    fundoErroEl.classList.remove('oculto');
    return;
  }

  const resultados = await res.json();
  if (resultados.length === 0) {
    fundoErroEl.textContent = 'Nenhuma imagem encontrada para essa busca.';
    fundoErroEl.classList.remove('oculto');
    return;
  }

  resultados.forEach((foto) => {
    const img = document.createElement('img');
    img.src = foto.thumbnail;
    img.title = `Foto de ${foto.photographer} (Pexels)`;
    img.addEventListener('click', () => selecionarFundo(foto));
    fundoResultadosEl.appendChild(img);
  });
}

function selecionarFundo(foto) {
  fundoSelecionado = foto;
  fundoSelecionadoImgEl.src = foto.thumbnail;
  fundoSelecionadoBoxEl.classList.remove('oculto');
}

function limparFundoSelecionado() {
  fundoSelecionado = null;
  fundoSelecionadoBoxEl.classList.add('oculto');
  fundoResultadosEl.innerHTML = '';
  fundoBuscaEl.value = '';
}

document.getElementById('btn-remover-fundo').addEventListener('click', limparFundoSelecionado);

mostrarLista();
