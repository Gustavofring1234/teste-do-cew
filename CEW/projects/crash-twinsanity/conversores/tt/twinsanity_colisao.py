"""tt.twinsanity.rm2 (secao 9) -> dados/colisao/<mundo>-<area>-<pedaco>.bin: a malha de colisao do jogo.

Conversor do projeto crash-twinsanity (skill 10), escrito pelo agente em 2026-11-29.

O jogo nao colide com o que desenha: a colisao e uma malha propria em cada .rm2 (secao 9), nas mesmas coordenadas
do .sm2 irmao. Plantas, folhas e enfeites nao estao nela. Estrutura (little-endian), conferida em beach.rm2
(409.116 bytes = 20 + 2041*32 + 1021*8 + 19368*8 + 11292*16):
  u32 ?, u32 n_gatilhos, u32 n_grupos, u32 n_triangulos, u32 n_vertices,
  n_gatilhos x (vec4 min, vec4 max)   (caixas da arvore de busca; o w guarda inteiros),
  n_grupos x (u32 n, u32 primeiro)    (faixas de triangulos),
  n_triangulos x u64: bits 0-17, 18-35, 36-53 = indices dos vertices, bits 54-63 = tipo de superficie,
  n_vertices x vec4 f32 (w = 1).
Em beach.rm2 todos os 19.368 triangulos tem indices validos e os vertices cobrem a mesma caixa do beach.sm2.

Saida (.bin, little-endian): u32 n; n x 9 f32 (triangulo); n x u16 (superficie).

Tipos de superficie: Startup/Default.rm2, camada 7 subsecao 5, 28 itens de 114 bytes, lidos como em FUN_0027e5d0:
  u32 flags (+8 na memoria), 11 u16 (id, sons/particulas de passo...), 10 f32, 16 + 32 bytes. A tabela vai para
  DAT_003bd890 (0x90 por tipo; FUN_00281e00 = &tabela[tri >> 54]). As consultas de colisao (FUN_0027eba0/0027edf0)
  testam flags & mascara de quem colide; FUN_0024a028 so empurra para fora quando (flags >> 6) & 1 - sem o bit 6 o
  contato e registrado (respingo) e o corpo passa. Logo `solido_jogador` = flags & 0x40. Sem o bit: 5, 12 (agua, com
  particulas de respingo), 20, 24, 26. O tipo 27 (so o bit 0x40) sao as barreiras invisiveis: paredes verticais sem
  malha desenhada. Sai em superficies.json.
Superficies que MATAM (Atualizacao 18): bit 9 dos flags + dano 100 no bloco de efeito (+0x40) -> campo "mortal".
Uso: python twinsanity_colisao.py <pasta_extraida (contem Levels/)> <pasta_saida (web/dados/colisao)>
"""

from __future__ import annotations

import collections
import json
import struct
import sys
from pathlib import Path

ID_COLISAO = 9


def secoes(b: bytes) -> dict[int, bytes]:
    _, n, _ = struct.unpack_from("<III", b, 0)
    out = {}
    for i in range(n):
        o, t, ident = struct.unpack_from("<III", b, 12 + i * 12)
        out[ident] = b[o:o + t]
    return out


def colisao(s: bytes) -> tuple[list[tuple[float, ...]], list[int]]:
    _, ng, ngr, nt, nv = struct.unpack_from("<5I", s, 0)
    o_tri = 20 + ng * 32 + ngr * 8
    o_v = o_tri + nt * 8
    if o_v + nv * 16 != len(s):
        raise ValueError(f"secao 9: tamanho {len(s)} != {o_v + nv * 16}")
    vs = [struct.unpack_from("<3f", s, o_v + 16 * i) for i in range(nv)]
    tris, sup = [], []
    m = (1 << 18) - 1
    for i in range(nt):
        (a,) = struct.unpack_from("<Q", s, o_tri + 8 * i)
        idx = (a & m, (a >> 18) & m, (a >> 36) & m)
        if max(idx) >= nv:
            raise ValueError(f"triangulo {i}: indice fora ({idx}, {nv} vertices)")
        tris.append(vs[idx[0]] + vs[idx[1]] + vs[idx[2]])
        sup.append(a >> 54)
    return tris, sup


