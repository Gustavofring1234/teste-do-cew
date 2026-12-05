"""Sons do Crash Twinsanity (.rm2 secao 10/6) -> OGG + tabela id -> arquivo.

Modulo do projeto crash-twinsanity (skill 10), escrito pelo agente em 2026-11-29.

Formato (conferido nos dois rm2 e nos scripts): a secao 10/6 e um container comum (u32 ?, u32 n, u32 ?, n x (offset, tamanho, id)).
Cada subsecao e um cabecalho de 22 bytes: u32 3, u16 passo, u16 0x20, u16 0x10, u16 0x2000, u16 0x2000, u32 tamanho, u32 deslocamento.
Os dados ficam no fim da secao, logo depois dos cabecalhos (inicio = 12 + 12 n + 22 n), em PS-ADPCM mono (blocos de 16 B:
byte 0 = filtro/escala, byte 1 = flags, 14 bytes = 28 amostras). Taxa = passo * 48000 / 4096 (0x0eb3 = 44,1 kHz, 0x0759 = 22,05 kHz,
0x0555 = 16 kHz); arredondada para a taxa comum mais proxima quando a diferenca e < 1 %.
O id e o "id global" que o jogo obtem do slot do objeto (5a lista do objeto 10/0; FUN_0021e260 -> FUN_002615f8).
A fase tem prioridade sobre o Default.rm2 (como nos scripts).
"""

from __future__ import annotations

import struct
import subprocess
import wave
from pathlib import Path

FILTROS = [(0, 0), (60, 0), (115, -52), (98, -55), (122, -60)]
TAXAS = [8000, 11025, 16000, 22050, 32000, 44100, 48000]


def _secoes(b: bytes) -> dict[int, bytes]:
    _, n, _ = struct.unpack_from("<III", b, 0)
    return {struct.unpack_from("<I", b, 20 + i * 12)[0]: b[struct.unpack_from("<I", b, 12 + i * 12)[0]:][:struct.unpack_from("<I", b, 16 + i * 12)[0]]
            for i in range(n)}


def decodificar_vag(dados: bytes) -> list[int]:
    """PS-ADPCM mono -> PCM 16 bits. Para no bloco com flag de fim (bit 0 do byte 1) como o SPU."""
    s1 = s2 = 0
    saida: list[int] = []
    for p in range(0, len(dados) - 15, 16):
        filtro, escala = dados[p] >> 4, dados[p] & 15
        f0, f1 = FILTROS[min(filtro, 4)]
        for i in range(28):
            byte = dados[p + 2 + i // 2]
            nib = (byte >> 4) if i & 1 else (byte & 15)
            v = (nib - 16 if nib > 7 else nib) << 12 >> escala
            v += (s1 * f0 + s2 * f1 + 32) >> 6
            v = max(-32768, min(32767, v))
            s2, s1 = s1, v
            saida.append(v)
        if dados[p + 1] & 1:
            break
    return saida


def taxa_hz(passo: int) -> int:
    t = passo * 48000 / 4096
    for c in TAXAS:
        if abs(t - c) / c < 0.01:
            return c
    return round(t)


def ler_sons(rm2: bytes) -> dict[int, dict]:
    """{id: {taxa_hz, pcm, tamanho}} da secao 10/6 de um rm2."""
    z = _secoes(_secoes(rm2)[10]).get(6)
    if not z:
        return {}
    subs = _secoes(z)
    n = struct.unpack_from("<I", z, 4)[0]
    inicio = 12 + 12 * n + 22 * n
    saida = {}
    for sid, h in subs.items():
        _fmt, passo, _a, _b, _c, _d, tam, desl = struct.unpack("<IHHHHHII", h)
        pcm = decodificar_vag(z[inicio + desl:inicio + desl + tam])
        saida[sid] = {"taxa_hz": taxa_hz(passo), "pcm": pcm, "bytes_adpcm": tam}
    return saida


def exportar_fase(nome_fase: str, rm2_fase: bytes, rm2_default: bytes | None, pasta_assets: Path, pasta_dados: Path) -> dict:
    """Escreve OGGs em <pasta_assets>/sons/ e dados/sons/<fase>.json. Default: sons compartilhados (sons/default_<id>.ogg)."""
    tabela = {}
    for origem, rm2 in (("default", rm2_default), (nome_fase, rm2_fase)):  # a fase sobrescreve
        if not rm2:
            continue
        for sid, s in ler_sons(rm2).items():
            rel = f"assets/sons/{origem}_{sid}.ogg"
            destino = pasta_assets.parent / rel
            if not destino.exists():
                destino.parent.mkdir(parents=True, exist_ok=True)
                wav = destino.with_suffix(".wav")
                with wave.open(str(wav), "wb") as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(s["taxa_hz"])
                    w.writeframes(struct.pack(f"<{len(s['pcm'])}h", *s["pcm"]))
                subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", "5", str(destino)], check=True)
                wav.unlink()
            tabela[str(sid)] = {"arquivo": rel, "taxa_hz": s["taxa_hz"], "duracao_s": round(len(s["pcm"]) / s["taxa_hz"], 3), "origem": origem}
    doc = {"schema_version": "1.0", "gerado_por": "cew", "fase": nome_fase,
           "conversor": "projeto:conversores/tt/twinsanity_sons.py",
           "convencao": "sons[id global] -> OGG (secao 10/6 do rm2: PS-ADPCM); o jogo chega ao id pelo slot do DoSound -> lista de sons do objeto",
           "sons": tabela}
    pasta_dados.mkdir(parents=True, exist_ok=True)
    (pasta_dados / f"{nome_fase}.json").write_text(__import__("json").dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return doc


def main(argv: list[str]) -> int:
    import sys
    if len(argv) != 4:
        print("uso: python twinsanity_sons.py <fase.rm2> <Default.rm2> <pasta web> <fase>", file=sys.stderr)
        return 2
    fase, default, web, nome = Path(argv[0]), Path(argv[1]), Path(argv[2]), argv[3]
    doc = exportar_fase(nome, fase.read_bytes(), default.read_bytes(), web / "assets", web / "dados" / "sons")
    print(f"{len(doc['sons'])} sons -> {web / 'dados' / 'sons' / (nome + '.json')}")
    return 0


if __name__ == "__main__":
    import sys
    raise SystemExit(main(sys.argv[1:]))
