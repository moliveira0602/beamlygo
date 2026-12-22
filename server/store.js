// Persistência simples em arquivos JSON. Sem banco de dados: o volume de
// dados de uma igreja pequena (dezenas de sessões, algumas dezenas de itens
// de biblioteca) não justifica SQLite, e JSON puro evita qualquer dependência
// nativa/compilação no `npm install`.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');

function ensureFile(file) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, '[]', 'utf-8');
}

function readAll(file) {
  ensureFile(file);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    return [];
  }
}

function writeAll(file, items) {
  ensureFile(file);
  fs.writeFileSync(file, JSON.stringify(items, null, 2), 'utf-8');
}

// --- Sessões ---

function listSessions() {
  return readAll(SESSIONS_FILE)
    .map((s) => ({ id: s.id, name: s.name, updatedAt: s.updatedAt, slideCount: s.slides.length }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function getSession(id) {
  return readAll(SESSIONS_FILE).find((s) => s.id === id) || null;
}

function saveSession(session) {
  const sessions = readAll(SESSIONS_FILE);
  const now = new Date().toISOString();
  const idx = sessions.findIndex((s) => s.id === session.id);

  if (idx === -1) {
    const created = {
      id: session.id || crypto.randomUUID(),
      name: session.name || 'Sessão sem nome',
      slides: session.slides || [],
      createdAt: now,
      updatedAt: now,
    };
    sessions.push(created);
    writeAll(SESSIONS_FILE, sessions);
    return created;
  }

  const updated = {
    ...sessions[idx],
    name: session.name ?? sessions[idx].name,
    slides: session.slides ?? sessions[idx].slides,
    updatedAt: now,
  };
  sessions[idx] = updated;
  writeAll(SESSIONS_FILE, sessions);
  return updated;
}

function deleteSession(id) {
  const sessions = readAll(SESSIONS_FILE).filter((s) => s.id !== id);
  writeAll(SESSIONS_FILE, sessions);
}

// --- Biblioteca (músicas/versículos reaproveitáveis) ---

function listLibrary() {
  return readAll(LIBRARY_FILE);
}

function saveLibraryItem(item) {
  const items = readAll(LIBRARY_FILE);
  const created = { ...item, id: item.id || crypto.randomUUID() };
  items.push(created);
  writeAll(LIBRARY_FILE, items);
  return created;
}

function deleteLibraryItem(id) {
  const items = readAll(LIBRARY_FILE).filter((i) => i.id !== id);
  writeAll(LIBRARY_FILE, items);
}

module.exports = {
  listSessions,
  getSession,
  saveSession,
  deleteSession,
  listLibrary,
  saveLibraryItem,
  deleteLibraryItem,
};
