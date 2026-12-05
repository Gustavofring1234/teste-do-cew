"""Sistemas de particulas do Crash Twinsanity (secao 8 do .rm2) -> JSON para o jogo.

Formato (lido dos dados; PROVISORIO onde marcado): cabecalho de 24 B, u32 versao (0x1e), u32 quantidade, depois um registro
de 828 B por sistema: nome (16 B, ASCII), campos u16 a partir do byte 16 e floats desalinhados (+2). O comando DoParticle
(cmd 10) dos scripts usa args[0] & 0xFF = INDICE do sistema no Default.rm2 (0 CRATE_BREAK, 1 TNT_BREAK, 2 NITRO_BREAK,
3/4 CRASH_SPIN1/2, 5 WUMPA_PICKUP, 127 gen_IMPACT1 no giro das criaturas, 183 WORM1 na minhoca, 210/211 ENEMY_POP1/2 na morte
das criaturas); os bits altos (0xfe81....) sao flags nao decodificadas.
Campos usados (hipotese pelos valores, conferir): u16 @18 = quantidade de particulas (caixa 10, TNT 32, ENEMY_POP 20);
u16 @26 = vida em quadros a 60 Hz (caixa 120, ENEMY_POP 100); floats @170..200 = 2 cores RGBA (RGB 0-255, A 0-1: inicio e fim);
floats @812/816/820 = velocidade/espalhamento por eixo (caixa 10, TNT 3,8, ENEMY_POP 6,2, EXPLODE 17-20).
Uso: python twinsanity_particulas.py <Default.rm2> <saida.json> [fase.rm2 ...]
"""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import twinsanity_scripts as T  # noqa: E402

TAM = 828


def sistemas(secao8: bytes) -> list[dict]:
    if len(secao8) < 32:
        return []
    # Default.rm2: 24 B de cabecalho antes de (versao, quantidade); nas fases a secao comeca direto em (versao, quantidade)
    base = 0 if struct.unpack_from("<I", secao8, 0)[0] == 0x1E else 24
    n = struct.unpack_from("<I", secao8, base + 4)[0]
    saida = []
    for i in range(min(n, 1024)):
        o = base + 8 + TAM * i
        e = secao8[o:o + TAM]
        if len(e) < TAM:
            break
        u16 = lambda k: struct.unpack_from("<H", e, k)[0]  # noqa: E731
        f = lambda k: round(struct.unpack_from("<f", e, k)[0], 4)  # noqa: E731
        cores = [f(k) for k in range(170, 202, 4)]
        saida.append({"indice": i, "nome": e[:16].split(b"\0")[0].decode("latin1"), "quantidade": u16(18),
                      "vida_quadros": u16(26), "cor_inicio": cores[:4], "cor_fim": cores[4:],
                      "velocidade": [f(812), f(816), f(820)], "campos_u16": [u16(k) for k in range(16, 36, 2)]})
    return saida


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    default = Path(argv[0]).read_bytes()
    doc = {"schema_version": "1.0", "gerado_por": "cew", "conversor": "projeto:conversores/tt/twinsanity_particulas.py",
           "convencao": "DoParticle (cmd 10): args[0] & 0xFF = indice em 'global'; campos PROVISORIOS (ver o conversor)",
           "global": sistemas(T._secoes(default)[8]), "fases": {}}
    for fase in argv[2:]:
        doc["fases"][Path(fase).stem] = sistemas(T._secoes(Path(fase).read_bytes()).get(8, b""))
    Path(argv[1]).parent.mkdir(parents=True, exist_ok=True)
    Path(argv[1]).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(doc['global'])} sistemas globais -> {argv[1]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
