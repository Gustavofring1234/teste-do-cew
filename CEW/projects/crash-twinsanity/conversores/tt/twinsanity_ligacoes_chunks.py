"""tt.twinsanity.sm2 (secao 5) -> dados/mapas/ligacoes.json: como os pedacos de mapa (chunks) se encaixam.

Conversor do projeto crash-twinsanity (skill 10), escrito pelo agente em 2026-11-29.

Um lugar do jogo e montado com varios .sm2, como um quebra-cabeca: cada .sm2 tem as proprias coordenadas
e a secao 5 lista os vizinhos com a matriz que os encaixa. Estrutura (little-endian), conferida nos 134 .sm2
(todas as secoes consumidas ate o ultimo byte):
  u32 n; n x ligacao:
    u32 tipo (0 normal, 1 e 3 com bloco de oclusao, 2 visto em beach->bossarea), u32 n_nome, nome
    ("levels\\earth\\hub\\huba", sem extensao), u32 flags,
    16 f32 matriz A, 16 f32 matriz B (linha a linha, translacao em [12..14]; B e a inversa de A),
    se flags & 0x80000: 4 x vec4 parede de carregamento (quadrilatero na fronteira, nas coordenadas do pedaco atual),
    se tipo 1 ou 3: bloco de oclusao (u32 0, 12 u16 de cabecalho/offsets, vertices, planos, tabela de faces)
    - pulado ate o inicio da proxima ligacao.
Qual matriz encaixa o vizinho: B (`matriz`), aplicada como p_atual = B * p_vizinho (three.js: Matrix4.fromArray(B)).
Evidencias: a parede de beach->hubc fica em x = 121,6 e o hubc encaixado com B comeca em x = 122 (com A cai do lado
oposto); beach->bossarea: parede em z = 51,2, bossarea com B comeca em z = 51. Em Earth/Hub, compondo
M_filho = M_pai * B, 19 das 23 arestas redundantes do grafo fecham com diferenca 0,00; as 4 que nao fecham ligam
o fundo `alwayson` (cada pedaco o posiciona do seu jeito) e o barco `hubboat1` (transicao).

Montagem (`montagens`): para cada pedaco raiz, busca em largura pelos vizinhos da mesma pasta (mesmo mundo/area),
compondo as matrizes; `alwayson` so entra quando ligado direto a raiz; a primeira matriz encontrada vale e
as arestas que nao fecham (> 0,1 m) ficam em `conflitos`; o pedaco de destino de uma aresta assim (fora o
fundo `alwayson`) vai para `excluidos` e a busca e refeita sem ele (o barco hubboat1 e um oceano que cobriria o hub).
Uso: python twinsanity_ligacoes_chunks.py <pasta_extraida (contem Levels/)> <asset_manifest.json> <saida.json>
"""

from __future__ import annotations

import json
import struct
import sys
from collections import deque
from pathlib import Path

FLAG_PAREDE = 0x80000


def secoes(b: bytes) -> dict[int, bytes]:
    _, n, _ = struct.unpack_from("<III", b, 0)
    out = {}
    for i in range(n):
        o, t, ident = struct.unpack_from("<III", b, 12 + i * 12)
        out[ident] = b[o:o + t]
    return out


def _inicio_ligacao(s: bytes, q: int) -> bool:
    if q + 15 > len(s):
        return False
    tipo, n = struct.unpack_from("<II", s, q)
    return tipo in (0, 1, 2, 3) and 4 < n < 80 and s[q + 8:q + 15].lower() == b"levels\\"


def ligacoes(s: bytes) -> list[dict]:
    p = 0
    (n,) = struct.unpack_from("<I", s, p)
    p += 4
    out = []
    for _ in range(n):
        tipo, ln = struct.unpack_from("<II", s, p)
        p += 8
        nome = s[p:p + ln].decode("latin-1").lower()
        p += ln
        (flags,) = struct.unpack_from("<I", s, p)
        p += 4
        a = struct.unpack_from("<16f", s, p)
        b = struct.unpack_from("<16f", s, p + 64)
        p += 128
        parede = None
        if flags & FLAG_PAREDE:
            w = struct.unpack_from("<16f", s, p)
            parede = [list(w[i:i + 3]) for i in range(0, 16, 4)]
            p += 64
        extra = 0
        if tipo in (1, 3):
            q = p
            while q < len(s) and not _inicio_ligacao(s, q):
                q += 1
            extra, p = q - p, q
        out.append({"alvo": nome, "tipo": tipo, "flags": flags, "matriz": list(b), "matriz_inversa": list(a),
                    "parede": parede, "bytes_oclusao": extra})
    if p != len(s):
        raise ValueError(f"secao 5: sobraram {len(s) - p} bytes")
    return out


