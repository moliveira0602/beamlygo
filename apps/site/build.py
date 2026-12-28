#!/usr/bin/env python3
"""Gera index.html. Editar os conteúdos aqui e correr: python3 apps/site/build.py"""
from pathlib import Path

def li(items): return "".join(f"<li>{i}</li>" for i in items)

def btn(text, href, kind="light", extra=""):
    return f'<a class="btn {kind}" href="{href}" {extra}><i class="glow-spin" aria-hidden="true"></i><span>{text}</span></a>'

def rays(*n): return "".join(f'<i class="fx-layer ray r{i}" aria-hidden="true"></i>' for i in n)

def wave():
    # duas elevações de linhas finas, como um gráfico de atividade
    import math
    bars=[]
    for i in range(64):
        x=8+i*11
        h=14+105*math.exp(-((i-19)/11)**2)+185*math.exp(-((i-44)/12)**2)
        bars.append(f'<line x1="{x}" x2="{x}" y1="{290-h:.0f}" y2="290"/>')
    return f'<svg class="wave" viewBox="0 0 720 300" aria-hidden="true"><g class="bars">{"".join(bars)}</g><g class="marker"><line x1="448" x2="448" y1="24" y2="112"/><circle cx="448" cy="20" r="9"/><circle class="dot" cx="448" cy="20" r="3.5"/></g></svg>'

def orbit():
    names=["Projetor","Palco","Tablet","Telemóvel","Pastor","Músicos","Relógio","Bíblia"]
    ico=["projecao","palco","tablet","remoto","pastor","musica","relogio","biblia"]
    nodes="".join(f'<span class="orbit-node" style="--a:{k*45}deg" title="{n}"><span class="orbit-hit"><span class="orbit-float">{ic(d)}</span></span></span>' for k,(n,d) in enumerate(zip(names,ico)))
    return f'<div class="fx orbit" aria-hidden="true"><i class="orbit-glow-top"></i><i class="orbit-beam"></i><i class="orbit-wave"></i><i class="orbit-wave"></i><div class="orbit-stage"><div class="orbit-ring">{nodes}</div><button type="button" tabindex="-1" class="orbit-core"><i class="orbit-ping"></i><img src="assets/favicon.svg" alt=""></button></div></div>'


marquee = ["Prévia e ao vivo", "Bíblia offline", "Remote por QR", "Monitor de palco", "Biblioteca musical", "Fluxo do culto", "Ready Check", "Modo seguro", "Pesquisa rápida", "Cronómetros"]

groups = [
 ("Preparar", ["Cultos com slides de música, versículo, tópico e aviso", "Momentos do culto com responsável, duração e notas privadas", "Importar a programação de PDF, Word ou texto, com revisão antes de criar", "Louvores com secções, arranjos, tom, autores, direitos e CCLI", "Importação de louvores por ficheiros, pasta ou ZIP (OpenLyrics e texto)", "Favoritos, histórico de uso e deteção de duplicados", "Fundos em imagem ou vídeo: num slide, num momento ou no culto todo", "Fotos e vídeos de natureza da Pexels, com chave gratuita própria"]),
 ("Projetar", ["Prévia separada do que está no ar", "Transição suave, sem clarões", "Texto ajustado automaticamente ao ecrã", "Margem de segurança e padrão de teste", "Ecrã preto e limpar ecrã com uma tecla", "Versículo avulso por cima do culto", "Cronómetros e contagens decrescentes", "Logótipo da igreja quando não há nada no ar"]),
 ("Palco e equipa", ["Central de telas: o que cada monitor mostra", "Vistas para pastor, líder de louvor, músicos e apresentador", "Cifras só para quem toca, nunca na projeção", "Esboço da pregação na tela do pastor", "Mensagem silenciosa do operador para o palco", "Tablets e computadores emparelhados por QR", "Comando pelo telemóvel na mesma rede", "Modo Voluntário, só com o essencial"]),
 ("Segurança e confiança", ["Funciona sem internet", "Dados guardados no computador da igreja", "Ready Check antes de começar", "Modo seguro: nada se apaga com conteúdo no ar", "Recuperação assistida depois de uma falha", "Pesquisa rápida que nunca envia nada ao ar", "Atalhos de teclado personalizáveis", "Português (PT e BR), inglês e espanhol"]),
]

