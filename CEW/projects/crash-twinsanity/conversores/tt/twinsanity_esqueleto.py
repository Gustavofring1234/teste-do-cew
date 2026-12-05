"""Esqueleto (OGI, .rm2 secao 10/3) e animacoes (secao 10/2) do Crash Twinsanity -> skin + clipes no GLB.

Modulo do projeto crash-twinsanity (skill 10), escrito pelo agente em 2026-11-29. Usado por twinsanity_rm2_to_web.py.

Formatos (little-endian), conferidos em Levels/Earth/Hub/beach.rm2 (OGI 0 = Crash, 51 juntas) - detalhes em
especificacoes/tt.twinsanity.rm2.md:
  OGI: 16 bytes de cabecalho (byte 0 = n juntas, 1 = n pontos de saida, 2 = n juntas de reacao, 6 = tem skin),
    2 vec4 (caixa min/max), depois n juntas de 100 bytes:
      u32 indice de reacao (255 = nenhum), u32 indice, u32 pai (255 = raiz), u32 n filhos, u32 ?,
      vec4 T1 = translacao local, vec4 T2 = posicao mundial na ligacao, quat Q1 = rotacao local na ligacao,
      quat Q2 = rotacao mundial na ligacao, quat Q3 = base das rotacoes aditivas (quaternions x, y, z, w).
    Conferido: T2 = T2(pai) + Q2(pai) * T1 e Q2 = Q2(pai) * Q1 (erro < 2e-6 nas 51 juntas).
  Skin: o indice do osso de cada peso (bits baixos / 4) e o indice da junta no OGI (Crash usa 1..50).
  Animacao: u32 bits (fps = bits >> 18 & 0x1f), u32 empacotado (juntas = & 0x7f, estaticos = (>>10 & 0xffe) / 2,
    componentes por quadro = >> 22), u16 n quadros; juntas x 8 bytes (u16 flags, u16 mascara, u16 indice estatico,
    s16 indice animado); estaticos s16; quadros x componentes s16.
    Mascara: 9 canais (Tx Ty Tz, Rx Ry Rz, Sx Sy Sz), bit 1 = valor estatico, 0 = vem do quadro.
    T e S em ponto fixo 4.12 (4096 = 1,0); R em 4096 = volta inteira, R = Rz * Ry * Rx.
    Flag 0x1000 = rotacao aditiva: local = Q3 * R. Conferido: o quadro de ligacao das animacoes reproduz Q1
    (ex.: junta 5 do Crash, Q3^-1 * Q1 = Rx(2048) e a animacao traz Rx = 2047).
  Fontes: leitura dos dados + Twinsanity Editor (Smartkin, MIT): Animation.cs, GraphicsInfo.cs.
"""

from __future__ import annotations

import math
import struct

TAM_JUNTA = 100
SEM = 255
ADITIVA = 0x1000


def _qmul(a, b):
    x1, y1, z1, w1 = a
    x2, y2, z2, w2 = b
    return (w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
            w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2)


def _qnorm(q):
    m = math.sqrt(sum(c * c for c in q)) or 1.0
    return tuple(c / m for c in q)


def _qeixo(eixo: int, ang: float):
    q = [0.0, 0.0, 0.0, math.cos(ang / 2)]
    q[eixo] = math.sin(ang / 2)
    return tuple(q)


def _qrot(q, v):
    x, y, z, w = q
    ux = y * v[2] - z * v[1] + w * v[0]
    uy = z * v[0] - x * v[2] + w * v[1]
    uz = x * v[1] - y * v[0] + w * v[2]
    return (v[0] + 2 * (y * uz - z * uy), v[1] + 2 * (z * ux - x * uz), v[2] + 2 * (x * uy - y * ux))


