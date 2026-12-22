// Busca de imagens de fundo num banco de imagens público (Pexels), a partir
// de uma palavra-chave derivada do texto/música/versículo. A chave da API é
// gratuita (sem cartão de crédito) — ver README para como obter a sua.
const PEXELS_ENDPOINT = 'https://api.pexels.com/v1/search';

async function searchBackgrounds(query) {
  const apiKey = process.env.PEXELS_API_KEY;
  if (!apiKey) {
    const erro = new Error(
      'PEXELS_API_KEY não configurada. Crie uma chave grátis em https://www.pexels.com/api/ ' +
        'e coloque em um arquivo .env na raiz do projeto (veja .env.example).'
    );
    erro.code = 'MISSING_API_KEY';
    throw erro;
  }

  const url = `${PEXELS_ENDPOINT}?query=${encodeURIComponent(query)}&per_page=8&orientation=landscape`;
  const res = await fetch(url, { headers: { Authorization: apiKey } });

  if (!res.ok) {
    const erro = new Error(`Pexels respondeu ${res.status}`);
    erro.code = 'PEXELS_ERROR';
    throw erro;
  }

  const data = await res.json();
  return (data.photos || []).map((foto) => ({
    id: foto.id,
    thumbnail: foto.src.medium,
    fullSize: foto.src.large2x,
    photographer: foto.photographer,
    photographerUrl: foto.photographer_url,
  }));
}

module.exports = { searchBackgrounds };