faq = [
 ("Precisa de internet?", "Não. A projeção, a biblioteca, a Bíblia e os ficheiros ficam no computador. A internet só serve para descarregar fundos da Pexels, se quiser usá-los."),
 ("Em que computadores funciona?", "Em macOS com Apple Silicon e em Windows 10 ou 11 de 64 bits. Antes do primeiro culto, experimente no computador e no projetor que vai usar."),
 ("Que Bíblias vêm incluídas?", "Almeida 1911 (domínio público) e Bíblia Livre (CC BY 4.0: Diego Santos, Mario Sérgio e Marco Teles). Também pode importar uma tradução em formato SQLite do OpenLP, se tiver os direitos de a usar."),
 ("Quanto custa?", "Estamos em fase de testes e não há preços nem pagamentos. Quem participa usa o Beamly sem custo."),
 ("Preciso de uma conta?", "Não. Descarrega, instala e pede a ativação na própria app, com o seu nome, a igreja, a cidade e um email. Enquanto espera, pode preparar cultos, letras e Bíblia; projetar fica disponível quando aceitarmos o pedido. Só precisa de internet até a ativação chegar: depois, o Beamly funciona sem ela."),
 ("Traz letras de músicas?", "Não. Escreve, cola ou importa os louvores que a sua igreja tem direito a usar."),
 ("O telemóvel pode estragar o culto?", "O comando remoto está desligado por omissão, exige emparelhamento, pode ser revogado a qualquer momento e nunca edita conteúdos. Deve ser usado numa rede de confiança."),
]

roles = [
 ("Pastor", "Vê o momento, o tempo restante, as notas e o esboço da pregação, sem nada disso chegar à congregação."),
 ("Líder de louvor", "Letra atual e a próxima, com o momento e a nota de palco."),
 ("Músicos", "Letra grande com as cifras por cima e sem distrações."),
 ("Voluntário", "Um botão grande para avançar e a certeza do que vem a seguir."),
]

import sys
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from icons import ic

def mitem(items):
    nomes = ["projecao","biblia","remoto","palco","musica","fluxo","verificar","escudo","pesquisa","relogio"]
    return "".join(f"<li>{ic(n)}{t}</li>" for n, t in zip(nomes, items))

def preloader():
    # o logótipo do kit, separado em faixas e nome, para o nome se poder esconder atrás das faixas
    import re
    svg = Path(__file__).with_name("assets").joinpath("logo.svg").read_text()
    faixas = re.findall(r'<path fill="#[0-9A-F]+" d="[^"]+"/>', svg)
    nome = re.search(r'<g transform="translate\(370 67\)">(.*?)</g>', svg).group(1)
    return (f'<div class="preloader" aria-hidden="true"><svg viewBox="0 0 1260 365"><defs><clipPath id="pl-corte"><rect x="297" y="0" width="963" height="365"/></clipPath></defs>'
            f'<g class="pl-cresce"><g class="pl-logo"><g clip-path="url(#pl-corte)"><g class="pl-nome"><g transform="translate(370 67)">{nome}</g></g></g>'
            f'<g transform="translate(24 22) scale(.93)"><g class="pl-cima">{faixas[0]}</g><g class="pl-baixo">{faixas[1]}</g></g></g></g></svg></div>')

