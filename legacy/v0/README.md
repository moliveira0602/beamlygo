# Beamly

Controle remoto via celular para projeção de letras de louvor, versículos e avisos em cultos — uma alternativa simples e gratuita ao PowerPoint/ProPresenter para igrejas pequenas.

## Como funciona (3 papéis)

- **Projeção** (`/`): abra em tela cheia no notebook conectado ao datashow. Mostra só o conteúdo, com transição suave (fade) entre slides.
- **Preparação** (`/preparacao`): usado durante a semana ou minutos antes do culto para montar a "ordem do culto" — uma **sessão** com músicas (divididas em blocos), versículos, tópicos de pregação e avisos, na ordem desejada. Reordena por arrastar-e-soltar e salva com um nome pra reabrir depois.
- **Apresentador** (`/apresentador`): o celular de quem ministra (pastor, pregador, ministro de louvor). Escolhe a sessão pronta e controla tudo sozinho — preview do slide atual e do próximo, avançar/voltar (toque ou swipe), pular direto pra qualquer slide, "slide em branco" e uma anotação privada por slide que nunca aparece na projeção.

Projeção e Apresentador ficam sincronizados em tempo real via **WebSocket**. Preparação usa **HTTP comum** (CRUD de sessões), porque montar o conteúdo não precisa de tempo real — só o culto ao vivo precisa.

### Fundo de tela por IA/banco de imagens

