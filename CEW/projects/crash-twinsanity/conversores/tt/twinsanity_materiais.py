"""Materiais do Crash Twinsanity (.rm2 graficos/1, .sm2 graficos/1) -> parametros de desenho (mistura, teste de alfa,
profundidade, filtro, neblina) no formato do GS do PS2.

Modulo do projeto crash-twinsanity (skill 10), escrito pelo agente em 2026-11-29. Fonte cruzada: Twinsanity Editor
(Smartkin, MIT), Twinsanity/Items/Graphics/Material.cs e Twinsanity/TwinsShader.cs; os campos seguem os registradores
ALPHA/TEST/TEX1/ZBUF do GS (GS User's Manual). Conferido: o parser consome cada material ate o ultimo byte.

Material: u64 cabecalho, i32 ?, i32 n + nome (com NUL), i32 n shaders, shaders.
Shader: u32 tipo; parametros (tipo 23: u32 + 2 f32; 26: u32 + 4 f32; 16/17: f32); 30 bytes de campos (abaixo);
u16 lodK, u16 lodL; 3 x vec4; u32 id da textura; u32 tipo (repetido).
Mistura: o byte "indice_alpha_reg" escolhe um preset do jogo (0 normal, 1 aditiva, 2 ?) - conferido pelos nomes
(ceus/mar = 0; holofotes/volumetricos/sol = 1). Os bytes A-D do editor trazem valores 3 (reservado no GS) e nao sao usados.
"""

from __future__ import annotations

import struct

CAMPOS = ["mistura", "indice_alpha_reg", "teste_alfa", "metodo_teste_alfa", "ref_alfa", "falha_teste_alfa",
          "teste_alfa_destino", "modo_alfa_destino", "teste_profundidade", "?1", "sombreamento", "textura_ligada",
          "coordenadas_stq", "neblina", "contexto", "?2", "?3", "usa_preset_alpha_reg", "A", "B", "C", "D",
          "alfa_fixo", "filtro_linear", "correcao_alfa", "?f1", "?f2", "nao_escreve_z", "?f3", "blob"]
PARAMS = {23: "<I2f", 26: "<I4f", 16: "<f", 17: "<f"}


class ErroMaterial(ValueError):
    pass


def ler_material(x: bytes) -> dict:
    try:
        _cab, _unk, n = struct.unpack_from("<Qii", x, 0)
        if not 0 < n < 256:
            raise ErroMaterial("nome invalido")
        nome = x[16:16 + n].split(b"\0")[0].decode("latin-1")
        p = 16 + n
        ns = struct.unpack_from("<i", x, p)[0]
        p += 4
        if not 0 <= ns < 16:
            raise ErroMaterial("shaders demais")
        shaders = []
        for _ in range(ns):
            tipo = struct.unpack_from("<I", x, p)[0]
            p += 4
            params = ()
            if tipo in PARAMS:
                params = struct.unpack_from(PARAMS[tipo], x, p)
                p += struct.calcsize(PARAMS[tipo])
            campos = dict(zip(CAMPOS, x[p:p + 30]))
            p += 30
            lod_k, lod_l = struct.unpack_from("<HH", x, p)
            p += 4
            vetores = [struct.unpack_from("<4f", x, p + 16 * i) for i in range(3)]
            p += 48
            textura, tipo2 = struct.unpack_from("<II", x, p)
            p += 8
            if tipo2 != tipo:
                raise ErroMaterial(f"tipo repetido nao confere ({tipo} vs {tipo2})")
            shaders.append({"tipo": tipo, "params": list(params), **campos, "lod": [lod_k, lod_l], "vetores": vetores,
                            "textura": textura})
    except struct.error as e:
        raise ErroMaterial(f"fim inesperado: {e}") from e
    return {"nome": nome, "shaders": shaders, "sobra": len(x) - p}


def _fin(v: float, nd: int = 4):
    """NaN/infinito (ha vetores com NaN no Default.rm2) -> None, para o JSON ser valido."""
    return round(v, nd) if v == v and abs(v) != float("inf") else None