def ler_juntas(ogi: bytes) -> list[dict] | None:
    """Juntas de um OGI, ou None se o registro nao confere (indices fora de ordem, pai depois do filho)."""
    if len(ogi) < 0x30:
        return None
    n = ogi[0]
    if n == 0 or 0x30 + n * TAM_JUNTA > len(ogi):
        return None
    juntas = []
    for k in range(n):
        p = 0x30 + k * TAM_JUNTA
        reacao, idx, pai, nfilhos = struct.unpack_from("<4I", ogi, p)
        f = struct.unpack_from("<21f", ogi, p + 16)
        if idx != k or not (pai == SEM or pai < k) or (pai == SEM) != (k == 0):
            return None
        q1, q2, q3 = (_qnorm(f[9:13]), _qnorm(f[13:17]), _qnorm(f[17:21]))
        if not all(all(math.isfinite(c) for c in v) for v in (f[1:4], f[5:8], q1, q2, q3)):
            return None
        juntas.append({"pai": None if pai == SEM else pai, "t_local": f[1:4], "t_mundo": f[5:8],
                       "q_local": q1, "q_mundo": q2, "q_base": q3})
    return juntas


def matriz_inversa_ligacao(j: dict) -> list[float]:
    """Inversa de (T2, Q2) em coluna-maior (glTF)."""
    x, y, z, w = j["q_mundo"]
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    t = j["t_mundo"]
    rt = [[r[c][l] for c in range(3)] for l in range(3)]  # transposta
    ti = [-sum(rt[l][c] * t[c] for c in range(3)) for l in range(3)]
    m = []
    for c in range(3):
        m += [rt[0][c], rt[1][c], rt[2][c], 0.0]
    return m + [ti[0], ti[1], ti[2], 1.0]


def ler_animacao(x: bytes) -> dict | None:
    if len(x) < 10:
        return None
    bits, emp, nq = struct.unpack_from("<IIH", x, 0)
    nj, ne, nc = emp & 0x7F, ((emp >> 10) & 0xFFE) // 2, emp >> 22
    fps = (bits >> 18) & 0x1F or 25
    fim = 10 + 8 * nj + 2 * ne + 2 * nc * nq
    if nj == 0 or fim > len(x):
        return None
    juntas = [struct.unpack_from("<HHHh", x, 10 + 8 * k) for k in range(nj)]
    est = struct.unpack_from(f"<{ne}h", x, 10 + 8 * nj)
    p = 10 + 8 * nj + 2 * ne
    quadros = [struct.unpack_from(f"<{nc}h", x, p + 2 * nc * q) for q in range(nq)] if nc else [()] * max(nq, 1)
    for flags, masc, ie, ia in juntas:
        n_est = bin(masc & 0x1FF).count("1")
        if ie + n_est > ne or (n_est < 9 and (ia < 0 or ia + 9 - n_est > nc)):
            return None
    return {"fps": fps, "juntas": juntas, "estaticos": est, "quadros": quadros}


def pose_local(anim: dict, esq: list[dict], quadro: int) -> list[tuple]:
    """(translacao, rotacao quaternion, escala) local de cada junta num quadro."""
    q = anim["quadros"][quadro]
    est = anim["estaticos"]
    saida = []
    for k, (flags, masc, ie, ia) in enumerate(anim["juntas"]):
        v = []
        for c in range(9):
            if masc >> c & 1:
                v.append(est[ie]); ie += 1
            else:
                v.append(q[ia]); ia += 1
        t = tuple(a / 4096 for a in v[0:3])
        ang = [a * 2 * math.pi / 4096 for a in v[3:6]]
        r = _qmul(_qeixo(2, ang[2]), _qmul(_qeixo(1, ang[1]), _qeixo(0, ang[0])))
        if flags & ADITIVA and k < len(esq):
            r = _qmul(esq[k]["q_base"], r)
        saida.append((t, _qnorm(r), tuple(a / 4096 for a in v[6:9])))
    return saida


def adicionar_esqueleto(g, juntas: list[dict], nome: str) -> tuple[int, list[int]]:
    """Cria os nos das juntas e o skin glTF; devolve (indice do skin, nos das juntas)."""
    nos = []
    for k, j in enumerate(juntas):
        nos.append(g.no(f"{nome}_j{k}", na_cena=False))
        no = g.doc["nodes"][nos[-1]]
        no["translation"] = [float(c) for c in j["t_local"]]
        no["rotation"] = [float(c) for c in j["q_local"]]
    for k, j in enumerate(juntas):
        if j["pai"] is not None:
            g.doc["nodes"][nos[j["pai"]]].setdefault("children", []).append(nos[k])
    g.doc["scenes"][0]["nodes"].append(nos[0])
    ibm = [v for j in juntas for v in matriz_inversa_ligacao(j)]
    acc = _acc_mat4(g, ibm)
    skins = g._lista("skins")
    skins.append({"name": nome, "joints": nos, "skeleton": nos[0], "inverseBindMatrices": acc})
    return len(skins) - 1, nos


