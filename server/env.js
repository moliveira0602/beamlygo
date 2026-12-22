// Carregador mínimo de .env — evita adicionar a dependência "dotenv" só para
// ler algumas variáveis simples (chave da API do Pexels). Não sobrescreve
// variáveis já definidas no ambiente (ex: exportadas manualmente no shell).
const fs = require('fs');
const path = require('path');

function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;

  const linhas = fs.readFileSync(envPath, 'utf-8').split('\n');
  for (const linha of linhas) {
    const trimmed = linha.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const chave = trimmed.slice(0, idx).trim();
    const valor = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    if (!(chave in process.env)) process.env[chave] = valor;
  }
}

module.exports = { loadEnv };
