// Estado AO VIVO da apresentação: qual sessão está no ar, em qual slide,
// e se a projeção está em branco. É a única coisa sincronizada via
// WebSocket — dados de sessões/biblioteca são gerenciados por HTTP (store.js)
// porque não precisam de tempo real, só de CRUD.
const { getSession } = require('./store');

let live = {
  session: null, // snapshot completo da sessão ao vivo (cópia — editar nota aqui não reescreve o arquivo a cada tecla)
  currentIndex: 0,
  blank: false,
};

function getLiveState() {
  return live;
}

function loadSession(id) {
  const session = getSession(id);
  if (!session) return live;
  live = { session, currentIndex: 0, blank: false };
  return live;
}

function goToSlide(index) {
  if (!live.session) return live;
  if (index < 0 || index >= live.session.slides.length) return live;
  live = { ...live, currentIndex: index };
  return live;
}

function nextSlide() {
  return goToSlide(live.currentIndex + 1);
}

function prevSlide() {
  return goToSlide(live.currentIndex - 1);
}

function toggleBlank() {
  live = { ...live, blank: !live.blank };
  return live;
}

// Nota privada do apresentador para o slide atual (ou um índice específico).
// Só existe na cópia ao vivo — não é persistida no arquivo da sessão,
// pra não gerar escrita em disco a cada letra digitada durante o culto.
function updateNote(index, note) {
  if (!live.session || !live.session.slides[index]) return live;
  const slides = live.session.slides.slice();
  slides[index] = { ...slides[index], note };
  live = { ...live, session: { ...live.session, slides } };
  return live;
}

module.exports = {
  getLiveState,
  loadSession,
  goToSlide,
  nextSlide,
  prevSlide,
  toggleBlank,
  updateNote,
};