def superficies(default_rm2: Path) -> list[dict]:
    camada7 = secoes(secoes(default_rm2.read_bytes())[7])
    x = camada7[5]
    _, n, _ = struct.unpack_from("<III", x, 0)
    out = []
    for i in range(n):
        o, t, ident = struct.unpack_from("<III", x, 12 + 12 * i)
        it = x[o:o + t]
        if len(it) != 114:
            raise ValueError(f"superficie {ident}: {len(it)} bytes (esperado 114)")
        (flags,) = struct.unpack_from("<I", it, 0)
        # bit 9 = "tem efeito de contato": FUN_00135af8/FUN_00135c58 chamam FUN_00140958(corpo, superficie + 0x40) so quando
        # (flags >> 9) & 1. O bloco +0x40 (32 B, FUN_0027e5d0) = vec4 + u32 mascara do efeito (disco 98) + u8 dano (disco 102).
        # Os 5 tipos com bit 9 (3, 4, 5, 23, 26) sao os unicos com dano = 100 (fundo do mar, buracos, perigos de fase).
        (mascara_efeito,) = struct.unpack_from("<I", it, 98)
        dano = it[102]
        out.append({"id": ident, "flags": flags, "solido_jogador": bool(flags & 0x40),
                    "efeito_contato": bool(flags >> 9 & 1), "efeito_mascara": mascara_efeito, "dano": dano,
                    "mortal": bool(flags >> 9 & 1) and dano >= 100,
                    "u16": list(struct.unpack_from("<11H", it, 4)), "f32": [round(v, 6) for v in struct.unpack_from("<10f", it, 26)]})
    return out


def nome_saida(rel: Path) -> str:
    return "-".join(rel.with_suffix("").parts[1:]).lower() + ".bin"   # Levels/Earth/Hub/beach.rm2 -> earth-hub-beach.bin


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__)
        return 2
    extraido, saida = Path(argv[0]), Path(argv[1])
    saida.mkdir(parents=True, exist_ok=True)
    indice, sup_total, n_arq = {}, collections.Counter(), 0
    for f in sorted(extraido.glob("Levels/**/*.rm2")):
        rel = f.relative_to(extraido)
        s = secoes(f.read_bytes()).get(ID_COLISAO)
        if not s:
            continue
        tris, sup = colisao(s)
        b = struct.pack("<I", len(tris)) + b"".join(struct.pack("<9f", *t) for t in tris) + struct.pack(f"<{len(sup)}H", *sup)
        nome = nome_saida(rel)
        (saida / nome).write_bytes(b)
        chave = str(rel.with_suffix("")).lower().replace("/", "\\")
        indice[chave] = {"arquivo": f"dados/colisao/{nome}", "triangulos": len(tris), "superficies": dict(collections.Counter(sup))}
        sup_total.update(sup)
        n_arq += 1
    sups = superficies(extraido / "Startup/Default.rm2")
    (saida / "superficies.json").write_text(json.dumps({"schema_version": "1.0", "gerado_por": "cew",
        "fonte": "Startup/Default.rm2 camada 7 subsecao 5; regra do solido em FUN_0024a028 (bit 6)",
        "superficies": sups}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("nao solidas para o jogador:", [x["id"] for x in sups if not x["solido_jogador"]])
    (saida / "indice.json").write_text(json.dumps({"schema_version": "1.0", "gerado_por": "cew",
        "conversor": "projeto:conversores/tt/twinsanity_colisao.py",
        "formato": "u32 n; n x 9 f32 (triangulo, coordenadas do pedaco = .sm2); n x u16 (tipo de superficie)",
        "pedacos": indice}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{n_arq} pedacos com colisao; {sum(v['triangulos'] for v in indice.values())} triangulos; superficies: {dict(sup_total.most_common())}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