def _acc_mat4(g, valores: list[float]) -> int:
    dados = struct.pack(f"<{len(valores)}f", *valores)
    accs = g._lista("accessors")
    accs.append({"bufferView": g._anexar(dados), "componentType": 5126, "count": len(valores) // 16, "type": "MAT4"})
    return len(accs) - 1


def accessor_juntas(g, indices: list[tuple[int, int, int, int]]) -> int:
    planos = [i for v in indices for i in v]
    dados = struct.pack(f"<{len(planos)}H", *planos)
    accs = g._lista("accessors")
    accs.append({"bufferView": g._anexar(dados, 34962), "componentType": 5123, "count": len(indices), "type": "VEC4"})
    return len(accs) - 1


def adicionar_animacao(g, nome: str, anim: dict, juntas: list[dict], nos: list[int], extras: dict | None = None) -> int | None:
    nq = len(anim["quadros"])
    n = min(len(juntas), len(anim["juntas"]))
    poses = [pose_local(anim, juntas, f) for f in range(nq)]
    tempos = [f / anim["fps"] for f in range(nq)]
    if nq == 1:  # pose unica: dois quadros iguais para o clipe ter duracao
        poses.append(poses[0]); tempos.append(1 / anim["fps"])
    entrada = g.accessor_float(tempos, "SCALAR", alvo=None, min_max=True)
    samplers, canais = [], []

    def canal(no: int, caminho: str, valores: list, tipo: str):
        samplers.append({"input": entrada, "output": g.accessor_float(valores, tipo, alvo=None), "interpolation": "LINEAR"})
        canais.append({"sampler": len(samplers) - 1, "target": {"node": no, "path": caminho}})

    for k in range(n):
        ts = [p[k][0] for p in poses]
        rs = [p[k][1] for p in poses]
        ss = [p[k][2] for p in poses]
        for i in range(1, len(rs)):  # continuidade do quaternion (evita volta longa na interpolacao)
            if sum(a * b for a, b in zip(rs[i - 1], rs[i])) < 0:
                rs[i] = tuple(-c for c in rs[i])
        canal(nos[k], "rotation", rs, "VEC4")
        if any(max(abs(t[c] - juntas[k]["t_local"][c]) for c in range(3)) > 1e-4 for t in ts):
            canal(nos[k], "translation", ts, "VEC3")
        if any(abs(c - 1.0) > 1e-4 for s in ss for c in s):
            canal(nos[k], "scale", ss, "VEC3")
    anims = g._lista("animations")
    a = {"name": nome, "samplers": samplers, "channels": canais}
    if extras:
        a["extras"] = extras
    anims.append(a)
    return len(anims) - 1


def ids_skin_blend(ogi: bytes) -> tuple[int | None, int | None]:
    """Ids da skin e da blend skin do OGI: depois das juntas (100 B), pontos de saida (72 B), modelos rigidos
    (n bytes + n u32) e uma matriz 4x4 por junta; byte 6 = tem skin, byte 7 = tem blend skin. Conferido no Crash:
    skin 0x2fcaa8ac em 0x23f4, blend 0xa0bff7c4 logo depois."""
    if len(ogi) < 0x30:
        return None, None
    nj, ne, nm, tem_skin, tem_blend = ogi[0], ogi[1], ogi[5], ogi[6], ogi[7]
    p = 0x30 + 100 * nj + 72 * ne + 5 * nm + 64 * nj
    skin = blend = None
    if tem_skin and p + 4 <= len(ogi):
        skin = struct.unpack_from("<I", ogi, p)[0]
        p += 4
    if tem_blend and p + 4 <= len(ogi):
        blend = struct.unpack_from("<I", ogi, p)[0]
    return skin, blend