Ao adicionar um slide no Painel de Preparação, dá pra buscar uma foto de fundo temática (ex: "montanha", "luz", "adoração") num banco de imagens gratuito ([Pexels](https://www.pexels.com/api/)) e escolher qual usar — ela aparece com uma camada escura por cima na Projeção, pra manter o texto legível. Veja "Configurando o fundo de tela" abaixo pra ativar.

## Stack

- **Backend**: Node.js + Express (API REST + arquivos estáticos) + `ws` (WebSocket para o estado ao vivo)
- **Frontend**: HTML/CSS/JS puro em cada tela (sem build step, sem framework) — mesma escolha do MVP: mais simples de rodar e depurar em rede local.
- **Persistência**: arquivos JSON em `data/` (`sessions.json`, `library.json`) — sem banco de dados real. Para o volume de uma igreja pequena (dezenas de sessões), JSON evita qualquer dependência nativa (ex: SQLite) e continua sendo fácil de inspecionar/editar manualmente se precisar.

## Instalação

Pré-requisito: Node.js 18+.

```bash
npm install
```

### Configurando o fundo de tela (opcional)

A busca de imagens de fundo usa a API gratuita do Pexels (sem cartão de crédito):

1. Crie uma conta e gere uma chave em <https://www.pexels.com/api/> (é imediato).
2. Copie `.env.example` para `.env` na raiz do projeto e cole sua chave:
   ```
   PEXELS_API_KEY=sua_chave_aqui
   ```
3. Reinicie o `npm start`. Sem essa chave, o resto do Beamly funciona normalmente — só a busca de fundo fica desativada (mostra um aviso pedindo pra configurar).

## Rodando localmente

```bash
npm start
```

O terminal mostra as URLs, incluindo o IP local da rede:

```
Beamly rodando na porta 3000
  Projeção (notebook/datashow): http://localhost:3000/
  Preparação - montar a sessão (antes do culto):
    http://192.168.0.10:3000/preparacao
  Apresentador - quem ministra controla sozinho:
    http://192.168.0.10:3000/apresentador
```

### Fluxo de uso

1. **Durante a semana (ou minutos antes)**: alguém abre `/preparacao` (pode ser no computador ou celular) e monta a sessão — adiciona músicas (cola a letra, ela é dividida automaticamente em blocos por linha em branco), versículos (referência + texto), tópicos e avisos, reordena arrastando e salva com um nome.
2. **No culto**: o notebook conectado ao datashow abre `/` em tela cheia (F11).
3. Quem vai ministrar abre `/apresentador` no próprio celular, escolhe a sessão na lista e a partir daí controla tudo sozinho:
   - **◀ / ▶** (ou arrastar o dedo pro lado na área de preview) avança/volta slide — já projeta na hora.
   - A tira de miniaturas embaixo permite pular direto pra qualquer slide (útil se precisar voltar a um ponto específico).
   - **⬛ Branco** deixa a projeção em preto sem perder a posição na sessão (útil durante oração, por exemplo).
   - O campo de anotação é só uma lembrança pessoal por slide — nunca é projetado.
   - "Trocar sessão" volta pra lista sem tirar nada da tela (só troca quando uma nova sessão é de fato escolhida).

## Testando a sincronização em tempo real

1. Monte uma sessão de teste em `/preparacao` com pelo menos 3-4 slides de tipos diferentes.
2. Abra `/` em uma aba (simulando a projeção) e `/apresentador` em outra aba/dispositivo.
3. No apresentador, escolha a sessão e clique "Próximo" — a projeção deve trocar de slide com um fade suave, **instantaneamente**, sem F5.
4. Clique numa miniatura no meio da tira — a projeção deve pular direto pra aquele slide.
5. Clique em "⬛ Branco" — a projeção deve ficar preta; clique de novo e ela volta pro slide onde estava.
6. Abra `/apresentador` numa segunda aba/dispositivo — os dois devem mostrar o mesmo slide "no ar agora", confirmando que múltiplos aparelhos controlando ficam sincronizados.

## Estrutura de dados

```js
// Slide — uma "tela" de conteúdo
{
  id, type: "song" | "verse" | "topic" | "notice",
  title,            // rótulo curto (miniatura)
  text,             // texto grande projetado
  reference,        // só em "verse", ex: "João 3:16"
  note,             // anotação privada — nunca projetada
  groupLabel,       // agrupa os blocos da mesma música na tela de preparo
  backgroundImage,  // URL da foto de fundo escolhida no banco de imagens, ou null
}

// Session — a "ordem do culto"
{ id, name, createdAt, updatedAt, slides: [Slide, ...] }

// Estado ao vivo (sincronizado via WebSocket)
{ session: Session | null, currentIndex, blank }
```

## Estrutura do projeto

```
beamly/
├── server/
│   ├── index.js        # Express (API REST + estático) + WebSocket (estado ao vivo)
│   ├── store.js         # Persistência em JSON (sessões e biblioteca)
│   ├── live.js           # Estado ao vivo em memória (sessão atual, slide atual, branco, notas)
│   ├── backgrounds.js     # Busca de fotos de fundo na API do Pexels
│   └── env.js              # Carregador mínimo de .env (sem dependência externa)
├── public/
│   ├── projecao.html/css/js       # Tela de projeção (notebook/datashow) — com fade e fundo entre slides
│   ├── apresentador.html/css/js   # Painel do Apresentador (celular de quem ministra)
│   ├── preparacao.html/css/js     # Painel de Preparação (montar a sessão, escolher fundo)
│   └── ws-client.js               # Cliente WebSocket compartilhado (com reconexão automática)
├── data/               # sessions.json / library.json (gerados automaticamente, fora do git)
├── .env                # PEXELS_API_KEY (opcional, fora do git — veja .env.example)
├── package.json
└── README.md
```

## API REST (usada pelo Painel de Preparação)

| Método | Rota                  | Descrição                          |
|--------|-----------------------|-------------------------------------|
| GET    | `/api/sessions`        | Lista sessões salvas (resumo)       |
| POST   | `/api/sessions`        | Cria uma sessão nova                |
| GET    | `/api/sessions/:id`    | Detalhe completo de uma sessão      |
| PUT    | `/api/sessions/:id`    | Atualiza nome/slides de uma sessão  |
| DELETE | `/api/sessions/:id`    | Exclui uma sessão                   |
| GET    | `/api/library`         | Lista itens salvos pra reaproveitar |
| POST   | `/api/library`         | Salva música/versículo na biblioteca|
| DELETE | `/api/library/:id`     | Remove item da biblioteca           |
| GET    | `/api/backgrounds/search?q=termo` | Busca fotos de fundo no Pexels pelo termo |

## Mensagens WebSocket (sincronização ao vivo)

Cliente → servidor: `load_session { id }`, `next`, `prev`, `go_to_slide { index }`, `toggle_blank`, `update_note { index, note }`.

Servidor → todos os clientes: `state { session, currentIndex, blank }` — enviado ao conectar e após cada ação, sempre com o estado completo (não deltas), o que mantém o cliente simples: ele só precisa re-renderizar a partir do estado recebido.

> Nota: a anotação privada (`note`) só existe na cópia ao vivo da sessão em memória — não é regravada no arquivo a cada tecla digitada, para não gerar escrita em disco constante durante o culto. Se quiser que as anotações sejam salvas permanentemente junto da sessão, é só avisar — a mudança é pequena (persistir também no `update_note`).

## Próximos passos possíveis

- Persistir a anotação privada de volta na sessão salva (hoje só vive na sessão ao vivo em memória)
- Duplicar sessão (reaproveitar uma sessão de um culto anterior como ponto de partida)
- Customização visual (cor de fundo, fonte, imagem de fundo) na Projeção
- Suporte a mais de uma projeção (ex: telas diferentes para plateia e palco)