def para_web(m: dict) -> dict:
    """Resumo para o motor: estado de desenho do 1o shader com textura (o que o jogo usa na passada principal)."""
    s = next((k for k in m["shaders"] if k["textura_ligada"] and k["textura"]), m["shaders"][0] if m["shaders"] else None)
    if s is None:
        return {}
    # o jogo escolhe a formula do GS por um preset (byte "indice_alpha_reg"), nao pelos bytes A-D:
    # 0 = normal (ceus, mar, arvores distantes), 1 = aditiva (holofotes, volumetricos, sol, efeito do giro),
    # 2 = desconhecida (buraco de dobra, tanque de gosma) - tratada como normal
    formula = (s["A"], s["B"], s["C"], s["D"])
    if not s["mistura"]:
        mistura = "nenhuma"
    else:
        mistura = {0: "normal", 1: "aditiva"}.get(s["indice_alpha_reg"], f"preset_{s['indice_alpha_reg']}")
    return {"mistura": mistura, "formula_gs": list(formula), "alfa_fixo": s["alfa_fixo"],
            "teste_alfa": bool(s["teste_alfa"]), "metodo_teste_alfa": s["metodo_teste_alfa"], "ref_alfa": s["ref_alfa"],
            "falha_teste_alfa": s["falha_teste_alfa"], "escreve_z": not s["nao_escreve_z"],
            "teste_profundidade": s["teste_profundidade"], "filtro_linear": bool(s["filtro_linear"]),
            "neblina": bool(s["neblina"]), "sombreamento": s["sombreamento"], "tipo_shader": s["tipo"],
            "params_shader": s["params"], "passadas": len(m["shaders"]),
            # vetor 1 = cor do material (RGB 0..1; 0,0,0 = sem tom) e intensidade A (0x80 = 1,0): ex. CRATE_Outline ciano,
            # ceus A ~114-120; vetor 2 = animacao de textura: (0, 0, u, v) = rolagem de UV por segundo (cachoeira 0,2 e 1,0,
            # mar 0,05/0,08); x != 0 em materiais "blink" (piscar) = outro efeito, nao decodificado
            "cor_material": [_fin(c) for c in s["vetores"][1][:3]], "intensidade": _fin(s["vetores"][1][3] / 128),
            "rolagem_uv": [_fin(s["vetores"][2][2]), _fin(s["vetores"][2][3])]
                          if s["vetores"][2][0] == 0 and s["vetores"][2][1] == 0 and any(s["vetores"][2][2:]) else None,
            "efeito_textura": [_fin(c) for c in s["vetores"][2]] if s["vetores"][2][0] or s["vetores"][2][1] else None}


def _secoes(b: bytes) -> dict[int, bytes]:
    _, n, _ = struct.unpack_from("<III", b, 0)
    out = {}
    for i in range(n):
        o, t, ident = struct.unpack_from("<III", b, 12 + 12 * i)
        out[ident] = b[o:o + t]
    return out


def materiais_do_arquivo(b: bytes) -> dict[str, dict]:
    top = _secoes(b)
    graf = _secoes(top.get(11) or top[6])
    saida = {}
    for mid, x in _secoes(graf[1]).items():
        m = ler_material(x)
        if m["sobra"]:
            raise ErroMaterial(f"material {mid:#010x}: sobraram {m['sobra']} bytes")
        saida[f"{mid:08x}"] = {"nome": m["nome"], **para_web(m)}
    return saida


def main(argv: list[str]) -> int:
    import json
    import sys
    from pathlib import Path
    if len(argv) < 2:
        print("uso: python twinsanity_materiais.py <saida.json> <arquivo.rm2|.sm2> [...]", file=sys.stderr)
        return 2
    saida, *entradas = map(Path, argv)
    mats = {}
    for e in entradas:
        mats.update(materiais_do_arquivo(e.read_bytes()))
    doc = {"schema_version": "1.0", "gerado_por": "cew", "conversor": "projeto:conversores/tt/twinsanity_materiais.py",
           "fontes": [e.name for e in entradas],
           "convencao": "id do material (= nome do material nos GLB) -> estado de desenho do GS: mistura (preset do jogo: "
                        "0 normal, 1 aditiva, 2 desconhecida), teste de alfa (metodo GS, ref 0x80 = 1,0), escrita de Z, neblina",
           "materiais": mats}
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(doc, ensure_ascii=False, indent=1, allow_nan=False) + "\n", encoding="utf-8")
    print(f"{len(mats)} materiais -> {saida}")
    return 0


if __name__ == "__main__":
    import sys
    raise SystemExit(main(sys.argv[1:]))
