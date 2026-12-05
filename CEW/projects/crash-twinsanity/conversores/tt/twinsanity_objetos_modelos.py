"""tt.twinsanity.rm2 -> dados/objetos/<fase>.json: vinculo objeto da fase -> OGI -> modelo 3D (skin ou rigido).

Conversor do projeto crash-twinsanity (skill 04/08), escrito pelo agente em 2026-11-21.

Estrutura (little-endian), conferida em Levels/Earth/Hub/beach.rm2 e Startup/Default.rm2:
  secao 10/0 (objetos): item = u32 flags1, u32 flags2, u32 ?, u32 n_nome, nome, u32 n_slots, n_slots x u32,
    depois listas [u32 n][n x u16]; a PRIMEIRA lista sao os ids de OGI (65535 = vazio). Ex.: act_CRASH tem
    104 entradas comecando pelo OGI 0; act_EARTH_WORM9 -> OGI 272; act_GLOBAL_CRAB -> OGI 40.
  secao 10/3 (OGI, "object graphics info"): referencias u32 a ids de skin (graficos/4) e de modelo rigido
    (graficos/3). Ex.: OGI 0 -> skin 2fcaa8ac (Crash); OGI 272 -> skin 00288c6b (minhoca).
    OGIs de 632 bytes do Default.rm2 (caixas, fruta): o modelo rigido fica depois das juntas/pontos de saida,
    em offset desalinhado (n bytes de junta + n u32 de modelo, byte 5 do cabecalho = n) - lido pelo cabecalho desde 2026-11-29.
  Objetos globais (id presente no Default.rm2 mas ausente na fase) usam os OGIs/graficos do Default.rm2.
  O id do asset no manifesto: assets/modelos/<arquivo>-[skin_]<id hex>-<hash>.glb (id = id do modelo).

Limites: partes rigidas de um OGI com varias juntas saem sem a transformacao da junta (posicao relativa
ainda nao aplicada). Skins: desde a v1.7 do rm2_to_web o GLB traz o esqueleto do OGI e as animacoes do objeto.
Uso: python twinsanity_objetos_modelos.py <fase.rm2> <Default.rm2> <asset_manifest.json> <saida.json>
"""

from __future__ import annotations

import json
import re
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

VAZIO = 0xFFFF


def secoes(b: bytes) -> dict[int, bytes]:
    _, n, _ = struct.unpack_from("<III", b, 0)
    out = {}
    for i in range(n):
        o, t, ident = struct.unpack_from("<III", b, 12 + i * 12)
        out[ident] = b[o:o + t]
    return out


def ids(b: bytes) -> set[int]:
    return set(secoes(b)) if len(b) > 12 else set()


def ler_objetos(cod: dict[int, bytes]) -> dict[int, dict]:
    saida = {}
    for oid, x in secoes(cod[0]).items():
        n = struct.unpack_from("<I", x, 12)[0]
        if not 0 < n < 256:
            continue
        nome = x[16:16 + n].decode("latin-1")
        p = 16 + n
        ns = struct.unpack_from("<I", x, p)[0]
        p += 4 + ns * 4
        if ns > 256 or p + 4 > len(x):
            continue
        k = struct.unpack_from("<I", x, p)[0]
        if k > 512 or p + 4 + 2 * k > len(x):
            continue
        ogis = [struct.unpack_from("<H", x, p + 4 + 2 * i)[0] for i in range(k)]
        saida[oid] = {"nome": nome, "ogis": ogis}
    return saida


def ler_ogis(cod: dict[int, bytes], graf: dict[int, bytes], juntas_de: dict | None = None, poses: dict | None = None) -> dict[int, list[tuple[str, int]]]:
    """Atualizacao 30: `juntas_de[ogi][modelo] = indice da junta` e `poses[ogi]` = juntas (ler_juntas) para montar as partes rigidas."""
    rig, skins = ids(graf.get(3, b"")), ids(graf.get(4, b""))
    juntas_de = {} if juntas_de is None else juntas_de
    saida = {}
    for gid, x in secoes(cod[3]).items():
        refs = []
        # modelos rigidos pelo cabecalho (layout do GraphicsInfo.cs): depois das juntas (100 B) e dos pontos de saida
        # (72 B) vem n bytes de indice de junta e n u32 de id de modelo - desalinhado, por isso a varredura nao achava
        # (caixas/frutas do Default.rm2: OGI 4 -> 0x6c80c472)
        nj, ne, nm = x[0], x[1], x[5] if len(x) > 5 else 0
        p = 0x30 + 100 * nj + 72 * ne
        if nm and p + 5 * nm <= len(x):
            idx_junta = list(x[p:p + nm])
            for mid, kj in zip(struct.unpack_from(f"<{nm}I", x, p + nm), idx_junta):
                if mid in rig:
                    refs.append(("rigido", mid))
                    juntas_de.setdefault(gid, {}).setdefault(mid, kj)
        # skin pelo cabecalho (desalinhada quando ha modelos rigidos: Cortex OGI 84, Mecha OGI 465) - antes so a
        # varredura alinhada abaixo, e o chefe saia so com as pecas rigidas
        from twinsanity_esqueleto import ids_skin_blend
        sk, _bl = ids_skin_blend(x)
        if sk in skins:
            refs.insert(0, ("skin", sk))
        for o in range(0, len(x) - 3, 4):
            u = struct.unpack_from("<I", x, o)[0]
            if u in skins and ("skin", u) not in refs:
                refs.append(("skin", u))
            elif u in rig and ("rigido", u) not in refs:
                refs.append(("rigido", u))
        saida[gid] = refs
        if poses is not None and gid in juntas_de:
            from twinsanity_esqueleto import ler_juntas
            poses[gid] = ler_juntas(x)
    return saida


