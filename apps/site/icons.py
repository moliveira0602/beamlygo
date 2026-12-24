"""Ícones próprios do Beamly. Grelha 24x24, traço 1.6, e a faixa inclinada do símbolo (queda de 0,4 por unidade)."""

def beam(x, y, w, h):
    """Faixa do símbolo: paralelogramo de cantos redondos que sobe da esquerda para a direita."""
    d = round(w * .4, 2)
    return f'<path class="b" d="M{x} {round(y+d,2)}L{x+w} {y}v{h}L{x} {round(y+d+h,2)}Z"/>'

def P(d): return f'<path d="{d}"/>'
def R(x, y, w, h, r): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"/>'
def C(x, y, r): return f'<circle cx="{x}" cy="{y}" r="{r}"/>'

ICONS = {
    "projecao": R(2.5, 4, 19, 13, 3) + beam(6.5, 8, 11, 2.6) + P("M8.5 21h7M12 17v4"),
    "biblia": P("M12 7C9.5 4.8 6.3 4.5 3 5.3v13.2c3.3-.8 6.5-.5 9 1.7 2.5-2.2 5.7-2.5 9-1.7V5.3c-3.3-.8-6.5-.5-9 1.7Zm0 0v13") + beam(14.5, 9, 4.5, 1.8),
    "remoto": R(6, 2.5, 12, 19, 3.5) + beam(9, 8, 6, 2.4) + P("M10.5 18h3"),
    "palco": P("M3 4.5h18v10H3zM6 20.5l2.5-6M18 20.5l-2.5-6") + beam(7, 7.5, 10, 2.2),
    "musica": C(6.5, 18, 2.8) + C(17.5, 14, 2.8) + P("M9.3 18V8.5M20.3 14V4.5") + beam(9.3, 4.5, 11, 3),
    "fluxo": beam(3, 3.5, 11, 2.6) + beam(7, 9.5, 11, 2.6) + P("M10 20.5l11-4.4"),
    "verificar": C(12, 12, 9.2) + P("M7.8 12.4l2.9 2.9 5.6-6.2"),
    "escudo": P("M12 2.8 4.5 5.6v6.1c0 4.6 3 7.9 7.5 9.5 4.5-1.6 7.5-4.9 7.5-9.5V5.6Z") + beam(8, 9.2, 8, 2.6),
    "pesquisa": C(10.5, 10.5, 7) + P("M15.6 15.6 21 21") + beam(7.5, 9, 6, 1.9),
    "relogio": C(12, 13, 8.5) + P("M12 8.5V13l3.2 2M9.5 2.5h5"),
    "offline": P("M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.6a4 4 0 0 1-.5 7.9Z") + P("M4 3.5 20 21"),
    "dados": R(3, 4, 18, 16, 3.5) + P("M3 14h18M7 17h.01M10.5 17h.01") + beam(7, 7, 10, 2.2),
    "tablet": R(4.5, 2.5, 15, 19, 3) + beam(8, 8.5, 8, 2.6) + P("M11 18h2"),
    "pastor": C(12, 7, 3.8) + P("M4.5 21c.4-4.600 3.500-7 7.500-7s7.100 2.400 7.500 7") + beam(9.500, 17, 5, 1.8),
    "lider": R(9, 2.5, 6, 11, 3) + P("M5.5 11a6.500 6.500 0 0 0 13 0M12 17.500V21.500M8.500 21.500h7") + beam(9, 5.800, 6, 1.800),
    "voluntario": C(12, 12, 9.2) + beam(7, 9.6, 10, 2.8),
    "preparar": P("M6 3h8.500L19 7.500V21H6ZM14 3v5h5") + beam(9, 12, 7, 2.400),
    "versao": beam(3, 6, 18, 4) + beam(3, 12.500, 18, 4),
    "computador": R(4, 4.500, 16, 11, 2.500) + P("M2 19.500h20") + beam(8, 8.200, 8, 2),
    "janela": P("M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3z") + beam(13, 14, 8, 4),
    "subir": P("M12 20V5M6 11l6-6 6 6"),
    "pergunta": P("M8.500 8.500a3.600 3.600 0 1 1 5.200 3.200c-1.100.600-1.700 1.300-1.700 2.600") + P("M12 19h.01"),
}

def ic(name, cls=""):
    return f'<svg class="ic {cls}" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>'

if __name__ == "__main__":  # folha com todos os ícones, para rever
    from pathlib import Path
    cells = "".join(f'<figure>{ic(n)}<figcaption>{n}</figcaption></figure>' for n in ICONS)
    Path("/private/tmp/claude-501/s/928707579687/scratchpad/icones.html").write_text(
        '<style>body{background:#101614;color:#aaa;font:12px sans-serif;display:flex;flex-wrap:wrap;gap:20px;padding:20px}figure{margin:0;text-align:center;width:90px}.ic{width:72px;height:72px;fill:none;stroke:#F8F7F4;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.ic .b{fill:#399777;stroke:#399777;stroke-width:.8}</style>' + cells)
