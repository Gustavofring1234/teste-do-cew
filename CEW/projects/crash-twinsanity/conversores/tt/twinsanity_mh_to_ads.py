"""tt.twinsanity.mh (+ .mb irmao) -> um .ads por som. Conversor do projeto crash-twinsanity (skill 04).

Fontes:
- Leitura de CRASH6/MUSIC.MH/.MB e AMERICAN.MH/.MB (SLUS-20909), 2026-11-21:
  2868 = 8 + 143 x 20 nos dois .MH; offsets/tamanhos caem dentro do .MB; os blocos finais dos
  canais terminam exatamente no "ultimo bloco valido" do registro.
- Intercalacao estereo de 0x10000 bytes: unica que deu correlacao alta entre os canais (0,44
  contra |r| < 0,2 para 0x100..0x40000) no decodificador PS-ADPCM de converters/comum/audio.py.
- Saida no conteiner ADS da Sony ("SShd"/"SSbd"), que o ffmpeg le (demuxer ads, codec adpcm_psx).

Estrutura do .MH (little-endian), detalhes em especificacoes/tt.twinsanity.mh.md:
  u32 quantidade, u32 0x00010000
  quantidade x { u32 tipo (0 mono com cabecalho MSVp, 1 estereo, 2 vazio), u32 tamanho,
                 u32 offset no .MB, u32 taxa_hz, u32 bytes validos no ultimo bloco (estereo) }
Som mono: cabecalho "MSVp" (big-endian, 0x30 bytes; tamanho dos dados em 0x0C, taxa em 0x10,
nome em 0x20) + quadros PS-ADPCM. Estereo: blocos de 0x10000 bytes alternando E/D.
"""

from __future__ import annotations

if __package__ in (None, ""):  # roda direto: acha a raiz do CEW (pasta com converters/comum) ou usa CEW_RAIZ
    import os, pathlib, sys
    _raiz = os.environ.get("CEW_RAIZ") or next((str(p) for p in pathlib.Path(__file__).resolve().parents if (p / "converters" / "comum").is_dir()), None)
    if _raiz and _raiz not in sys.path:
        sys.path.insert(0, _raiz)

import re
import struct
from pathlib import Path

from converters.comum.binario import ErroFormato, LeitorBinario, contagem_plausivel, exigir
from converters.comum.cli import Escritor, executar

INFO = {
    "arquivo": "projeto:conversores/tt/twinsanity_mh_to_ads.py",
    "descricao": "Separa o banco de som MH/MB do Crash Twinsanity em arquivos ADS (PS-ADPCM mono/estereo).",
    "formatos_entrada": ["tt.twinsanity.mh"],
    "destino": "pasta",
    "versao": "1.0",
    "papel": "extrator",
    "epilogo": "Opcoes: {\"mb\": \"<caminho do .MB>\"} (padrao: arquivo .MB ao lado do .MH).",
}

TIPO_MONO, TIPO_ESTEREO, TIPO_VAZIO = 0, 1, 2
INTERCALACAO = 0x10000
CAB_MSVP = 0x30
ADS_PSX = 0x10


def registros(dados: bytes) -> list[tuple[int, int, int, int, int]]:
    r = LeitorBinario(dados, "little")
    exigir(len(dados) >= 8, "MH curto demais")
    exigir(r.u32_em(4) == 0x00010000, f"versao de MH inesperada: {r.u32_em(4):#x}")
    n = contagem_plausivel(r.u32_em(0), 20, len(dados) - 8, "registros do MH")
    exigir(8 + 20 * n == len(dados), "tamanho do MH nao confere com a quantidade de registros")
    saida = []
    for i in range(n):
        t, tam, off, taxa, ult = (r.u32_em(8 + 20 * i + 4 * k) for k in range(5))
        exigir(t in (TIPO_MONO, TIPO_ESTEREO, TIPO_VAZIO), f"registro {i}: tipo {t} desconhecido")
        if t != TIPO_VAZIO and tam:
            exigir(4000 <= taxa <= 96000, f"registro {i}: taxa {taxa} implausivel")
        saida.append((t, tam, off, taxa, ult))
    return saida


