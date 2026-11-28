"""tt.twinsanity.psm -> PNG (telas, galeria de extras, titulos). Conversor do projeto crash-twinsanity (skill 04).

Fontes:
- Leitura dos 334 .psm extraidos de CRASH.BD (SLUS-20909), 2026-11-21.
- Cada bloco de imagem usa o mesmo item de textura do .rm2 (ver twinsanity_rm2_to_web.py e
  especificacoes/tt.twinsanity.rm2.md): u32 tamanho, "00 00 CC BB", dimensoes, PSM, pacote GIF.

Estrutura (little-endian), detalhes em especificacoes/tt.twinsanity.psm.md:
  u32 id, depois repetido: u32 id_textura, u32 id_material, item de textura, material (nome
  "bosscomp_01".. e parametros), ate o fim. As 290 telas tem 8 (ou 7) blocos de 128x256 que
  formam 512x512 em 4 colunas. A imagem inteira fica guardada de cabeca para baixo (eixo V
  invertido): monta-se com os blocos 5-8 em cima e 1-4 embaixo e vira-se o resultado na vertical
  (equivale a blocos 1-4 em cima, cada um virado). Conferido com o texto de
  Language\\Legal\\American.psm, que so fica legivel assim.
  Telas com 7 blocos: falta um bloco (vazio); a posicao dele e escolhida pela menor diferenca nas
  emendas entre blocos vizinhos (heuristica; vai como aviso no resultado).
"""

from __future__ import annotations

if __package__ in (None, ""):  # roda direto: acha a raiz do CEW (pasta com converters/comum) ou usa CEW_RAIZ
    import os, pathlib, sys
    _raiz = os.environ.get("CEW_RAIZ") or next((str(p) for p in pathlib.Path(__file__).resolve().parents if (p / "converters" / "comum").is_dir()), None)
    if _raiz and _raiz not in sys.path:
        sys.path.insert(0, _raiz)

import importlib.util
from pathlib import Path

from converters.comum.binario import ErroFormato, LeitorBinario, exigir
from converters.comum.cli import Escritor, executar
from converters.comum.imagem import Imagem, png_bytes

INFO = {
    "arquivo": "projeto:conversores/tt/twinsanity_psm_to_png.py",
    "descricao": "Converte .psm do Crash Twinsanity (telas e imagens em blocos de textura do GS) em PNG.",
    "formatos_entrada": ["tt.twinsanity.psm"],
    "destino": "png",
    "versao": "1.0",
    "papel": "conversor",
}

MARCA = b"\x00\x00\xcc\xbb"
BLOCO_W, BLOCO_H, COLUNAS = 128, 256, 4


def _decodificador():
    arq = Path(__file__).resolve().parent / "twinsanity_rm2_to_web.py"
    spec = importlib.util.spec_from_file_location("tt_twinsanity_rm2_to_web", arq)
    exigir(spec is not None and spec.loader is not None, "decodificador de textura nao encontrado")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.decodificar_textura


def blocos(dados: bytes) -> list[bytes]:
    r = LeitorBinario(dados, "little")
    saida, k = [], 0
    while True:
        k = dados.find(MARCA, k)
        if k < 0:
            break
        ini = k - 4
        if ini >= 0:
            tam = r.u32_em(ini)
            if 0x60 <= tam and ini + 4 + tam <= len(dados):
                saida.append(dados[ini : ini + 4 + tam])
                k = ini + 4 + tam
                continue
        k += 4
    return saida


def _emendas(grade: list[Imagem | None]) -> int:
    """Diferenca nas bordas entre blocos vizinhos da imagem final (linhas de cima para baixo)."""
    custo = 0
    linhas = len(grade) // COLUNAS
    for li in range(linhas):
        for co in range(COLUNAS):
            a = grade[li * COLUNAS + co]
            if a is None:
                continue
            if co + 1 < COLUNAS and grade[li * COLUNAS + co + 1] is not None:
                b = grade[li * COLUNAS + co + 1]
                for y in range(0, BLOCO_H, 4):
                    pa, pb = a.pixel(BLOCO_W - 1, y), b.pixel(0, y)
                    custo += sum(abs(pa[i] - pb[i]) for i in range(3))
            if li + 1 < linhas and grade[(li + 1) * COLUNAS + co] is not None:
                b = grade[(li + 1) * COLUNAS + co]
                for x in range(0, BLOCO_W, 4):
                    pa, pb = a.pixel(x, BLOCO_H - 1), b.pixel(x, 0)
                    custo += sum(abs(pa[i] - pb[i]) for i in range(3))
    return custo


def montar_tela(imgs: list[Imagem]) -> tuple[Imagem, int | None]:
    """8 blocos (ou 7 + 1 vazio) -> 512x512, ja virada na vertical."""
    def grade_de(lista: list[Imagem | None]) -> list[Imagem | None]:
        return lista[COLUNAS:] + lista[:COLUNAS]  # antes da virada: blocos 5-8 em cima

    vazio = None
    if len(imgs) == 8:
        grade = grade_de(list(imgs))
    else:
        melhores = []
        for pos in range(8):
            lista: list[Imagem | None] = list(imgs[:pos]) + [None] + list(imgs[pos:])
            melhores.append((_emendas(grade_de(lista)), pos, lista))
        _, vazio, lista = min(melhores, key=lambda t: (t[0], t[1]))
        grade = grade_de(lista)
    W, H = BLOCO_W * COLUNAS, BLOCO_H * 2
    tela = Imagem(W, H, bytearray([0, 0, 0, 255] * (W * H)))
    for i, b in enumerate(grade):
        if b is None:
            continue
        ox, oy = (i % COLUNAS) * BLOCO_W, (i // COLUNAS) * BLOCO_H
        for y in range(BLOCO_H):
            o = ((oy + y) * W + ox) * 4
            tela.rgba[o : o + BLOCO_W * 4] = b.rgba[y * BLOCO_W * 4 : (y + 1) * BLOCO_W * 4]
    return virar_vertical(tela), vazio


def virar_vertical(img: Imagem) -> Imagem:
    passo = img.largura * 4
    linhas = [img.rgba[y * passo : (y + 1) * passo] for y in range(img.altura)]
    return Imagem(img.largura, img.altura, bytearray(b"".join(reversed(linhas))))


def converter(dados: bytes, esc: Escritor, opcoes: dict) -> dict:
    exigir(len(dados) >= 16, "psm curto demais")
    lista = blocos(dados)
    exigir(lista, "nenhum bloco de imagem (marca CC BB) no psm")
    decodificar = _decodificador()
    imgs: list[Imagem] = []
    for i, b in enumerate(lista):
        try:
            imgs.append(decodificar(b))
        except ErroFormato as e:
            raise ErroFormato(f"bloco {i}: {e}") from e
    tela_ok = len(imgs) in (7, 8) and all(m.largura == BLOCO_W and m.altura == BLOCO_H for m in imgs)
    if tela_ok:
        tela, vazio = montar_tela(imgs)
        if vazio is not None:
            esc.avisar(f"7 blocos: posicao vazia escolhida pelas emendas = {vazio + 1} (heuristica)")
        esc.gravar("tela.png", png_bytes(tela), "textura", "png", tela.metadados("srgb"))
    else:
        for i, m in enumerate(imgs):
            m = virar_vertical(m)
            esc.gravar(f"imagem_{i:02d}.png", png_bytes(m), "textura", "png", m.metadados("srgb"))
    return {"blocos": len(imgs), "tela": tela_ok}


if __name__ == "__main__":
    raise SystemExit(executar(INFO, converter))
