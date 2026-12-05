"""tt.twinsanity.rm2 -> PNG (texturas) + GLB (modelos rigidos). Conversor do projeto crash-twinsanity, escrito pelo agente (skill 04).

Fontes:
- Leitura dos .rm2 extraidos de CRASH.BD (SLUS-20909) e conferencia visual dos PNG gerados (2026-11-21).
- GS User's Manual (Sony): pacotes GIF (tag, A+D, IMAGE), registradores BITBLTBUF/TRXPOS/TRXREG/TRXDIR,
  formatos PSMCT32 (0x00) e PSMT8 (0x13), arranjo de paginas/blocos/colunas da memoria local e CLUT CSM1.

Estrutura (little-endian), detalhes em especificacoes/tt.twinsanity.rm2.md:
  secao: u32 flags (0x00010001 ou 0x00010003), u32 n, u32 tamanho_dados,
         n x (u32 offset, u32 tamanho, u32 id), dados
  .rm2 -> secao id 11 (graficos) -> secao id 0 (texturas) -> item por textura:
    +0x08 u8 log2 largura, +0x0A u8 log2 altura, +0x0C u8 mips, +0x0D u8 psm,
    +0x14 u32 TBP de cada mip (blocos de 256 bytes), +0x30 u32 TBW de cada mip, +0x4C u32 CBP,
    depois um pacote GIF: A+D com TRXREG (largura/altura da transferencia), TRXDIR,
    tag IMAGE (NLOOP quadwords) e os dados, enviados como PSMCT32 a partir do bloco 0 com DBW 1.
  A textura e lida da memoria do GS emulada no formato psm (so o mip 0 vira PNG).
  graficos/1 materiais: id da textura no u32 em (tamanho - 8).
  graficos/2 modelos: u32 n_sub; por sub: u32 n_vertices, u32 tamanho, dados (DMA tag + VIF), u32 extra.
    VIF: lotes ate MSCAL; UNPACK com STCYCL 4/1 intercalando por vertice: +3 V3-32 posicao,
    +4 V4-32 (s, t, q, u32 com bit 15 = ADC do GS: nao fecha triangulo), +5 V3-32 normal, +6 V4-8 RGBA.
    Tiras: o vertice i >= 2 sem ADC fecha o triangulo (i-2, i-1, i), com a ordem alternando.
  graficos/3 modelos rigidos: u32 0x101, u32 n, n ids de material, u32 id do modelo (n == n_sub do modelo).
  graficos/4 skins (personagens): u32 n_sub; por sub: u32 id do material, u32 tamanho, u32 n_vertices, dados VIF.
    +3 V4-16 posicao * escala (V2-32 em +2: escala_pos, escala_uv), +4 V4-16 UV * escala_uv,
    +5 V4-32: 3 pesos float com o indice do osso nos bits baixos e u32 (bit 15 = ADC, resto = n pesos),
    +6 V4-8 RGBA. STROW com STMOD 1 somado a posicao. v1.7: esqueleto do OGI (10/3) + clipes (10/2) no GLB.
  .sm2 secao 0 (posicionamento do cenario): grupos com n caixas (min+raio, max), n ids de modelo rigido
    consecutivos e n matrizes 4x4 float (linha a linha, translacao em [12..14], [15] = 1). Saem cena/cena.json
    e cena/cena.glb (um no por instancia, matriz decomposta em TRS com rotacao ortonormalizada).
  .rm2 secoes 0..7 (camadas), subsecao 6 (instancias de objetos): vec4 posicao, 6 u16 de rotacao
    (x, -, y, -, z, - ; 65536 = volta inteira), 3 listas (u32 n, u32, u32 0x0a, n x u16), u16 id do objeto.
    Nome do objeto: secao 10/0 do proprio .rm2 ou de Startup/Default.rm2 (objetos globais: caixas, wumpa).
    Sai instancias/instancias.json (o vinculo objeto -> modelo 3D ainda nao foi decodificado) e
    cena_bruta.json (skill 08 do CEW): mesmas instancias como entidades, ligadas a geometria do .sm2 irmao.
    Sistema de coordenadas declarado identico ao do cena.glb (Y para cima, 1 unidade = 1 m, sem troca de mao),
    para objetos e cenario continuarem alinhados. Rotacao: os 3 angulos viram quaternion na ordem XYZ intrinseca
    (a mesma que o visualizador ja usava) - hipotese, a maioria das instancias tem rotacao zero.
  .sm2 (cenario): mesma arvore com os graficos na secao 6 e os modelos rigidos em graficos/6 (cabecalho 0x104).
    As instancias da secao 0 tambem apontam para modelos especiais (graficos/7, niveis de detalhe): v1.6 troca o id
    especial pelo modelo rigido mais detalhado (antes essas instancias se perdiam: a maior parte do cenario).
  v1.8: a skin de um OGI e lida pelo cabecalho (esqueleto.ids_skin_blend); com modelos rigidos o id fica desalinhado e a
    varredura alinhada nao achava (Cortex 594/OGI 84, Mecha 626/OGI 465 sem esqueleto nem clipes).
"""

from __future__ import annotations

if __package__ in (None, ""):  # roda direto: acha a raiz do CEW (pasta com converters/comum) ou usa CEW_RAIZ
    import os, pathlib, sys
    _raiz = os.environ.get("CEW_RAIZ") or next((str(p) for p in pathlib.Path(__file__).resolve().parents if (p / "converters" / "comum").is_dir()), None)
    if _raiz and _raiz not in sys.path:
        sys.path.insert(0, _raiz)

from converters.comum.binario import ErroFormato, LeitorBinario, contagem_plausivel, exigir
from converters.comum.cli import Escritor, executar
import json
import math
import re
import struct
from pathlib import Path

from converters.comum.gltf import ConstrutorGltf
from converters.comum.imagem import Imagem, png_bytes

try:
    from . import twinsanity_esqueleto as esq
except ImportError:  # rodando como script: o modulo irmao esta na mesma pasta
    import importlib.util as _ilu
    _spec = _ilu.spec_from_file_location("twinsanity_esqueleto", str(Path(__file__).with_name("twinsanity_esqueleto.py")))
    esq = _ilu.module_from_spec(_spec)
    _spec.loader.exec_module(esq)

INFO = {
    "arquivo": "projeto:conversores/tt/twinsanity_rm2_to_web.py",
    "descricao": "Extrai texturas (PNG) e modelos rigidos (GLB com texturas embutidas) de um .rm2 do Crash Twinsanity (PS2).",
    "formatos_entrada": ["tt.twinsanity.rm2", "tt.twinsanity.sm2"],
    "destino": "glb",
    "versao": "1.7",
    "papel": "conversor",
}