def _ads(taxa: int, canais: int, intercalacao: int, corpo: bytes) -> bytes:
    return (b"SShd" + struct.pack("<7I", 0x18, ADS_PSX, taxa, canais, intercalacao, 0xFFFFFFFF, 0xFFFFFFFF)
            + b"SSbd" + struct.pack("<I", len(corpo)) + corpo)


def _achar_mb(opcoes: dict) -> Path:
    if opcoes.get("mb"):
        return Path(opcoes["mb"])
    mh = opcoes.get("caminho_entrada")
    exigir(bool(mh), "informe a opcao 'mb' (caminho do .MB)")
    for ext in (".MB", ".mb"):
        c = Path(mh).with_suffix(ext)
        if c.is_file():
            return c
    raise ErroFormato(f"arquivo .MB nao encontrado ao lado de {Path(mh).name}")


def converter(dados: bytes, esc: Escritor, opcoes: dict) -> dict:
    regs = registros(dados)
    mb = _achar_mb(opcoes)
    tam_mb = mb.stat().st_size
    vistos: set[tuple[int, int]] = set()
    mono = estereo = 0
    with mb.open("rb") as f:
        for i, (t, tam, off, taxa, ult) in enumerate(regs):
            if t == TIPO_VAZIO or tam == 0 or (off, tam) in vistos:
                continue
            vistos.add((off, tam))
            if off + tam > tam_mb:
                esc.avisar(f"registro {i}: passa do fim de {mb.name}; ignorado")
                continue
            f.seek(off)
            bloco = f.read(tam)
            if t == TIPO_MONO:
                if len(bloco) < CAB_MSVP or bloco[:4] != b"MSVp":
                    esc.avisar(f"registro {i}: som mono sem cabecalho MSVp; ignorado")
                    continue
                n = int.from_bytes(bloco[12:16], "big")
                taxa_cab = int.from_bytes(bloco[16:20], "big")
                nome = bloco[0x20:0x30].split(b"\0")[0].decode("latin-1", "replace")
                corpo = bloco[CAB_MSVP : CAB_MSVP + n] if 0 < n <= len(bloco) - CAB_MSVP else bloco[CAB_MSVP:]
                corpo = corpo[: len(corpo) - len(corpo) % 16]
                limpo = re.sub(r"[^A-Za-z0-9_.-]+", "_", nome).strip("._")
                rotulo = f"{i:03d}" + (f"_{limpo}" if limpo and limpo != "undefined" else "")
                esc.gravar(f"{rotulo}.ads", _ads(taxa_cab or taxa, 1, 16, corpo), "arquivo_extraido", "ads",
                           {"extras": {"nome_interno": nome, "registro": i, "canais": 1}})
                mono += 1
            else:
                exigir(tam % (2 * INTERCALACAO) == 0, f"registro {i}: estereo com tamanho {tam} fora dos blocos de {INTERCALACAO:#x}")
                corpo = bytearray(bloco)
                if 0 < ult < INTERCALACAO:  # zera o lixo depois do ultimo quadro valido de cada canal
                    for c in (0, 1):
                        ini = tam - 2 * INTERCALACAO + c * INTERCALACAO + ult
                        corpo[ini : ini + INTERCALACAO - ult] = bytes(INTERCALACAO - ult)
                esc.gravar(f"{i:03d}_musica.ads", _ads(taxa, 2, INTERCALACAO, bytes(corpo)), "arquivo_extraido", "ads",
                           {"extras": {"registro": i, "canais": 2}})
                estereo += 1
    exigir(mono + estereo > 0, "nenhum som no banco")
    return {"mono": mono, "estereo": estereo}


if __name__ == "__main__":
    raise SystemExit(executar(INFO, converter))
