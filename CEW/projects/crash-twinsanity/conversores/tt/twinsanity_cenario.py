"""Cabecalho do cenario do Crash Twinsanity (.sm2 secao 0) -> skydome e luzes da fase (dados/cenario/<pedaco>.json).

Modulo do projeto crash-twinsanity (skill 10), escrito pelo agente em 2026-11-29. Fonte cruzada: Twinsanity Editor
(Smartkin, MIT), Twinsanity/Items/SceneryData.cs e Graphics/Skydome.cs. Conferido em Earth/Hub (beach, huba, alwayson).

Secao 0: u32 bits (0x10000 = tem skydome, 0x20000 = tem luzes), u32 n + nome do pedaco, u32 ?, u32 (0x160a = arvore do
cenario), u8 ?, [u32 id do skydome], [0x400 bytes, 5 u32: total, n ambiente, n direcional, n pontual, n negativa,
luzes]. Luz base (72 B): 4 bytes de flags, f32 raio, f32 R, G, B, ?, vec4 posicao, vec4 caixa min, vec4 caixa max.
Direcional: base + vec4 direcao + u16. Pontual: base + u16. Negativa: base + vec4 + 2 f32 + 2 u32 + 2 u16.
Skydome (sm2 graficos/8, id = o do cabecalho): u32 ?, u32 n, n ids de modelo rigido (graficos/6 do mesmo .sm2).
Praia: ambiente 0,333 cinza; direcional quente (0,558; 0,442; 0) de cima (0,38; 0,82; 0,43); direcional fria
(0,24; 0,26; 0,50) lateral; skydome 0xca9a682f com 8 malhas.
"""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path


def _secoes(b: bytes) -> dict[int, bytes]:
    _, n, _ = struct.unpack_from("<III", b, 0)
    out = {}
    for i in range(n):
        o, t, ident = struct.unpack_from("<III", b, 12 + 12 * i)
        out[ident] = b[o:o + t]
    return out


def _r(v: float) -> float:
    return round(v, 5)


def ler_cenario(sm2: bytes) -> dict:
    top = _secoes(sm2)
    x = top[0]
    bits, n = struct.unpack_from("<II", x, 0)
    p = 8
    nome = x[p:p + n].decode("latin-1")
    p += n + 8 + 1
    sky = None
    if bits & 0x10000:
        sky = struct.unpack_from("<I", x, p)[0]
        p += 4
    luzes = {"ambiente": [], "direcional": [], "pontual": [], "negativa": []}
    if bits & 0x20000:
        p += 0x400
        _tot, na, nd, npt, nn = struct.unpack_from("<5I", x, p)
        p += 20

        def base() -> dict:
            nonlocal p
            raio, r, g, b, _u = struct.unpack_from("<5f", x, p + 4)
            pos = struct.unpack_from("<3f", x, p + 24)
            d = {"flags": x[p:p + 4].hex(), "raio": _r(raio), "cor": [_r(r), _r(g), _r(b)], "posicao": [_r(c) for c in pos]}
            p += 72
            return d

        for _ in range(na):
            luzes["ambiente"].append(base())
        for _ in range(nd):
            d = base()
            d["direcao"] = [_r(c) for c in struct.unpack_from("<3f", x, p)]
            p += 18
            luzes["direcional"].append(d)
        for _ in range(npt):
            d = base()
            p += 2
            luzes["pontual"].append(d)
        for _ in range(nn):
            d = base()
            p += 32
            luzes["negativa"].append(d)
    skydome = []
    if sky is not None:
        graf = _secoes(top[6])
        if 8 in graf and len(graf[8]) > 12:
            itens = _secoes(graf[8])
            if sky in itens:
                s = itens[sky]
                k = struct.unpack_from("<I", s, 4)[0]
                skydome = [f"{v:08x}" for v in struct.unpack_from(f"<{k}I", s, 8)]
    return {"pedaco": nome, "skydome_id": f"{sky:08x}" if sky is not None else None, "skydome_modelos": skydome, "luzes": luzes}


TIPOS_CAMERA = {3: None, 0xA19: "chefe", 0x1C02: "ponto", 0x1C03: "linha", 0x1C04: "trilho", 0x1C05: "principal", 0x1C06: "spline",
                0x1C09: "braco", 0x1C0B: "ponto2", 0x1C0C: "orbita", 0x1C0D: "linha2", 0x1C0E: "chaveada", 0x1C0F: "zona"}