def indice_assets(manifesto: dict, arquivo: str) -> dict[tuple[str, int], str]:
    """(tipo, id do modelo) -> id do asset, para os modelos vindos de um .rm2."""
    saida = {}
    for a in manifesto["assets"]:
        if a.get("tipo") != "modelo" or not a.get("origem", {}).get("caminho", "").lower().endswith(arquivo.lower()):
            continue
        m = re.match(r"assets/modelos/[^/]+?-(skin_)?([0-9a-f]{8})-[0-9a-f]+\.glb$", a["caminho_web"])
        if m:
            saida[("skin" if m.group(1) else "rigido", int(m.group(2), 16))] = a["id"]
    return saida


def vincular(fase: Path, default: Path, manifesto: dict) -> dict:
    fonte = {}
    for rotulo, arq in (("fase", fase), ("global", default)):
        top = secoes(arq.read_bytes())
        cod, graf = secoes(top[10]), secoes(top[11])
        jd, ps = {}, {}
        fonte[rotulo] = {"objetos": ler_objetos(cod), "ogis": ler_ogis(cod, graf, jd, ps), "juntas": jd, "poses": ps,
                         "assets": indice_assets(manifesto, "/".join(arq.parts[-3:]) if rotulo == "fase" else "Startup/Default.rm2")}
    objetos = {}
    for rotulo in ("global", "fase"):  # a definicao da fase tem prioridade sobre a global
        for oid, o in fonte[rotulo]["objetos"].items():
            objetos[oid] = (rotulo, o)
    saida = {}
    for oid, (rotulo, o) in sorted(objetos.items()):
        f = fonte[rotulo]
        escolhido, modelos, motivo = None, [], "sem OGI"
        for g in o["ogis"]:
            if g == VAZIO:
                continue
            refs = f["ogis"].get(g)
            if refs is None:
                motivo = f"OGI {g} ausente em {rotulo}"
                continue
            if not refs:
                motivo = f"OGI {g} sem referencia de modelo (caixa/colisao)"
                escolhido = escolhido if escolhido is not None else g
                continue
            escolhido, modelos = g, []
            for tipo, mid in refs:
                aid = f["assets"].get((tipo, mid))
                m = {"tipo": tipo, "modelo": f"{mid:08x}", "asset_id": aid}
                # parte rigida de um OGI com varias juntas: junta + pose de ligacao (T2/Q2 mundial) para montar o personagem
                kj = f["juntas"].get(g, {}).get(mid)
                pj = f["poses"].get(g)
                if tipo == "rigido" and kj is not None and pj and len(pj) > 1 and kj < len(pj):
                    m["junta"] = kj
                    m["t"] = [round(v, 5) for v in pj[kj]["t_mundo"]]
                    m["q"] = [round(v, 6) for v in pj[kj]["q_mundo"]]
                modelos.append(m)
            motivo = None
            break
        saida[str(oid)] = {"nome": o["nome"], "origem": rotulo, "ogi": escolhido, "modelos": modelos,
                           **({"pendente": motivo} if motivo else {})}
    return saida


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        print(__doc__)
        return 2
    fase, default, man, saida = map(Path, argv)
    manifesto = json.loads(man.read_text(encoding="utf-8"))
    objs = vincular(fase, default, manifesto)
    doc = {"schema_version": "1.0", "gerado_por": "cew", "fase": fase.name,
           "conversor": "projeto:conversores/tt/twinsanity_objetos_modelos.py",
           "limites": "skins na pose de ligacao; partes rigidas na pose de ligacao da junta (sem animacao); OGIs sem modelo ficam pendentes",
           "objetos": objs}
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    com = sum(1 for o in objs.values() if any(m["asset_id"] for m in o["modelos"]))
    print(f"{len(objs)} objetos; {com} com modelo no manifesto; {len(objs) - com} pendentes -> {saida}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