html = f"""<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Beamly | Software para igrejas. Servindo quem serve.</title>
<meta name="description" content="Software de apresentação para igrejas: projete letras e Bíblia, acompanhe o palco e conduza o culto pelo telemóvel, sem internet.">
<link rel="canonical" href="https://beamly.live/">
<meta property="og:type" content="website">
<meta property="og:url" content="https://beamly.live/">
<meta property="og:image" content="https://beamly.live/assets/og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Beamly, software de apresentação para igrejas, com o comando pelo telemóvel">
<meta property="og:locale" content="pt_PT">
<meta property="og:site_name" content="Beamly">
<meta property="og:title" content="Beamly | Software de apresentação para igrejas">
<meta property="og:description" content="Letras, Bíblia, ecrãs de palco e comando pelo telemóvel, a funcionar sem internet.">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{{"@context":"https://schema.org","@type":"SoftwareApplication","name":"Beamly","url":"https://beamly.live/","image":"https://beamly.live/assets/og.jpg","applicationCategory":"MultimediaApplication","operatingSystem":"macOS","softwareVersion":"0.17.5","inLanguage":"pt-PT","description":"Software de apresentação para igrejas: letras, Bíblia, ecrãs de palco e comando pelo telemóvel, a funcionar sem internet."}}</script>
<meta name="theme-color" content="#070B0A">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
<link rel="stylesheet" href="assets/vendor/lenis.css">
<link rel="stylesheet" href="styles.css">
<script src="assets/vendor/gsap.min.js" defer></script>
<script src="assets/vendor/ScrollTrigger.min.js" defer></script>
<script src="assets/vendor/SplitText.min.js" defer></script>
<script src="assets/vendor/lenis.min.js" defer></script>
<script src="assets/vendor/motion.min.js" defer></script>
<script src="main.js" defer></script>
</head>
<body>
{preloader()}
<i class="progresso" aria-hidden="true"></i>
<a class="skip" href="#conteudo">Saltar para o conteúdo</a>
<header class="nav">
  <a href="#topo" class="logo"><img src="assets/logo.svg" alt="Beamly" width="104" height="28"></a>
  <nav aria-label="Principal" id="menu"><a href="#telemovel">Telemóvel</a><a href="#funcionalidades">Funcionalidades</a><a href="#ecras">Ecrãs</a><a href="#tudo">Tudo incluído</a><a href="#perguntas">Perguntas</a><a href="entrar.html" class="entrar-menu">Entrar</a></nav>
  <div class="acoes"><a class="entrar" href="entrar.html"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0"/></svg>Entrar</a>{btn("Descarregar", "#descarregar", "verde small")}</div>
  <button type="button" class="menu" aria-controls="menu" aria-expanded="false" aria-label="Menu"><i></i><i></i><i></i></button>
</header>
<main id="conteudo">

<section class="hero" id="topo">
  <i class="dots left" aria-hidden="true"></i><i class="dots right" aria-hidden="true"></i>
  <p class="badge" data-reveal-load="fade"><i></i>Servindo quem serve.</p>
  <h1 class="rotativo"><span class="frase"><span class="g1">Cuide da adoração.</span><br><span class="g3">O Beamly cuida do ecrã.</span></span></h1>
  <p class="lead" data-reveal-load="fade">Software de apresentação para igrejas. Projete letras e Bíblia, acompanhe o palco e conduza o culto pelo telemóvel, tudo sem internet.</p>
  <p class="actions" data-reveal-load="fade">{btn("Descarregar o Beamly", "#descarregar")}{btn("Ver funcionalidades", "#funcionalidades", "dark")}</p>
  <ul class="trust" data-reveal-load="fade"><li class="destaque"><a href="#telemovel">{ic("remoto")}Comando pelo telemóvel</a></li><li>{ic("offline")}Funciona sem internet</li><li>{ic("biblia")}Bíblia incluída</li><li>{ic("dados")}Dados no computador da igreja</li></ul>
  <figure class="hero-shot sky" data-reveal-load="image"><div class="device"><img fetchpriority="high" src="assets/studio.webp" width="1440" height="900" alt="Studio do Beamly: lista de slides, prévia e o que está ao vivo"></div><i class="bottom-blur" aria-hidden="true"></i></figure>
</section>

<section class="block remoto" id="telemovel">
  <div class="rm-txt">
    <p class="eyebrow" data-reveal="fade">{ic("remoto")}Beamly Remote</p>
    <h2 data-reveal="text">Conduza o culto pelo telemóvel</h2>
    <p class="rm-lead" data-reveal="fade">Avance a letra do altar, do fundo da sala ou do meio da equipa. Leia o QR e o telemóvel passa a comandar o que está no ecrã, sem instalar nada.</p>
    <ul class="rm-list" data-reveal="group">
      <li>{ic("projecao")}<div><b>Seguinte, anterior, preto e enviar</b><span>Botões grandes ou deslizar o dedo.</span></div></li>
      <li>{ic("fluxo")}<div><b>A ordem do culto na mão</b><span>Um toque prepara na prévia, dois toques mostram.</span></div></li>
      <li>{ic("relogio")}<div><b>Cronómetros</b><span>Iniciar e pausar a partir do telemóvel.</span></div></li>
      <li>{ic("escudo")}<div><b>Sob o seu controlo</b><span>Vem desligado, revoga-se num clique e nunca edita conteúdos.</span></div></li>
    </ul>
    <p class="rm-note" data-reveal="fade">{ic("offline")}Funciona na rede Wi-Fi da igreja, sem internet. Não comanda à distância fora dessa rede.</p>
  </div>
  <div class="rm-fone" data-reveal="image">
    <i class="cta-beam rm-b1" aria-hidden="true"></i><i class="cta-beam rm-b2" aria-hidden="true"></i>
    <figure class="phone"><img loading="lazy" src="assets/remote.webp" width="390" height="844" alt="Beamly Remote no telemóvel: o que está no ar, a prévia e os botões Anterior, Seguinte, Preto e Enviar"></figure>
    <ol class="rm-passos"><li><b>1</b>Ligue o Remote no Beamly</li><li><b>2</b>Leia o QR com a câmara</li><li><b>3</b>Conduza o culto</li></ol>
  </div>
</section>

<section class="block" id="funcionalidades">
  <h2 data-reveal="text">Poderoso no domingo,<br>simples de usar</h2>
  <p class="sub" data-reveal="fade">Preparar é livre. Ir para o ar é sempre um gesto deliberado.</p>
  <div class="bento4" data-reveal="group">
    <article class="bx b7 b-sense"><header class="bh"><h3 class="with-ic">{ic("biblia")}Bíblia e Beamly Sense</h3><p>Escreva ou cole o que foi dito. O Sense propõe a passagem e quem a projeta é você.</p></header>
      <div class="stagewrap sky" aria-hidden="true"><div class="win" data-pop>
        <div class="q">{ic("pesquisa")}<span>abram no salmo vinte e três</span><i class="caret"></i></div>
        <div class="res"><div><b>Salmos 23:1</b><span class="conf">confiança alta</span></div><p>O Senhor é o meu pastor, nada me faltará.</p><small>Almeida 1911</small></div>
        <div class="act"><span>Só sugere: nada vai ao ar sozinho</span><kbd>Enter</kbd></div>
      </div></div></article>
    <article class="bx b5 b-song"><header class="bh"><h3 class="with-ic">{ic("musica")}Biblioteca musical</h3><p>Versos, refrões, arranjos e cifras pela ordem em que a sua igreja canta.</p></header>
      <div class="sheet" aria-hidden="true">
        <div class="st"><b>Manhã de Graça</b><span class="tom">Tom G</span></div>
        <ol class="arr"><li data-pop>Verso 1</li><li class="on" data-pop>Refrão</li><li data-pop>Verso 2</li><li data-pop>Refrão</li><li data-pop>Ponte</li></ol>
        <p class="lyr"><span><em>G</em>Manhã de </span><span><em>D</em>graça sobre nós</span></p>
        <p class="lyr"><span><em>Em</em>a tua luz </span><span><em>C</em>nos faz cantar</span></p>
        <p class="lyr"><span><em>G</em>Tu és fiel, </span><span><em>D</em>tu és fiel</span></p>
        <p class="lyr"><span><em>C</em>em cada </span><span><em>G</em>amanhecer</span></p>
      </div></article>
    <article class="bx b5 b-imp"><header class="bh"><h3 class="with-ic">{ic("preparar")}Importar programação</h3><p>Do documento ao culto montado, com momentos, louvores e referências.</p></header>
      <div class="imp" aria-hidden="true">
        <div class="doc"><span>programacao.pdf</span><i></i><i></i><i></i><i></i><i></i></div>
        <ul><li data-pop>{ic("verificar")}<b>Boas-vindas</b><span>5 min</span></li><li data-pop>{ic("verificar")}<b>Louvor</b><span>20 min</span></li><li data-pop>{ic("verificar")}<b>Pregação</b><span>40 min</span></li><li data-pop>{ic("verificar")}<b>Avisos</b><span>10 min</span></li></ul>
        <p class="formats">PDF · Word · Texto, com revisão antes de criar</p>
      </div></article>
    <article class="bx b7 b-flow"><header class="bh"><h3 class="with-ic">{ic("relogio")}Beamly Flow e cronómetros</h3><p>Os momentos do culto, a duração prevista e o tempo restante no palco.</p></header>
      <div class="flowx" aria-hidden="true">
        <div class="clock"><small>Louvor · tempo restante</small><b>12:40</b><span>a seguir: Pregação</span></div>
        <div class="tl"><div style="--f:5" class="done"><i></i><span>Boas-vindas</span><small>5 min</small></div><div style="--f:20" class="now"><i></i><span>Louvor</span><small>20 min</small></div><div style="--f:40"><i></i><span>Pregação</span><small>40 min</small></div><div style="--f:10"><i></i><span>Avisos</span><small>10 min</small></div></div>
      </div></article>
  </div>
</section>

<section class="block" id="ecras">
  <h2 data-reveal="text">Cada ecrã mostra<br>o que cada pessoa precisa</h2>
  <p class="sub" data-reveal="fade">O computador da igreja é o centro. Projetor, monitores de palco, tablets e telemóveis acompanham o que está no ar, pela rede local.</p>
  <figure class="window" data-reveal="image"><div class="bar" aria-hidden="true"><i></i><i></i><i></i><span>Beamly · Central</span></div><img loading="lazy" src="assets/central.webp" width="1440" height="900" alt="Central de telas, com a miniatura do que cada monitor mostra"></figure>
  <div class="trio">
    <article class="fx-card">{orbit()}<h3>Central de telas</h3><p>Escolha por monitor: público, pastor, músicos, relógio ou desligada.</p></article>
    <article class="fx-card"><div class="fx team" aria-hidden="true">{rays(1,2,3)}<div class="team-row tr-1"><span><b>Pastor</b>Esboço e tempo</span><i>{ic("pastor")}</i></div><div class="team-row tr-2"><span><b>Líder de louvor</b>Letra atual e próxima</span><i>{ic("lider")}</i></div><div class="team-row tr-3"><span><b>Músicos</b>Cifras por cima</span><i>{ic("musica")}</i></div></div><h3>Monitor de palco</h3><p>Cada pessoa vê a sua vista, numa janela ou num tablet por QR.</p></article>
    <article class="fx-card"><div class="fx proc" aria-hidden="true">{rays(1,2,3)}<div class="proc-step"><i class="proc-glow"></i><span class="step-ic">{ic("projecao")}</span><b>Preparar na prévia</b></div><div class="proc-step"><i class="proc-glow"></i><span class="step-ic">{ic("verificar")}</span><b>Ready Check<small>Fundos, disco e projetor</small></b></div><div class="proc-step"><i class="proc-glow"></i><span class="step-ic">{ic("palco")}</span><b>No ar</b></div><i class="proc-bracket b1"></i><i class="proc-bracket b2"></i></div><h3>Do ensaio ao ar</h3><p>Preveja, confirme e mostre. Sem surpresas à frente da congregação.</p></article>
  </div>
</section>

<section class="block">
  <h2 data-reveal="text">Simples para o voluntário,<br>completo para o operador</h2>
  <div class="modes" id="modos" data-reveal="group">
    <aside class="foto-operador"><div><span class="avatars" aria-hidden="true"><i>{ic("pastor")}</i><i>{ic("lider")}</i><i>{ic("musica")}</i><i>{ic("voluntario")}</i></span>Tecnologia criada para servir quem serve.</div></aside>
    <div class="plans">
      <article><header><span>Modo Voluntário</span><em>Essencial</em></header><p class="big">Um botão <small>/ para avançar</small></p><ul class="radios">{li(["Programação e o que está no ecrã","A seguir sempre visível","Ecrã preto sempre à mão","Sem editar nem apagar"])}</ul><p class="divider">Durante o culto</p><p class="check">{ic("verificar")} Nada se apaga com conteúdo no ar</p></article>
      <article><header><span>Modo Operador</span><em class="pill">Completo</em></header><p class="big">Tudo <small>/ para preparar</small></p><ul class="radios">{li(["Editor, biblioteca, Bíblia e multimédia","Momentos, cronómetros e mensagens de palco","Central de telas e dispositivos","Atalhos de teclado à sua maneira"])}</ul><p class="divider">Antes e durante</p><p class="check">{ic("verificar")} Sem custo durante os testes</p></article>
    </div>
  </div>
</section>

<section class="block" id="tudo">
  <h2 data-reveal="text">Tudo o que o Beamly faz</h2>
  <p class="sub" data-reveal="fade">Versão 0.17.5, em testes.</p>
  <div class="all" data-reveal="group">{"".join(f'<div><h3><button type="button" class="with-ic ac">{ic(g)}{t}</button></h3><ul class="ticks">{li(i)}</ul></div>' for g,(t,i) in zip(["preparar","projecao","palco","escudo"],groups))}</div>
</section>

<section class="block baixar" id="descarregar">
  <h2 data-reveal="text">Descarregar o Beamly</h2>
  <p class="sub" data-reveal="fade">Versão 0.17.5, em testes e sem custo. Instale no computador que usa no culto.</p>
  <div class="dl-grelha" data-reveal="group">
    <div class="dl"><h3>{ic("janela")}Windows</h3><p>Windows 10 ou 11, 64 bits. Experimente antes de um culto.</p>{btn("Descarregar para Windows", "download.php?os=windows", extra="download")}<small class="dl-versao">Versão 0.17.5</small>
      <details><summary>O Windows mostra um aviso?</summary><p>O instalador ainda não tem assinatura digital, por isso o Windows pode dizer que não reconhece a aplicação. Se o descarregou de beamly.live, escolha <b>Mais informações</b> e depois <b>Executar mesmo assim</b>.</p><p><b>Aparece “O Controlo Inteligente de Aplicações bloqueou uma aplicação”?</b> Este aviso do Windows 11 não deixa abrir só o Beamly: para instalar, tem de desativar essa proteção.</p><p>Abra <b>Segurança do Windows</b>, <b>Controlo de aplicações e browser</b>, <b>Definições do Controlo Inteligente de Aplicações</b>, escolha <b>Desativado</b> e volte a abrir o instalador.</p><p>Com ela desativada, o computador fica menos protegido contra aplicações desconhecidas. Se a voltar a ativar, o Beamly pode ser bloqueado. Em versões antigas do Windows 11, só se volta a ativar reinstalando o Windows. Se o computador não for seu ou tiver dúvidas, fale connosco antes: ola@beamly.live</p></details></div>
    <div class="dl"><h3>{ic("computador")}Mac</h3><p>macOS com Apple Silicon (M1 ou mais recente).</p>{btn("Descarregar para Mac", "download.php?os=mac", extra="download")}<small class="dl-versao">Versão 0.17.5</small>
      <details><summary>O Mac não deixa abrir?</summary><p>A aplicação ainda não tem assinatura da Apple. Arraste-a para Aplicações, tente abri-la uma vez e depois vá a <b>Definições do Sistema</b>, <b>Privacidade e segurança</b>, e escolha <b>Abrir mesmo assim</b>.</p></details></div>
  </div>
  <ol class="steps dl-passos" data-reveal="group"><li><b>1</b><span>Instale e abra o Beamly</span></li><li><b>2</b><span>Peça a ativação na própria app</span></li><li><b>3</b><span>Prepare o culto enquanto respondemos</span></li><li><b>4</b><span>Pedido aceite, já pode projetar</span></li></ol>
</section>

<section class="faq block sky" id="perguntas">
  <div class="panel"><h2 data-reveal="text">Perguntas frequentes</h2><div data-reveal="group">
  {"".join(f'<details><summary><span class="q-icon" aria-hidden="true"><i class="glow-spin"></i><b>{ic("pergunta")}</b></span><span class="q-title"><i class="glow-spin" aria-hidden="true"></i><span>{q}</span></span></summary><div class="ans"><p>{a}</p></div></details>' for q,a in faq)}
  </div></div>
</section>

<section class="cta block" id="participar">
  <i class="cta-beam b-um" aria-hidden="true"></i><i class="cta-beam b-dois" aria-hidden="true"></i>
  <div class="cta-txt">
    <p class="status-pill" data-reveal="fade"><i></i>Fase de testes · sem custo</p>
    <h2 data-reveal="text">Quer testar o Beamly na sua igreja?</h2>
    <p class="cta-lead" data-reveal="fade">Procuramos equipas que o usem em cultos reais e nos digam o que falta.</p>
    <ol class="steps" data-reveal="group"><li><b>1</b><span>Descarregue e peça a ativação</span></li><li><b>2</b><span>Use-o num culto</span></li><li><b>3</b><span>Diga-nos o que falta</span></li></ol>
    <p class="actions" data-reveal="fade">{btn("Descarregar", "#descarregar")}{btn("Falar connosco", "#participar", "dark", "data-form")}</p>
    <p class="cta-mail" data-reveal="fade">Ou escreva para <a href="mailto:ola@beamly.live">ola@beamly.live</a>, com o nome da igreja e a cidade. <a href="privacidade.html">Como usamos os seus dados</a>.</p>
  </div>
  <div class="cta-app" data-reveal="image" aria-hidden="true"><img loading="lazy" src="assets/studio.webp" width="1440" height="900" alt=""><span class="chip c1">{ic("projecao")}No ar</span><span class="chip c2">{ic("offline")}Sem internet</span></div>
</section>
</main>

<footer>
  <div class="foot">
    <div class="foot-top" data-reveal="group">
      <div class="brand"><img src="assets/logo.svg" alt="Beamly" width="132" height="36"><p><b>Servindo quem serve.</b>Software de apresentação para igrejas: letras, Bíblia, palco e comando remoto no computador da igreja.</p>{btn("Descarregar", "#descarregar")}</div>
      <nav aria-label="Produto"><h2>Produto</h2><a href="#telemovel">Comando pelo telemóvel</a><a href="#funcionalidades">Funcionalidades</a><a href="#ecras">Central de telas</a><a href="#tudo">Tudo incluído</a><a href="#descarregar">Descarregar</a></nav>
      <nav aria-label="Para a equipa"><h2>Para a equipa</h2><a href="#modos">Voluntário e Operador</a><a href="#perguntas">Perguntas frequentes</a><a href="#participar" data-form>Falar connosco</a><a href="mailto:ola@beamly.live">ola@beamly.live</a></nav>
      <div><h2>Estado</h2><ul class="status"><li>{ic("versao")}Versão 0.17.5, em testes</li><li>{ic("computador")}macOS (Apple Silicon)</li><li>{ic("janela")}Windows 10 e 11</li><li>{ic("offline")}Funciona sem internet</li></ul></div>
    </div>
    <div class="foot-bottom"><div class="legal-group"><p>© 2026 Beamly. Todos os direitos reservados.</p><details class="credits"><summary>Créditos</summary><p>Bíblias incluídas: Almeida 1911 (domínio público) e Bíblia Livre (CC BY 4.0: Diego Santos, Mario Sérgio e Marco Teles). Fotografias: Pexels.</p></details><a href="privacidade.html">Privacidade</a></div><p class="gloria">Feito para a glória de Deus.</p></div>
  </div>
</footer>
<dialog class="pedido" id="pedido" aria-labelledby="pedido-titulo" data-lenis-prevent>
  <button type="button" class="fechar" aria-label="Fechar">&#215;</button>
  <div class="pd">
    <aside class="pd-lado">
      <img src="assets/logo.svg" alt="Beamly" width="104" height="28">
      <div>
        <h2 id="pedido-titulo">Falar connosco</h2>
        <p>Fase de testes, sem custo.</p>
        <ol><li><b>1</b>Conta-nos o que precisa</li><li><b>2</b>Respondemos por email</li><li><b>3</b>Usa o Beamly num culto</li></ol>
      </div>
    </aside>
    <div class="pd-corpo">
      <form action="contacto.php" method="post" novalidate>
        <div class="campos">
          <label class="todo">O seu nome<input name="nome" autocomplete="name" maxlength="80" required></label>
          <label class="todo">Email<input name="email" type="email" autocomplete="email" maxlength="120" placeholder="nome@exemplo.pt" required></label>
          <label>Igreja<input name="igreja" autocomplete="organization" maxlength="120" required></label>
          <label>Cidade<input name="cidade" autocomplete="address-level2" maxlength="80" required></label>
          <fieldset class="todo"><legend>Computador usado no culto</legend><div class="chips">{"".join(f'<label><input type="radio" name="computador" value="{v}"{c}><span>{t}</span></label>' for v,t,c in [("Mac com Apple Silicon","Mac (Apple)",""),("Mac com Intel","Mac (Intel)",""),("Windows","Windows",""),("Não sei","Não sei"," checked")])}</div></fieldset>
          <label class="todo"><span>O que gostaria de resolver? <em>(opcional)</em></span><textarea name="mensagem" rows="2" maxlength="1500"></textarea></label>
        </div>
        <div class="hp" aria-hidden="true"><label>Não preencha este campo<input name="hp_site" tabindex="-1" autocomplete="off"></label></div>
        <label class="consent"><input type="checkbox" name="consentimento" value="sim" required><span>Aceito que o Beamly use estes dados para me responder, como explica a <a href="privacidade.html" target="_blank">política de privacidade</a>.</span></label>
        <p class="erro" role="alert"></p>
        <button type="submit" class="enviar">Enviar pedido</button>
      </form>
      <div class="feito" hidden tabindex="-1"><span aria-hidden="true">{ic("verificar")}</span><h2>Pedido enviado</h2><p>Obrigado. Vamos responder para o email que indicou.</p><button type="button" class="enviar fechar-feito">Fechar</button></div>
    </div>
  </div>
</dialog>
<a class="subir" href="#topo" aria-label="Voltar ao topo">{ic("subir")}</a>
</body>
</html>
"""
Path(__file__).with_name("index.html").write_text(html)

