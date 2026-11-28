"""tt.twinsanity.bh (+ .bd irmao) -> pasta. Conversor do projeto crash-twinsanity, escrito pelo agente (skill 04).

Fontes:
- Leitura direta dos arquivos do jogo (CRASH6/CRASH.BH e CRASH.BD do disco SLUS-20909):
  as 612 entradas cobrem o .BD byte a byte, em sequencia, sem lacunas (conferido em 2026-11-21).

Estrutura do .BH (little-endian), detalhes em especificacoes/tt.twinsanity.bh.md:
  u32 versao (0x00000501)
  repetido ate o fim do arquivo:
    u32 tamanho_nome, char nome[tamanho_nome] (sem terminador, separador '\\'),
    u32 offset_no_bd, u32 tamanho
O .BD e so a concatenacao dos dados; o par e achado pelo mesmo nome com extensao .BD/.bd.
"""

from __future__ import annotations

if __package__ in (None, ""):  # roda direto: acha a raiz do CEW (pasta com converters/comum) ou usa CEW_RAIZ
    import os, pathlib, sys
    _raiz = os.environ.get("CEW_RAIZ") or next((str(p) for p in pathlib.Path(__file__).resolve().parents if (p / "converters" / "comum").is_dir()), None)
    if _raiz and _raiz not in sys.path:
        sys.path.insert(0, _raiz)

from pathlib import Path

from converters.comum.binario import ErroFormato, LeitorBinario, exigir
from converters.comum.cli import Escritor, executar

INFO = {
    "arquivo": "projeto:conversores/tt/twinsanity_bh_to_dir.py",
    "descricao": "Extrai o par BH/BD do Crash Twinsanity (PS2): indice .BH + dados .BD -> pasta.",
    "formatos_entrada": ["tt.twinsanity.bh"],
    "destino": "pasta",
    "versao": "1.0",
    "papel": "extrator",
    "epilogo": "Opcoes: {\"bd\": \"<caminho do .BD>\"} (padrao: arquivo .BD ao lado do .BH).",
}

VERSAO = 0x501
MAX_NOME = 260


def listar(dados: bytes) -> list[tuple[str, int, int]]:
    r = LeitorBinario(dados, "little")
    exigir(len(dados) >= 4, "BH curto demais")
    exigir(r.u32_em(0) == VERSAO, f"versao de BH inesperada: {r.u32_em(0):#x}")
    p, itens, esperado = 4, [], 0
    while p < len(dados):
        n = r.u32_em(p)
        exigir(0 < n <= MAX_NOME, f"tamanho de nome invalido ({n}) em {p:#x}")
        r.conferir(p + 4, n + 8, "entrada do BH")
        nome = r.bytes_em(p + 4, n).decode("latin-1")
        o, t = r.u32_em(p + 4 + n), r.u32_em(p + 8 + n)
        exigir(o == esperado, f"entrada {nome!r} fora de sequencia (offset {o:#x}, esperado {esperado:#x})")
        partes = nome.replace("\\", "/").split("/")
        exigir(all(x not in ("", ".", "..") for x in partes), f"nome de entrada invalido: {nome!r}")
        itens.append(("/".join(partes), o, t))
        esperado = o + t
        p += 12 + n
    exigir(len(itens) > 0, "BH sem entradas")
    return itens


def _achar_bd(opcoes: dict) -> Path:
    if opcoes.get("bd"):
        return Path(opcoes["bd"])
    bh = opcoes.get("caminho_entrada")
    exigir(bool(bh), "informe a opcao 'bd' (caminho do .BD)")
    bh = Path(bh)
    for ext in (".BD", ".bd"):
        c = bh.with_suffix(ext)
        if c.is_file():
            return c
    raise ErroFormato(f"arquivo .BD nao encontrado ao lado de {bh.name}")


def converter(dados: bytes, esc: Escritor, opcoes: dict) -> dict:
    itens = listar(dados)
    bd = _achar_bd(opcoes)
    tam_bd = bd.stat().st_size
    fim = itens[-1][1] + itens[-1][2]
    exigir(fim == tam_bd, f"o BH descreve {fim} bytes mas {bd.name} tem {tam_bd}")
    with bd.open("rb") as f:
        for nome, o, t in itens:
            f.seek(o)
            bloco = f.read(t)
            exigir(len(bloco) == t, f"{nome}: dados truncados no BD")
            esc.gravar(nome, bloco, "arquivo_extraido", "bin")
    return {"arquivos": len(itens), "bytes": tam_bd}


if __name__ == "__main__":
    raise SystemExit(executar(INFO, converter))