FLAGS_SECAO = (0x00010001, 0x00010003)
ID_GRAFICOS_RM2, ID_GRAFICOS_SM2 = 11, 6
ID_TEXTURAS, ID_MATERIAIS, ID_MODELOS = 0, 1, 2
IDS_RIGIDOS = (3, 6)  # rm2: 3 (cabecalho 0x101); sm2: 6 (cabecalho 0x104)
ID_SKINS = 4
ID_CENARIO_SM2 = 0
ID_ESPECIAIS_SM2 = 7  # sm2 graficos/7: modelos especiais (niveis de detalhe) -> ids rigidos a partir do byte 25
OFF_LOD, LOD_VAZIO = 25, 0x61D950C9
ID_CODIGO_RM2, ID_OBJETOS = 10, 0  # .rm2 secao 10/0: definicoes de objetos (nome em +16, tamanho em +12)
CAMADAS_INSTANCIAS, ID_INSTANCIAS = range(8), 6  # .rm2 secoes 0..7, subsecao 6: instancias  # .sm2 secao 0: arvore do cenario com instancias (id do modelo rigido + matriz 4x4)
PSMCT32, PSMT8 = 0x00, 0x13
REG_TRXREG, REG_TRXDIR = 0x52, 0x53
MEMORIA_GS = 4 * 1024 * 1024

# Arranjo da memoria local do GS (GS User's Manual, cap. 8): blocos na pagina e palavras/bytes no bloco.
BLOCO32 = ((0, 1, 4, 5, 16, 17, 20, 21), (2, 3, 6, 7, 18, 19, 22, 23),
           (8, 9, 12, 13, 24, 25, 28, 29), (10, 11, 14, 15, 26, 27, 30, 31))
COLUNA32 = ((0, 1, 4, 5, 8, 9, 12, 13), (2, 3, 6, 7, 10, 11, 14, 15),
            (16, 17, 20, 21, 24, 25, 28, 29), (18, 19, 22, 23, 26, 27, 30, 31),
            (32, 33, 36, 37, 40, 41, 44, 45), (34, 35, 38, 39, 42, 43, 46, 47),
            (48, 49, 52, 53, 56, 57, 60, 61), (50, 51, 54, 55, 58, 59, 62, 63))
COLUNA8 = (
    (0, 4, 16, 20, 32, 36, 48, 52, 2, 6, 18, 22, 34, 38, 50, 54),
    (8, 12, 24, 28, 40, 44, 56, 60, 10, 14, 26, 30, 42, 46, 58, 62),
    (33, 37, 49, 53, 1, 5, 17, 21, 35, 39, 51, 55, 3, 7, 19, 23),
    (41, 45, 57, 61, 9, 13, 25, 29, 43, 47, 59, 63, 11, 15, 27, 31),
    (96, 100, 112, 116, 64, 68, 80, 84, 98, 102, 114, 118, 66, 70, 82, 86),
    (104, 108, 120, 124, 72, 76, 88, 92, 106, 110, 122, 126, 74, 78, 90, 94),
    (65, 69, 81, 85, 97, 101, 113, 117, 67, 71, 83, 87, 99, 103, 115, 119),
    (73, 77, 89, 93, 105, 109, 121, 125, 75, 79, 91, 95, 107, 111, 123, 127),
    (128, 132, 144, 148, 160, 164, 176, 180, 130, 134, 146, 150, 162, 166, 178, 182),
    (136, 140, 152, 156, 168, 172, 184, 188, 138, 142, 154, 158, 170, 174, 186, 190),
    (161, 165, 177, 181, 129, 133, 145, 149, 163, 167, 179, 183, 131, 135, 147, 151),
    (169, 173, 185, 189, 137, 141, 153, 157, 171, 175, 187, 191, 139, 143, 155, 159),
    (224, 228, 240, 244, 192, 196, 208, 212, 226, 230, 242, 246, 194, 198, 210, 214),
    (232, 236, 248, 252, 200, 204, 216, 220, 234, 238, 250, 254, 202, 206, 218, 222),
    (193, 197, 209, 213, 225, 229, 241, 245, 195, 199, 211, 215, 227, 231, 243, 247),
    (201, 205, 217, 221, 233, 237, 249, 253, 203, 207, 219, 223, 235, 239, 251, 255),
)


def _end32(bp: int, bw: int, x: int, y: int) -> int:
    pagina = (x >> 6) + (y >> 5) * max(1, bw)
    return (bp + pagina * 32 + BLOCO32[(y & 31) >> 3][(x & 63) >> 3]) * 256 + COLUNA32[y & 7][x & 7] * 4