# ---------------------------------------------------------------- matrizes (coluna-maior como o three.js)
def mul(x: list[float], y: list[float]) -> list[float]:
    return [sum(x[k * 4 + r] * y[c * 4 + k] for k in range(4)) for c in range(4) for r in range(4)]


def _dist_t(x: list[float], y: list[float]) -> float:
    return sum((x[12 + i] - y[12 + i]) ** 2 for i in range(3)) ** 0.5


IDENT = [1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0]


def pasta(chave: str) -> str:
    return chave.rsplit("\\", 1)[0]


def montar(raiz: str, grafo: dict[str, list[dict]]) -> dict:
    """Busca em largura; um pedaco cuja posicao depende do caminho (transicao, ex.: o barco hubboat1) sai da
    montagem estatica e a busca e refeita sem ele."""
    excluidos: list[dict] = []
    while True:
        r = _bfs(raiz, grafo, {e["chunk"] for e in excluidos})
        novos = [c for c in r["conflitos"] if not c["para"].endswith("\\alwayson") and c["para"] != raiz]
        if not novos:
            r["excluidos"] = excluidos
            return r
        excluidos += [{"chunk": c["para"], "motivo": f"posicao depende do caminho ({c['de']}: {c['diferenca_m']} m)"} for c in novos]


def _bfs(raiz: str, grafo: dict[str, list[dict]], fora: set[str]) -> dict:
    mats = {raiz: IDENT}
    via = {raiz: None}
    fila = deque([raiz])
    conflitos = []
    while fila:
        a = fila.popleft()
        for l in grafo.get(a, []):
            alvo = l["alvo"]
            if pasta(alvo) != pasta(raiz) or alvo not in grafo or alvo in fora:
                continue
            fundo = alvo.endswith("\\alwayson")
            if fundo and a != raiz:
                continue
            m = mul(mats[a], l["matriz"])
            if alvo not in mats:
                mats[alvo], via[alvo] = m, a
                if not fundo:
                    fila.append(alvo)
            elif (d := _dist_t(m, mats[alvo])) > 0.1:
                conflitos.append({"de": a, "para": alvo, "diferenca_m": round(d, 2)})
    return {"pecas": [{"chunk": k, "via": via[k], "matriz": [round(v, 6) for v in m]} for k, m in mats.items()],
            "conflitos": conflitos}


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__)
        return 2
    extraido, man, saida = Path(argv[0]), Path(argv[1]), Path(argv[2])
    manifesto = json.loads(man.read_text(encoding="utf-8"))
    por_origem, cenas = {}, {}
    for a in manifesto["assets"]:
        c = (a.get("origem") or {}).get("caminho", "")
        chave = c.split("!/")[-1][:-4].lower().replace("/", "\\")
        if a["tipo"] == "mapa" and c.endswith(".sm2"):
            por_origem[chave] = a["id"]
        elif a["caminho_web"].startswith("dados/cenas/") and c.endswith(".rm2"):
            cenas[chave] = a["id"]  # entidades do pedaco (skill 08), mesmas coordenadas do .sm2 irmao
    grafo, chunks = {}, {}
    for f in sorted(extraido.glob("Levels/**/*.sm2")):
        chave = str(f.relative_to(extraido))[:-4].lower().replace("/", "\\")
        s = secoes(f.read_bytes()).get(5)
        grafo[chave] = ligacoes(s) if s else []
        chunks[chave] = {"asset_id": por_origem.get(chave), "cena_asset_id": cenas.get(chave), "ligacoes": grafo[chave]}
    doc = {"schema_version": "1.0", "gerado_por": "cew", "conversor": "projeto:conversores/tt/twinsanity_ligacoes_chunks.py",
           "convencao": "p_raiz = matriz * p_chunk; matriz coluna-maior (THREE.Matrix4.fromArray); 1 unidade = 1 m, Y para cima",
           "chunks": chunks, "montagens": {k: montar(k, grafo) for k in grafo}}
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    sem = [k for k, v in chunks.items() if not v["asset_id"]]
    print(f"{len(chunks)} chunks, {sum(len(v) for v in grafo.values())} ligacoes, sem GLB: {len(sem)} {sem[:5]}")
    praia = doc["montagens"].get("levels\\earth\\hub\\beach")
    if praia:
        print("beach:", [p["chunk"].rsplit("\\", 1)[-1] for p in praia["pecas"]], "conflitos:", praia["conflitos"], "excluidos:", praia["excluidos"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