VAZIO_U32, VOLTA = 0xCDCDCDCD, 65536


def ler_cameras(rm2: bytes) -> list[dict]:
    """Cameras das camadas do .rm2 (secoes 0..7, subsecao 8): zonas (caixa orientada) com pitch/yaw/distancia/mistura.
    Layout do Camera.cs (Twinsanity Editor); 0xCDCDCDCD = nao definido (usa o padrao). Angulos: 65536 = volta.
    So o registro base (tipos 3/3) e decodificado; com sub-camera (trilho, spline...) os campos base valem igual."""
    top = _secoes(rm2)
    saida = []
    for camada in range(8):
        if camada not in top:
            continue
        try:
            sub = _secoes(top[camada])
        except struct.error:
            continue
        if 8 not in sub or len(sub[8]) <= 12:
            continue
        for cid, x in _secoes(sub[8]).items():
            p = 12
            rot = struct.unpack_from("<4f", x, p)
            pos = struct.unpack_from("<3f", x, p + 16)
            tam = struct.unpack_from("<3f", x, p + 32)
            p += 48
            _n0, n, _sh = struct.unpack_from("<iiI", x, p)
            p += 12 + 2 * n
            _flags, _sw = struct.unpack_from("<IH", x, p)
            blend = struct.unpack_from("<f", x, p + 6)[0]
            p += 10 + 32
            brutos = struct.unpack_from("<4I", x, p + 16)    # pitch inicio/fim (u32), yaw inicio/fim (i32 como u32)
            dist = struct.unpack_from("<2f", x, p + 32)
            t1, t2 = struct.unpack_from("<II", x, p + 64)

            def ang(u):
                if u == VAZIO_U32:
                    return None
                v = u - (1 << 32) if u >= 1 << 31 else u
                return round(v * 360 / VOLTA, 3)

            def f(v):
                return None if struct.pack("<f", v) == b"\xcd\xcd\xcd\xcd" or v != v else round(v, 4)

            saida.append({"id": cid, "camada": camada, "rotacao": [round(c, 5) for c in rot], "posicao": [round(c, 4) for c in pos],
                          "meia_dimensao": [round(c, 4) for c in tam], "mistura_s": f(blend),
                          "pitch_graus": ang(brutos[0]), "yaw_graus": ang(brutos[2]), "distancia_m": f(dist[0]),
                          "tipo": TIPOS_CAMERA.get(t1, hex(t1)), "tipo2": TIPOS_CAMERA.get(t2, hex(t2))})
    return saida


def main_cameras(argv: list[str]) -> int:
    ent, saida = map(Path, argv)
    cams = ler_cameras(ent.read_bytes())
    doc = {"schema_version": "1.0", "gerado_por": "cew", "conversor": "projeto:conversores/tt/twinsanity_cenario.py",
           "fonte": ent.name, "convencao": "zona = caixa orientada (quaternion x,y,z,w; posicao; meia dimensao) nas coordenadas "
           "do .rm2; com o jogador dentro, a camera vai para pitch/yaw/distancia em mistura_s; null = padrao do jogo",
           "cameras": cams}
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(doc, ensure_ascii=False, indent=1, allow_nan=False) + "\n", encoding="utf-8")
    print(f"{ent.name}: {len(cams)} cameras -> {saida}")
    return 0


def main(argv: list[str]) -> int:
    if argv and argv[0] == "--cameras":
        return main_cameras(argv[1:])
    if len(argv) != 2:
        print("uso: python twinsanity_cenario.py <pedaco.sm2> <saida.json>", file=sys.stderr)
        return 2
    ent, saida = map(Path, argv)
    doc = {"schema_version": "1.0", "gerado_por": "cew", "conversor": "projeto:conversores/tt/twinsanity_cenario.py",
           "fonte": ent.name, "convencao": "cores das luzes em float do jogo (no GS, x255/128 = fator sobre a textura); "
           "direcao da luz direcional = vetor para a luz; skydome = ids de modelo rigido do mesmo .sm2",
           **ler_cenario(ent.read_bytes())}
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(doc, ensure_ascii=False, indent=1, allow_nan=False) + "\n", encoding="utf-8")
    print(f"{ent.name}: skydome {doc['skydome_id']} ({len(doc['skydome_modelos'])} malhas), "
          f"luzes {', '.join(f'{k} {len(v)}' for k, v in doc['luzes'].items())} -> {saida}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