# Painel: o mesmo ficheiro de configuração que a app usa (a chave publicável é pública).
import json
_cfg = json.loads((Path(__file__).parents[2] / "supabase" / "config.public.json").read_text())
_key = _cfg.get("publishableKey", "")
if _key and not _key.startswith("sb_publishable_"):
    raise SystemExit("config.public.json: use a chave publicável (sb_publishable_...). Nunca a chave secreta.")
Path(__file__).with_name("admin").joinpath("config.js").write_text(
    "window.BEAMLY_SUPABASE = " + json.dumps({k: _cfg.get(k, "") for k in ("url", "publishableKey")}) + ";\n")
# download.php lê os mesmos dois valores
Path(__file__).with_name("supabase.php").write_text(
    "<?php\nreturn " + "['url' => " + repr(_cfg.get("url", "")) + ", 'key' => " + repr(_key) + "];\n")

# Política de privacidade: página própria, sem animações.
def privacidade():
    return """<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Privacidade | Beamly</title>
<meta name="description" content="Que dados o site beamly.live e a app Beamly recolhem e o que fazemos com eles.">
<link rel="canonical" href="https://beamly.live/privacidade.html">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="styles.css">
</head>
<body>
<main class="politica">
<a href="./"><img src="assets/logo.svg" alt="Beamly: voltar ao início" width="132" height="36"></a>
<h1>Política de privacidade</h1>
<p class="data">Última atualização: 26 de dezembro de 2026</p>
<p>Esta política aplica-se ao site beamly.live, à app Beamly e aos emails enviados para o Beamly. O responsável pelos dados é Elpidio Marcos Oliveira. Para qualquer assunto sobre os seus dados, escreva para <a href="mailto:ola@beamly.live">ola@beamly.live</a>.</p>
<h2>O que o site recolhe</h2>
<p>O site não usa cookies, não tem estatísticas de visitas nem carrega conteúdos de terceiros. Só há contas para as igrejas convidadas e para a equipa do Beamly; quem entra fica com a sessão guardada no próprio navegador.</p>
<p>O formulário "Falar connosco" pede o nome, o email, a igreja, a cidade, o tipo de computador e, se quiser, uma mensagem. Esses dados são enviados por email para ola@beamly.live. Para travar abusos, o servidor guarda durante uma hora um código derivado do seu endereço IP.</p>
<p>Como em qualquer site, o servidor regista os pedidos que recebe (endereço IP, data e hora, página pedida e navegador), para funcionamento e segurança.</p>
<h2>Pedido de ativação</h2>
<p>Para projetar, a app Beamly precisa de ser ativada. O pedido envia o nome de quem o faz, a igreja, a cidade, o email, o telefone (se o indicar), a versão da app e o sistema operativo. Servem para decidirmos o pedido e entrarmos em contacto, e só a equipa do Beamly os vê. Ficam alojados na Supabase; recebemos também um aviso por email com o nome, a igreja e a cidade. Guardamo-los enquanto usar o Beamly, ou até 12 meses se o pedido for negado ou ficar sem resposta. Para travar abusos, o servidor guarda durante uma hora um código derivado do seu endereço IP.</p>
<p>Depois de ativada, a app confirma de tempos a tempos se o acesso continua autorizado, enviando apenas o identificador da instalação. Podemos bloquear o acesso, por exemplo em caso de uso indevido; o bloqueio tem efeito imediato, mesmo que esteja a projetar.</p>
<h2>O estado técnico da app</h2>
<p>Para avisar de versões novas, a app consulta o beamly.live de tempos a tempos. Não envia dados; como em qualquer pedido, o servidor regista o endereço IP, a data e a hora.</p>
<p>Fora do pedido de ativação, a app não envia dados sobre si ou o computador sem a sua autorização. Ao pedir a ativação, autoriza também o envio do estado técnico depois de o pedido ser aceite; pode desligá-lo a qualquer momento nas Configurações da app, sem perder a ativação. Com ele ligado, envia periodicamente um identificador da instalação, a versão, o sistema operativo, o idioma, o espaço livre em disco, avisos de funcionamento e a quantidade de cultos, músicas, ficheiros e ecrãs ligados. Vão também o nome da igreja, a cidade, o responsável e o email do perfil, se essa opção estiver ligada (fica ligada com a ativação). No primeiro envio, para travar abusos, o servidor guarda durante uma hora um código derivado do seu endereço IP. O conteúdo dos cultos, as letras e as notas nunca são enviados.</p>
<p>Estes dados servem para prestar apoio e corrigir falhas. Ficam alojados na Supabase. O histórico detalhado é guardado até 90 dias. Nas Configurações da app pode desligar o envio ou apagar o que enviou, incluindo os dados do pedido de ativação.</p>
<h2>Conta de cliente</h2>
<p>Se a sua igreja for convidada a ter conta, guardamos o email, o nome da igreja e do responsável, o plano e o registo dos downloads (que ficheiro e quando). Servem para dar acesso aos instaladores e apoio. A conta é apagada a pedido.</p>
<h2>Quando nos escreve ou envia o formulário</h2>
<p>Recebemos o seu endereço de email e o que decidir escrever, como o seu nome, o nome da igreja e a cidade. Usamos esses dados apenas para responder e para organizar os testes do Beamly, com base no seu pedido e no consentimento que dá ao enviá-lo. Saber que pertence a uma igreja pode revelar convicções religiosas: envie só o necessário.</p>
<p>Não vendemos nem cedemos estes dados, nem os usamos para publicidade. Ficam alojados no fornecedor do nosso servidor.</p>
<h2>Durante quanto tempo</h2>
<p>Guardamos os emails até 12 meses após o último contacto, ou até pedir que os apaguemos.</p>
<h2>Os seus direitos</h2>
<p>Pode pedir para ver, corrigir, apagar ou receber os seus dados, opor-se ao seu uso ou retirar o consentimento, escrevendo para <a href="mailto:ola@beamly.live">ola@beamly.live</a>. Pode também apresentar queixa à <a href="https://www.cnpd.pt/" rel="noopener">Comissão Nacional de Proteção de Dados</a> ou à autoridade do seu país.</p>
<p><a href="./">Voltar ao início</a></p>
</main>
</body>
</html>
"""


Path(__file__).with_name("privacidade.html").write_text(privacidade())