def _end8(bp: int, bw: int, x: int, y: int) -> int:
    pagina = (x >> 7) + (y >> 6) * max(1, bw // 2)
    return (bp + pagina * 32 + BLOCO32[(y & 63) >> 4][(x & 127) >> 4]) * 256 + COLUNA8[y & 15][x & 15]


def _alfa(a: int) -> int:
    return min(255, a * 2)  # no GS 0x80 = opaco


def secoes(dados: bytes, oque: str) -> dict[int, bytes]:
    r = LeitorBinario(dados, "little")
    exigir(len(dados) >= 12, f"{oque}: secao curta demais")
    flags = r.u32_em(0)
    exigir(flags in FLAGS_SECAO, f"{oque}: flags de secao inesperadas {flags:#x}")
    n = contagem_plausivel(r.u32_em(4), 12, len(dados) - 12, f"{oque}: subsecoes")
    exigir(12 + 12 * n + r.u32_em(8) == len(dados), f"{oque}: tamanho da secao nao confere")
    saida = {}
    for i in range(n):
        o, t, ident = r.u32_em(12 + 12 * i), r.u32_em(16 + 12 * i), r.u32_em(20 + 12 * i)
        r.conferir(o, t, f"{oque}: subsecao {ident}")
        saida[ident] = dados[o : o + t]
    return saida


def itens(dados: bytes, oque: str) -> list[tuple[int, bytes]]:
    r = LeitorBinario(dados, "little")
    exigir(len(dados) >= 12 and r.u32_em(0) in FLAGS_SECAO, f"{oque}: nao e secao")
    n = contagem_plausivel(r.u32_em(4), 12, len(dados) - 12, f"{oque}: itens")
    saida = []
    for i in range(n):
        o, t, ident = r.u32_em(12 + 12 * i), r.u32_em(16 + 12 * i), r.u32_em(20 + 12 * i)
        r.conferir(o, t, f"{oque}: item {ident:#010x}")
        saida.append((ident, dados[o : o + t]))
    return saida


def decodificar_textura(x: bytes) -> Imagem:
    r = LeitorBinario(x, "little")
    exigir(len(x) >= 0x60, "textura curta demais")
    lw, lh, psm = r.u8_em(8), r.u8_em(10), r.u8_em(13)
    exigir(1 <= lw <= 10 and 1 <= lh <= 10, f"dimensoes invalidas 2^{lw} x 2^{lh}")
    exigir(psm in (PSMCT32, PSMT8), f"formato de pixel do GS nao suportado: {psm:#x}")
    tbp, tbw, cbp = r.u32_em(0x14), r.u32_em(0x30), r.u32_em(0x4C)
    # pacote GIF: A+D com TRXREG, A+D com TRXDIR, tag IMAGE, dados
    pos = None
    for k in range(0x50, min(len(x) - 48, 0x200), 4):
        if r.u8_em(k + 8) == REG_TRXREG and r.bytes_em(k + 9, 7) == bytes(7) and r.u8_em(k + 24) == REG_TRXDIR:
            pos = k
            break
    exigir(pos is not None, "pacote GIF de envio da textura nao encontrado")
    tw, th = r.u32_em(pos), r.u32_em(pos + 4)
    tag = int.from_bytes(r.bytes_em(pos + 32, 8), "little")
    nloop, flg = tag & 0x7FFF, (tag >> 58) & 3
    exigir(flg == 2, "tag GIF de imagem esperada (FLG=IMAGE)")
    exigir(0 < tw <= 1024 and 0 < th <= 1024 and tw * th * 4 == nloop * 16, "transferencia com tamanho incoerente")
    dados = r.bytes_em(pos + 48, nloop * 16, "dados da textura")
    w, h = 1 << lw, 1 << lh
    exigir(tbw <= 16 and cbp < MEMORIA_GS // 256 and tbp < MEMORIA_GS // 256, "TBP/TBW/CBP fora da memoria do GS")
    mem = bytearray(MEMORIA_GS)
    i = 0
    for yy in range(th):
        for xx in range(tw):
            a = _end32(0, max(1, tw // 64), xx, yy)
            mem[a : a + 4] = dados[i : i + 4]
            i += 4
    img = Imagem.vazia(w, h)
    px = img.rgba
    if psm == PSMT8:
        pal = []
        for c in range(256):
            j = (c & 0xE7) | ((c & 0x08) << 1) | ((c & 0x10) >> 1)  # CLUT CSM1
            a = _end32(cbp, 1, j & 15, j >> 4)
            pal.append(bytes((mem[a], mem[a + 1], mem[a + 2], _alfa(mem[a + 3]))))
        k = 0
        for yy in range(h):
            for xx in range(w):
                px[k : k + 4] = pal[mem[_end8(tbp, tbw, xx, yy)]]
                k += 4
    else:
        k = 0
        for yy in range(h):
            for xx in range(w):
                a = _end32(tbp, tbw, xx, yy)
                px[k : k + 4] = bytes((mem[a], mem[a + 1], mem[a + 2], _alfa(mem[a + 3])))
                k += 4
    return img


VIF_UNPACK_MIN, VIF_MSCAL = 0x60, 0x14
BITS_VL = (32, 16, 8, 5)
ADC = 0x8000
MAX_VERTICES = 200000


def _unpacks_vif(r: LeitorBinario, ini: int, fim: int, linhas: dict[int, tuple[int, ...]] | None = None) -> list[list[tuple[int, int, int, int]]]:
    """Lotes (ate cada MSCAL) de UNPACKs: (endereco & 0x3ff, formato vn*16+vl, quantidade, offset dos dados).
    Se `linhas` for dado, recebe offset dos dados -> STROW (4 inteiros) dos UNPACKs feitos com STMOD 1 (soma)."""
    lotes: list[list[tuple[int, int, int, int]]] = [[]]
    p = ini
    stmod, strow = 0, (0, 0, 0, 0)
    while p + 4 <= fim:
        v = r.u32_em(p)
        cmd, num, imm = (v >> 24) & 0x7F, (v >> 16) & 0xFF, v & 0xFFFF
        p += 4
        if cmd >= VIF_UNPACK_MIN:
            vn, vl = ((cmd >> 2) & 3) + 1, cmd & 3
            n = num or 256
            tam = ((n * vn * BITS_VL[vl] + 31) // 32) * 4
            r.conferir(p, tam, "dados de UNPACK")
            exigir(p + tam <= fim, "UNPACK passa do fim do submodelo")
            lotes[-1].append((imm & 0x3FF, vn * 16 + vl, n, p))
            if linhas is not None and stmod == 1 and any(strow):
                linhas[p] = strow
            p += tam
        elif cmd == 0x05:  # STMOD
            stmod = imm & 3
        elif cmd in (0x30, 0x31):  # STROW/STCOL
            if cmd == 0x30:
                r.conferir(p, 16, "STROW")
                strow = struct.unpack_from("<4i", r.bytes_em(p, 16))
            p += 16
        elif cmd == 0x20:  # STMASK
            p += 4
        elif cmd in (0x50, 0x51):  # DIRECT/DIRECTHL
            p += imm * 16
        elif cmd in (VIF_MSCAL, 0x15, 0x17):
            lotes.append([])
        elif cmd == 0x4A:  # MPG
            p += (num or 256) * 8
    return [l for l in lotes if l]


def decodificar_submodelo(r: LeitorBinario, ini: int, fim: int) -> dict:
    pos: list[tuple[float, float, float]] = []
    uv: list[tuple[float, float]] = []
    nor: list[tuple[float, float, float]] = []
    cor: list[tuple[float, float, float, float]] = []
    tri: list[int] = []
    for lote in _unpacks_vif(r, ini + 16, fim):  # pula o DMA tag
        campos = {a: (fmt, n, o) for a, fmt, n, o in lote if n > 1 or a >= 3}
        if 3 not in campos or campos[3][0] != 0x30:  # V3-32
            continue
        n = campos[3][1]
        exigir(len(pos) + n <= MAX_VERTICES, "vertices demais")
        base = len(pos)
        for k in range(n):
            pos.append(struct.unpack_from("<3f", r.bytes_em(campos[3][2] + 12 * k, 12)))
            adc = False
            if 4 in campos and campos[4][0] == 0x40 and k < campos[4][1]:
                s_, t_, _q, flags = struct.unpack_from("<3fI", r.bytes_em(campos[4][2] + 16 * k, 16))
                uv.append((s_, t_))
                adc = bool(flags & ADC)
            else:
                uv.append((0.0, 0.0))
            if 5 in campos and campos[5][0] == 0x30 and k < campos[5][1]:
                nor.append(struct.unpack_from("<3f", r.bytes_em(campos[5][2] + 12 * k, 12)))
            else:
                nor.append((0.0, 1.0, 0.0))
            if 6 in campos and campos[6][0] == 0x42 and k < campos[6][1]:
                c = r.bytes_em(campos[6][2] + 4 * k, 4)
                cor.append(tuple(min(1.0, b / 128.0) for b in c))
            else:
                cor.append((1.0, 1.0, 1.0, 1.0))
            if k >= 2 and not adc:
                i = base + k
                tri += [i - 2, i - 1, i] if k % 2 == 0 else [i - 1, i - 2, i]
    return {"pos": pos, "uv": uv, "nor": nor, "cor": cor, "tri": tri}


def decodificar_modelo(x: bytes) -> list[dict]:
    r = LeitorBinario(x, "little")
    n = contagem_plausivel(r.u32_em(0), 12, len(x) - 4, "submodelos")
    p, subs = 4, []
    for _ in range(n):
        nv, tam = r.u32_em(p), r.u32_em(p + 4)
        r.conferir(p + 8, tam + 4, "submodelo")
        subs.append(decodificar_submodelo(r, p + 8, p + 8 + tam))
        p += 12 + tam
    exigir(p == len(x), "tamanho do modelo nao confere")
    return subs


def decodificar_skin_sub(r: LeitorBinario, ini: int, fim: int) -> dict:
    pos: list[tuple[float, float, float]] = []
    uv: list[tuple[float, float]] = []
    cor: list[tuple[float, float, float, float]] = []
    juntas: list[tuple[int, int, int, int]] = []
    pesos: list[tuple[float, float, float, float]] = []
    tri: list[int] = []
    esc_pos, esc_uv = 1 / 16384, 1 / 2048
    linhas: dict[int, tuple[int, ...]] = {}
    for lote in _unpacks_vif(r, ini + 16, fim, linhas):
        for a, fmt, n, o in lote:
            if a == 2 and fmt == 0x20 and n == 1:  # V2-32: escalas
                e1, e2 = struct.unpack_from("<2f", r.bytes_em(o, 8))
                if 0 < e1 < 1 and 0 < e2 < 1:
                    esc_pos, esc_uv = e1, e2
        campos = {a: (fmt, n, o) for a, fmt, n, o in lote if n > 1 or a >= 3}
        if 3 not in campos or campos[3][0] != 0x41:  # V4-16
            continue
        n = campos[3][1]
        exigir(len(pos) + n <= MAX_VERTICES, "vertices demais")
        base = len(pos)
        lx, ly, lz, _lw = linhas.get(campos[3][2], (0, 0, 0, 0))  # STMOD 1: STROW somado ao inteiro (ex.: Crash y + 5275)
        for k in range(n):
            x_, y_, z_, _w = struct.unpack_from("<4h", r.bytes_em(campos[3][2] + 8 * k, 8))
            x_, y_, z_ = x_ + lx, y_ + ly, z_ + lz
            pos.append((x_ * esc_pos, y_ * esc_pos, z_ * esc_pos))
            if 4 in campos and campos[4][0] == 0x41 and k < campos[4][1]:
                s_, t_ = struct.unpack_from("<2h", r.bytes_em(campos[4][2] + 8 * k, 4))
                uv.append((s_ * esc_uv, t_ * esc_uv))
            else:
                uv.append((0.0, 0.0))
            if 6 in campos and campos[6][0] == 0x42 and k < campos[6][1]:
                cor.append(tuple(min(1.0, b / 128.0) for b in r.bytes_em(campos[6][2] + 4 * k, 4)))
            else:
                cor.append((1.0, 1.0, 1.0, 1.0))
            adc = False
            ji, pi = [0, 0, 0, 0], [0.0, 0.0, 0.0, 0.0]
            if 5 in campos and campos[5][0] == 0x40 and k < campos[5][1]:
                o5 = campos[5][2] + 16 * k
                adc = bool(r.u32_em(o5 + 12) & ADC)
                for c in range(min(3, r.u32_em(o5 + 12) & 0xFF)):
                    u = r.u32_em(o5 + 4 * c)
                    ji[c] = (u & 0xFF) >> 2
                    pi[c] = max(0.0, struct.unpack("<f", struct.pack("<I", u & 0xFFFFFF00))[0])
            soma = sum(pi)
            if soma > 0:
                pi = [w / soma for w in pi]
            else:
                ji, pi = [0, 0, 0, 0], [1.0, 0.0, 0.0, 0.0]
            juntas.append(tuple(ji))
            pesos.append(tuple(pi))
            if k >= 2 and not adc:
                i = base + k
                tri += [i - 2, i - 1, i] if k % 2 == 0 else [i - 1, i - 2, i]
    return {"pos": pos, "uv": uv, "nor": _normais_suaves(pos, tri), "cor": cor, "tri": tri, "juntas": juntas, "pesos": pesos}


def decodificar_skin(x: bytes) -> tuple[list[dict], list[int]]:
    r = LeitorBinario(x, "little")
    n = contagem_plausivel(r.u32_em(0), 16, len(x) - 4, "submodelos da skin")
    p, subs, mats = 4, [], []
    for _ in range(n):
        mat, tam = r.u32_em(p), r.u32_em(p + 4)
        r.conferir(p + 12, tam, "submodelo da skin")
        subs.append(decodificar_skin_sub(r, p + 12, p + 12 + tam))
        mats.append(mat)
        p += 12 + tam
    exigir(abs(p - len(x)) <= 16, "tamanho da skin nao confere")
    return subs, mats


def decodificar_blend_skin(x: bytes) -> tuple[list[dict], list[int]]:
    """Blend skin (graficos/5: rosto/boca dos personagens): u32 n modelos, u32 n formas; por modelo: u32 n sub, u32 material;
    por sub: i32 tamanho, u32 n vertices, VIF igual ao da skin (posicao, UV, pesos/juntas, cor), 3 f32 escala das formas;
    depois n formas x (i32 quadwords, u32 n vertices, blob: n x V4-8 com sinal desde o byte 0 = deslocamento * escala do eixo).
    Layout do BlendSkin.cs do Twinsanity Editor; conferido no Crash (0xa0bff7c4: 4 modelos, 47 subs, 15 formas, ate o fim)."""
    r = LeitorBinario(x, "little")
    nm, nf = r.u32_em(0), r.u32_em(4)
    contagem_plausivel(nm, 16, len(x), "modelos da blend skin")
    contagem_plausivel(nf, 8, len(x), "formas da blend skin")
    p, subs, mats = 8, [], []
    for _ in range(nm):
        nsub, mat = r.u32_em(p), r.u32_em(p + 4)
        contagem_plausivel(nsub, 16, len(x), "subs da blend skin")
        p += 8
        for _ in range(nsub):
            tam, nv = struct.unpack_from("<iI", r.bytes_em(p, 8))
            r.conferir(p + 8, tam, "sub da blend skin")
            sub = decodificar_skin_sub(r, p + 8, p + 8 + tam)
            p += 8 + tam
            esc = struct.unpack_from("<3f", r.bytes_em(p, 12))
            p += 12
            formas = []
            for _ in range(nf):
                q, nvf = struct.unpack_from("<iI", r.bytes_em(p, 8))
                blob = r.bytes_em(p + 8, 16 * q)
                p += 8 + 16 * q
                exigir(nvf == len(sub["pos"]) and 4 * nvf <= len(blob), "forma com vertices diferentes da base")
                # os deslocamentos comecam no byte 0 (com 28 vertices em 7 quadwords nao sobra espaco para cabecalho)
                formas.append([tuple(struct.unpack_from("<b", blob, 4 * i + c)[0] * esc[c] for c in range(3)) for i in range(nvf)])
            sub["formas"] = formas
            subs.append(sub)
            mats.append(mat)
    exigir(p == len(x), "tamanho da blend skin nao confere")
    return subs, mats


def _normais_suaves(pos: list, tri: list[int]) -> list[tuple[float, float, float]]:
    acc = [[0.0, 0.0, 0.0] for _ in pos]
    for k in range(0, len(tri), 3):
        a, b, c = tri[k : k + 3]
        ax, ay, az = pos[a]
        ux, uy, uz = pos[b][0] - ax, pos[b][1] - ay, pos[b][2] - az
        vx, vy, vz = pos[c][0] - ax, pos[c][1] - ay, pos[c][2] - az
        n = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
        for i in (a, b, c):
            acc[i][0] += n[0]; acc[i][1] += n[1]; acc[i][2] += n[2]
    return [tuple(v) for v in acc]


def _normal(v: tuple[float, float, float]) -> tuple[float, float, float]:
    m = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) ** 0.5
    return (v[0] / m, v[1] / m, v[2] / m) if m > 1e-6 else (0.0, 1.0, 0.0)


def montar_glb(nome: str, subs: list[dict], mats: list[int], materiais: dict[int, bytes], pngs: dict[int, tuple[bytes, bool]],
               esqueleto: list[dict] | None = None, animacoes: list[tuple[str, dict, dict]] | None = None,
               blend: tuple[list[dict], list[int]] | None = None) -> bytes:
    g = ConstrutorGltf("CEW crash-twinsanity")
    tex_idx: dict[int, int] = {}
    skin = nos_juntas = None
    if esqueleto:
        skin, nos_juntas = esq.adicionar_esqueleto(g, esqueleto, nome)
    todos = list(zip(subs, mats + [None] * (len(subs) - len(mats))))
    if blend:  # rosto (blend skin): mesmas juntas, formas viram morph targets
        todos += list(zip(*blend))
    for k, (s, mid) in enumerate(todos):
        if not s["tri"]:
            continue
        mat = None
        if mid is not None and mid in materiais:
            x = materiais[mid]
            tid = int.from_bytes(x[-8:-4], "little") if len(x) >= 8 else None
            textura = None
            if tid in pngs:
                if tid not in tex_idx:
                    tex_idx[tid] = g.imagem_png(pngs[tid][0], f"{tid:08x}")
                textura = tex_idx[tid]
            mat = g.material(f"{mid:08x}", textura=textura, extras={"textura": f"{tid:08x}" if tid is not None else None})
            if tid in pngs and pngs[tid][1]:
                g.doc["materials"][mat]["alphaMode"] = "MASK"
                g.doc["materials"][mat]["alphaCutoff"] = 0.5
        atrib = {
            "POSITION": g.accessor_float(s["pos"], "VEC3", min_max=True),
            "NORMAL": g.accessor_float([_normal(v) for v in s["nor"]], "VEC3"),
            "TEXCOORD_0": g.accessor_float(s["uv"], "VEC2"),
            "COLOR_0": g.accessor_float(s["cor"], "VEC4"),
        }
        if skin is not None:
            atrib["JOINTS_0"] = esq.accessor_juntas(g, s["juntas"])
            atrib["WEIGHTS_0"] = g.accessor_float(s["pesos"], "VEC4")
        alvos = [{"POSITION": g.accessor_float(f, "VEC3", min_max=True)} for f in s.get("formas", [])] or None
        malha = g.malha(f"{nome}_{k}", atrib, g.accessor_indices(s["tri"]), mat, alvos,
                        [f"forma_{i}" for i in range(len(alvos))] if alvos else None)
        no = g.no(f"{nome}_{k}", malha)
        if skin is not None:
            g.doc["nodes"][no]["skin"] = skin
    for rotulo, anim, extras in animacoes or []:
        esq.adicionar_animacao(g, rotulo, anim, esqueleto, nos_juntas, extras)
    return g.glb()


def instancias_cenario(x: bytes, rigidos: set[int]) -> list[tuple[int, tuple[float, ...]]]:
    """Grupos de ids consecutivos de modelos rigidos seguidos de uma matriz 4x4 por id."""
    r = LeitorBinario(x, "little")
    refs = [k for k in range(0, len(x) - 3) if r.u32_em(k) in rigidos]
    saida, i = [], 0
    while i < len(refs):
        j = i
        while j + 1 < len(refs) and refs[j + 1] == refs[j] + 4:
            j += 1
        n, k = j - i + 1, refs[i]
        for q in range(n):
            mo = k + 4 * n + 64 * q
            if mo + 64 > len(x):
                break
            m = struct.unpack_from("<16f", x, mo)
            if abs(m[3]) < 1e-3 and abs(m[7]) < 1e-3 and abs(m[11]) < 1e-3 and abs(m[15] - 1) < 1e-3 and all(abs(v) < 1e5 for v in m):
                saida.append((r.u32_em(k + 4 * q), m))
        i = j + 1
    return saida


def modelos_especiais(x: bytes | None, rigidos: set[int]) -> dict[int, int]:
    """graficos/7 do .sm2: id especial -> id rigido do nivel de detalhe mais alto. Item: cabecalho com o numero de
    niveis e as distancias, `0x61d950c9` nas vagas sem uso, e de 1 a 4 ids rigidos a partir do byte 25 (o primeiro e o
    mais detalhado). Conferido nos 304 itens de Earth/Hub: todos tem o id rigido no byte 25."""
    if not x:
        return {}
    saida = {}
    for eid, it in itens(x, "modelos especiais"):
        for k in range(OFF_LOD, len(it) - 3, 4):
            rid = struct.unpack_from("<I", it, k)[0]
            if rid in rigidos:
                saida[eid] = rid
                break
    return saida


def matriz_para_trs(m: tuple[float, ...]) -> tuple[list[float], list[float], list[float]]:
    """Matriz 4x4 coluna-maior -> (translacao, quaternion xyzw, escala). Ortonormaliza a rotacao
    (Gram-Schmidt): algumas matrizes do jogo tem cisalhamento numerico e o glTF exige TRS decomponivel."""
    c = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]]
    esc = [max(1e-8, (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) ** 0.5) for v in c]
    det = (c[0][0] * (c[1][1] * c[2][2] - c[1][2] * c[2][1]) - c[1][0] * (c[0][1] * c[2][2] - c[0][2] * c[2][1])
           + c[2][0] * (c[0][1] * c[1][2] - c[0][2] * c[1][1]))
    if det < 0:  # espelhamento: vai para a escala em X
        esc[0] = -esc[0]
    x = [v / esc[0] for v in c[0]]
    y = [v / esc[1] for v in c[1]]
    d = sum(x[k] * y[k] for k in range(3))
    y = [y[k] - d * x[k] for k in range(3)]
    ny = max(1e-8, sum(v * v for v in y) ** 0.5)
    y = [v / ny for v in y]
    z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
    # matriz de rotacao com colunas x, y, z -> quaternion
    r00, r11, r22 = x[0], y[1], z[2]
    tr = r00 + r11 + r22
    if tr > 0:
        q = 0.5 / (tr + 1.0) ** 0.5
        quat = [(y[2] - z[1]) * q, (z[0] - x[2]) * q, (x[1] - y[0]) * q, 0.25 / q]
    elif r00 > r11 and r00 > r22:
        q = 2.0 * (1.0 + r00 - r11 - r22) ** 0.5
        quat = [0.25 * q, (y[0] + x[1]) / q, (z[0] + x[2]) / q, (y[2] - z[1]) / q]
    elif r11 > r22:
        q = 2.0 * (1.0 + r11 - r00 - r22) ** 0.5
        quat = [(y[0] + x[1]) / q, 0.25 * q, (z[1] + y[2]) / q, (z[0] - x[2]) / q]
    else:
        q = 2.0 * (1.0 + r22 - r00 - r11) ** 0.5
        quat = [(z[0] + x[2]) / q, (z[1] + y[2]) / q, 0.25 * q, (x[1] - y[0]) / q]
    nq = sum(v * v for v in quat) ** 0.5 or 1.0
    return [float(m[12]), float(m[13]), float(m[14])], [v / nq for v in quat], [float(e) for e in esc]


def montar_cena(nome: str, inst: list, modelos_rig: dict[int, tuple[list[dict], list[int]]], materiais: dict[int, bytes], pngs: dict) -> bytes:
    g = ConstrutorGltf("CEW crash-twinsanity")
    malhas: dict[int, list[int]] = {}
    tex_idx: dict[int, int] = {}
    mat_idx: dict[int, int] = {}

    def material(mid: int | None) -> int | None:
        if mid is None or mid not in materiais:
            return None
        if mid not in mat_idx:
            x = materiais[mid]
            tid = int.from_bytes(x[-8:-4], "little") if len(x) >= 8 else None
            textura = None
            if tid in pngs:
                if tid not in tex_idx:
                    tex_idx[tid] = g.imagem_png(pngs[tid][0], f"{tid:08x}")
                textura = tex_idx[tid]
            mat_idx[mid] = g.material(f"{mid:08x}", textura=textura)
            if tid in pngs and pngs[tid][1]:
                g.doc["materials"][mat_idx[mid]]["alphaMode"] = "MASK"
        return mat_idx[mid]

    for n_inst, (rid, m) in enumerate(inst):
        if rid not in modelos_rig:
            continue
        subs, mats = modelos_rig[rid]
        if rid not in malhas:
            malhas[rid] = []
            for k, s_ in enumerate(subs):
                if not s_["tri"]:
                    continue
                atrib = {
                    "POSITION": g.accessor_float(s_["pos"], "VEC3", min_max=True),
                    "NORMAL": g.accessor_float([_normal(v) for v in s_["nor"]], "VEC3"),
                    "TEXCOORD_0": g.accessor_float(s_["uv"], "VEC2"),
                    "COLOR_0": g.accessor_float(s_["cor"], "VEC4"),
                }
                malhas[rid].append(g.malha(f"{rid:08x}_{k}", atrib, g.accessor_indices(s_["tri"]), material(mats[k] if k < len(mats) else None)))
        pai = g.no(f"{nome}_{n_inst}_{rid:08x}", None, extras={"modelo_rigido": f"{rid:08x}"})
        t_, r_, e_ = matriz_para_trs(m)
        g.doc["nodes"][pai].update({"translation": t_, "rotation": r_, "scale": e_})
        filhos = [g.no(f"{rid:08x}_{k}", mh, na_cena=False) for k, mh in enumerate(malhas[rid])]
        if filhos:
            g.doc["nodes"][pai]["children"] = filhos
    return g.glb()


def _listas_objeto(x: bytes) -> tuple[str, list[list[int]]] | None:
    """Nome e as duas primeiras listas de um objeto (10/0): ids de OGI e ids de animacao por slot."""
    if len(x) < 16:
        return None
    n = int.from_bytes(x[12:16], "little")
    if not 0 < n < 256 or 16 + n + 4 > len(x):
        return None
    nome, p = x[16 : 16 + n].decode("latin-1"), 16 + n
    ns = int.from_bytes(x[p : p + 4], "little")
    p += 4 + 4 * ns
    listas = []
    for _ in range(2):
        if ns > 256 or p + 4 > len(x):
            break
        k = int.from_bytes(x[p : p + 4], "little")
        if k > 512 or p + 4 + 2 * k > len(x):
            break
        listas.append(list(struct.unpack_from(f"<{k}H", x, p + 4)))
        p += 4 + 2 * k
    return nome, listas


def esqueletos_das_skins(topo: dict[int, bytes], skins: set[int]) -> dict[int, tuple[list[dict], list[tuple[str, dict, dict]], int | None]]:
    """skin -> (juntas do OGI que a usa, animacoes dos objetos que usam esse OGI com o mesmo n de juntas)."""
    if ID_CODIGO_RM2 not in topo:
        return {}
    try:
        cod = secoes(topo[ID_CODIGO_RM2], "codigo")
        ogis = dict(itens(cod[3], "OGIs")) if 3 in cod else {}
        anims = dict(itens(cod[2], "animacoes")) if 2 in cod else {}
        objetos = [(oid, _listas_objeto(x)) for oid, x in itens(cod[ID_OBJETOS], "objetos")] if ID_OBJETOS in cod else []
    except ErroFormato:
        return {}
    skin_ogis: dict[int, list[int]] = {}
    for gid, x in ogis.items():
        # v1.8: id da skin pelo cabecalho do OGI (fica DESALINHADO quando ha modelos rigidos: n bytes de junta antes
        # dos ids - Cortex OGI 84 skin 0x90395822 em 9050, Mecha OGI 465 skin 0xea5514b2); varredura alinhada e o reserva
        sk, _bl = esq.ids_skin_blend(x)
        if sk in skins:
            skin_ogis.setdefault(sk, []).append(gid)
            continue
        for o in range(0, len(x) - 3, 4):
            u = int.from_bytes(x[o : o + 4], "little")
            if u in skins:
                skin_ogis.setdefault(u, []).append(gid)
                break
    cache: dict[int, dict | None] = {}
    saida = {}
    for sid, gids in skin_ogis.items():
        g_ok = next((g for g in gids if esq.ler_juntas(ogis[g])), None)
        if g_ok is None:
            continue
        juntas = esq.ler_juntas(ogis[g_ok])
        _sk, blend_id = esq.ids_skin_blend(ogis[g_ok])
        lista, vistos = [], set()
        for oid, lo in objetos:
            if not lo or len(lo[1]) < 2 or not set(gids) & set(lo[1][0]):
                continue
            nome, (l_ogi, l_anim) = lo[0], lo[1][:2]
            for slot, aid in enumerate(l_anim):
                if aid == 0xFFFF or aid in vistos or aid not in anims:
                    continue
                if aid not in cache:
                    cache[aid] = esq.ler_animacao(anims[aid])
                a = cache[aid]
                if a is None or len(a["juntas"]) not in (len(juntas), 1):  # 1 junta = so a raiz (ex.: giro do Crash, anim 168)
                    continue
                vistos.add(aid)
                lista.append((f"anim_{aid}", a, {"animacao": aid, "objeto": nome.rsplit("|", 1)[-1], "slot": slot,
                                                   "quadros": len(a["quadros"]), "fps": a["fps"]}))
        saida[sid] = (juntas, lista, blend_id)
    return saida


def nomes_objetos(topo: dict[int, bytes]) -> dict[int, str]:
    if ID_CODIGO_RM2 not in topo:
        return {}
    try:
        cod = secoes(topo[ID_CODIGO_RM2], "codigo")
        if ID_OBJETOS not in cod:
            return {}
        saida = {}
        for oid, x in itens(cod[ID_OBJETOS], "objetos"):
            n = int.from_bytes(x[12:16], "little") if len(x) >= 16 else 0
            saida[oid] = x[16 : 16 + n].decode("latin-1") if 0 < n < 128 and 16 + n <= len(x) else f"objeto_{oid}"
        return saida
    except ErroFormato:
        return {}


def _objetos_globais(opcoes: dict) -> dict[int, str]:
    ent = opcoes.get("caminho_entrada")
    if not ent:
        return {}
    for pai in Path(ent).parents:
        d = pai / "Startup" / "Default.rm2"
        if d.is_file():
            try:
                return nomes_objetos(secoes(d.read_bytes(), "Default.rm2"))
            except (ErroFormato, OSError):
                return {}
    return {}


def instancias_objetos(topo: dict[int, bytes]) -> list[dict]:
    saida = []
    for camada in CAMADAS_INSTANCIAS:
        if camada not in topo:
            continue
        try:
            sub = secoes(topo[camada], f"camada {camada}")
            if ID_INSTANCIAS not in sub:
                continue
            lista = itens(sub[ID_INSTANCIAS], "instancias")
        except ErroFormato:
            continue
        for iid, x in lista:
            r = LeitorBinario(x, "little")
            try:
                px, py, pz = struct.unpack_from("<3f", r.bytes_em(0, 12))
                rot = struct.unpack_from("<6H", r.bytes_em(0x10, 12))
                p, listas = 0x1C, []
                for _ in range(3):
                    n = r.u32_em(p)
                    exigir(n <= 1000, "lista de instancia grande demais")
                    p += 12
                    listas.append(list(struct.unpack_from(f"<{n}H", r.bytes_em(p, 2 * n))) if n else [])
                    p += 2 * n
                oid = r.u16_em(p)
            except (ErroFormato, struct.error):
                continue
            if not all(math.isfinite(v) and abs(v) < 1e6 for v in (px, py, pz)):
                continue
            saida.append({"camada": camada, "id": iid, "objeto_id": oid, "posicao": [round(px, 4), round(py, 4), round(pz, 4)],
                          "rotacao_rad": [round(rot[k] / 65536 * 2 * math.pi, 5) for k in (0, 2, 4)],
                          "ligacoes": {"instancias": listas[0], "posicoes": listas[1], "caminhos": listas[2]}})
    return saida


_PREFIXOS_TIPO = re.compile(r"^(?:.*_act_|ActorCopy_act_|old_act_|act_)")


def tipo_objeto(nome: str) -> str:
    """'|L03creep|L03creep_actors|act_SENTRY_TRIBESMAN1' -> 'SENTRY_TRIBESMAN' (sem caminho, prefixo act_ e numeracao)."""
    t = _PREFIXOS_TIPO.sub("", nome.split("|")[-1])
    return re.sub(r"\d+$", "", t) or nome


def _quat_xyz(rx: float, ry: float, rz: float) -> list[float]:
    """Euler XYZ intrinseco (R = Rx*Ry*Rz, como o THREE.Euler padrao) -> quaternion [x, y, z, w]."""
    cx, sx = math.cos(rx / 2), math.sin(rx / 2)
    cy, sy = math.cos(ry / 2), math.sin(ry / 2)
    cz, sz = math.cos(rz / 2), math.sin(rz / 2)
    return [round(v, 6) for v in (sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz)]


def _caminho_logico(opcoes: dict) -> str:
    """Caminho do arquivo dentro do arquivo do jogo (ex.: Levels/AltEarth/Core/afttreas.rm2)."""
    ent = Path(opcoes.get("caminho_entrada") or "fase.rm2")
    partes = ent.parts
    if "extraido" in partes:
        k = partes.index("extraido")
        if len(partes) > k + 2:
            return "/".join(partes[k + 2 :])
    return "/".join(partes[-3:])


def cena_bruta(inst_obj: list[dict], opcoes: dict) -> dict:
    logico = _caminho_logico(opcoes)
    pp = Path(logico)
    pasta = pp.parent.name
    entidades = []
    for it in inst_obj:
        ent = {"id": f"bruta_{len(entidades)}", "id_original": f"{it['camada']}:{it['id']}", "nome": it["objeto"].split("|")[-1],
               "tipo_original": tipo_objeto(it["objeto"]), "categoria": None, "camada": f"camada_{it['camada']}",
               "posicao": list(it["posicao"]), "rotacao": _quat_xyz(*it["rotacao_rad"]),
               "propriedades": {"objeto_id": it["objeto_id"], "caminho_objeto": it["objeto"]}}
        lig = {k: v for k, v in it["ligacoes"].items() if v}
        if lig:
            ent["propriedades"]["ligacoes"] = lig
        entidades.append(ent)
    camadas = sorted({it["camada"] for it in inst_obj})
    return {"schema_version": "1.0", "gerado_por": "cew", "id_cena": f"{pasta}-{pp.stem}" if pasta else pp.stem, "nome": logico,
            "origem": logico, "estado": "bruta", "dimensao": "3d",
            "sistema_coordenadas": {"eixo_para_cima": "Y", "mao": "direita", "metros_por_unidade": 1.0},
            "geometria_origem": "*/" + "/".join(pp.with_suffix(".sm2").parts[-3:]),
            "camadas": [{"id": f"camada_{c}", "nome": f"camada {c}", "ordem": c, "visivel": True} for c in camadas],
            "entidades": entidades,
            "estatisticas": {"tipos": len({e["tipo_original"] for e in entidades})},
            "avisos": ["sistema de coordenadas igual ao do cena.glb (sem troca de mao): se o jogo for mao esquerda, cenario e objetos estao espelhados juntos"]}


def converter(dados: bytes, esc: Escritor, opcoes: dict) -> dict:
    topo = secoes(dados, "rm2/sm2")
    gid = ID_GRAFICOS_RM2 if ID_GRAFICOS_RM2 in topo else ID_GRAFICOS_SM2
    exigir(gid in topo, "sem secao de graficos (id 11 no .rm2, 6 no .sm2)")
    graf = secoes(topo[gid], "graficos")
    exigir(ID_TEXTURAS in graf, "graficos sem secao de texturas (id 0)")
    lista = itens(graf[ID_TEXTURAS], "texturas")
    pngs: dict[int, tuple[bytes, bool]] = {}
    for ident, x in lista:
        try:
            img = decodificar_textura(x)
        except ErroFormato as e:
            esc.avisar(f"textura {ident:#010x}: {e}")
            continue
        b = png_bytes(img)
        pngs[ident] = (b, img.tem_alfa)
        esc.gravar(f"texturas/{ident:08x}.png", b, "textura", "png", img.metadados("srgb"))
    exigir(pngs or not lista, "nenhuma textura decodificada")
    modelos_ok = 0
    rigidos = [par for k in IDS_RIGIDOS if k in graf for par in itens(graf[k], "modelos rigidos")]
    if ID_MATERIAIS in graf and ID_MODELOS in graf and rigidos:
        materiais = dict(itens(graf[ID_MATERIAIS], "materiais"))
        modelos = dict(itens(graf[ID_MODELOS], "modelos"))
        for rid, x in rigidos:
            try:
                r = LeitorBinario(x, "little")
                n = contagem_plausivel(r.u32_em(4), 4, len(x) - 8, "materiais do modelo rigido")
                exigir(len(x) == 12 + 4 * n, "modelo rigido com tamanho incoerente")
                mats = [r.u32_em(8 + 4 * k) for k in range(n)]
                mid = r.u32_em(8 + 4 * n)
                exigir(mid in modelos, f"modelo {mid:#010x} ausente")
                subs = decodificar_modelo(modelos[mid])
                exigir(any(s["tri"] for s in subs), "modelo sem triangulos")
                glb = montar_glb(f"{rid:08x}", subs, mats, materiais, pngs)
            except (ErroFormato, struct.error) as e:
                esc.avisar(f"modelo rigido {rid:#010x}: {e}")
                continue
            nv = sum(len(s["pos"]) for s in subs)
            nt = sum(len(s["tri"]) // 3 for s in subs)
            esc.gravar(f"modelos/{rid:08x}.glb", glb, "modelo", "glb", {"vertices": nv, "triangulos": nt, "extras": {"modelo": f"{mid:08x}"}})
            modelos_ok += 1
    skins_ok = 0
    if ID_SKINS in graf and ID_MATERIAIS in graf:
        materiais = dict(itens(graf[ID_MATERIAIS], "materiais"))
        lista_skins = itens(graf[ID_SKINS], "skins")
        blends = dict(itens(graf[5], "blend skins")) if 5 in graf and len(graf[5]) > 12 else {}
        esqueletos = esqueletos_das_skins(topo, {sid for sid, _ in lista_skins}) if gid == ID_GRAFICOS_RM2 else {}
        for sid, x in lista_skins:
            try:
                subs, mats = decodificar_skin(x)
                exigir(any(s["tri"] for s in subs), "skin sem triangulos")
                juntas, anims, blend_id = esqueletos.get(sid, (None, [], None))
                if juntas and max((j for s in subs for v in s["juntas"] for j in v), default=0) >= len(juntas):
                    esc.avisar(f"skin {sid:#010x}: indice de osso alem das {len(juntas)} juntas do OGI; sai sem esqueleto")
                    juntas, anims = None, []
                blend = None
                if juntas and blend_id is not None and blend_id in blends:
                    try:
                        blend = decodificar_blend_skin(blends[blend_id])
                        if max((j for s in blend[0] for v in s["juntas"] for j in v), default=0) >= len(juntas):
                            blend = None
                    except (ErroFormato, struct.error) as e:
                        esc.avisar(f"blend skin {blend_id:#010x}: {e}")
                glb = montar_glb(f"skin_{sid:08x}", subs, mats, materiais, pngs, juntas, anims, blend)
            except (ErroFormato, struct.error) as e:
                esc.avisar(f"skin {sid:#010x}: {e}")
                continue
            nv = sum(len(s["pos"]) for s in subs)
            nt = sum(len(s["tri"]) // 3 for s in subs)
            extras = {"skin": True, "pose": "ligacao"}
            if juntas:
                extras.update({"juntas": len(juntas), "animacoes": len(anims)})
            if blend:
                extras["rosto_blend_skin"] = {"submodelos": len(blend[0]), "formas": len(blend[0][0]["formas"]) if blend[0] else 0}
            esc.gravar(f"modelos/skin_{sid:08x}.glb", glb, "modelo", "glb", {"vertices": nv, "triangulos": nt, "extras": extras})
            skins_ok += 1
    n_obj = 0
    if gid == ID_GRAFICOS_RM2:
        inst_obj = instancias_objetos(topo)
        if inst_obj:
            nomes = {**_objetos_globais(opcoes), **nomes_objetos(topo)}
            for it in inst_obj:
                it["objeto"] = nomes.get(it["objeto_id"], f"objeto_{it['objeto_id']}")
            doc = {"schema_version": "1.0", "gerado_por": "cew", "convencao": "posicao nas unidades do jogo (mesmo espaco do cena.json do .sm2)",
                   "instancias": inst_obj}
            esc.gravar("instancias/instancias.json", json.dumps(doc, ensure_ascii=False, indent=1).encode("utf-8"), "dados", "json", {"instancias": len(inst_obj)})
            n_obj = len(inst_obj)
            cb = cena_bruta(inst_obj, opcoes)
            try:
                from cew.esquemas import validar

                validar(cb, "dados/cena")
            except ImportError:  # pragma: no cover - rodando fora do CEW
                pass
            esc.gravar("cena/cena_bruta.json", (json.dumps(cb, ensure_ascii=False, indent=1) + "\n").encode("utf-8"), "mapa", "cena_bruta", {"extras": {"entidades": len(cb["entidades"])}})
    n_cena = 0
    if gid == ID_GRAFICOS_SM2 and ID_CENARIO_SM2 in topo and ID_MATERIAIS in graf and ID_MODELOS in graf:
        materiais = dict(itens(graf[ID_MATERIAIS], "materiais"))
        modelos = dict(itens(graf[ID_MODELOS], "modelos"))
        rig_bytes = {rid: x for k in IDS_RIGIDOS if k in graf for rid, x in itens(graf[k], "modelos rigidos")}
        lod0 = modelos_especiais(graf.get(ID_ESPECIAIS_SM2), set(rig_bytes))
        inst = [(lod0.get(r_, r_), m) for r_, m in instancias_cenario(topo[ID_CENARIO_SM2], set(rig_bytes) | set(lod0))]
        modelos_rig: dict[int, tuple[list[dict], list[int]]] = {}
        for rid in {r_ for r_, _ in inst}:
            try:
                x = rig_bytes[rid]
                r = LeitorBinario(x, "little")
                n = contagem_plausivel(r.u32_em(4), 4, len(x) - 8, "materiais")
                mid = r.u32_em(8 + 4 * n)
                if mid in modelos:
                    modelos_rig[rid] = (decodificar_modelo(modelos[mid]), [r.u32_em(8 + 4 * k) for k in range(n)])
            except (ErroFormato, struct.error) as e:
                esc.avisar(f"cena: modelo rigido {rid:#010x}: {e}")
        inst = [(r_, m) for r_, m in inst if r_ in modelos_rig]
        if inst:
            doc = {"schema_version": "1.0", "gerado_por": "cew", "convencao": "matriz 4x4 coluna-maior (glTF), Y para cima, unidades do jogo",
                   "instancias": [{"modelo_rigido": f"{r_:08x}", "glb": f"modelos/{r_:08x}.glb", "matriz": [round(v, 6) for v in m]} for r_, m in inst]}
            esc.gravar("cena/cena.json", json.dumps(doc, ensure_ascii=False, indent=1).encode("utf-8"), "dados", "json", {"instancias": len(inst)})
            esc.gravar("cena/cena.glb", montar_cena("cena", inst, modelos_rig, materiais, pngs), "mapa", "glb", {"instancias": len(inst)})
            n_cena = len(inst)
    return {"texturas": len(pngs), "modelos": modelos_ok, "skins": skins_ok, "instancias_cena": n_cena, "instancias_objetos": n_obj}


if __name__ == "__main__":
    raise SystemExit(executar(INFO, converter))
