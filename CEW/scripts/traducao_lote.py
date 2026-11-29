"""Traducao em lote (skill 09) para programas grandes: prepara a fila, gera pacotes + rascunhos do Gemini
em paralelo e registra os resultados no plano com UMA gravacao (pacote/registrar gravam o plano inteiro
a cada chamada e nao podem rodar em paralelo).

Uso:
  python scripts/traducao_lote.py preparar  --projeto P --programa slus_209-dc2fa7 --limite-sdk 0x2b0000 [--tamanho 40]
  python scripts/traducao_lote.py pacotes   --projeto P --lotes 0-4 [--gemini] [--threads 8]
  python scripts/traducao_lote.py registrar --projeto P --lotes 0-4      # quem tem .js traduzido e sem teste -> traduzida
  python scripts/traducao_lote.py status    --projeto P

A fila (codigo/lotes.json) vai das folhas para cima no grafo de chamadas: cada lote so chama funcoes de lotes anteriores
(ou do mesmo ciclo), assim a traducao de cima ja encontra as de baixo prontas.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from cew import codigo  # noqa: E402
from cew.config import carregar_env  # noqa: E402
from cew.projeto import Projeto  # noqa: E402

MARCA_ESQUELETO = "ainda nao traduzida"


def _end(u: dict) -> int:
    return int(u["origem"]["endereco"], 16)


def _faixas(txt: str) -> list[int]:
    out: list[int] = []
    for parte in txt.split(","):
        a, _, b = parte.partition("-")
        out += list(range(int(a), int(b or a) + 1))
    return out


def preparar(p: Projeto, programa: str, limite_sdk: int, tamanho: int) -> None:
    plano = codigo.ler_plano(p)
    us = [u for u in plano["unidades"] if u["programa"] == programa]
    sdk = 0
    for u in us:
        if _end(u) >= limite_sdk and u["estado"] == "pendente":
            u["estado"] = "descartada"
            u["motivo"] = f"SDK da Sony (endereco >= {limite_sdk:#x}: libmpeg/libpad/libcdvd/libmc/kernel/stdio); no navegador viram recursos do motor"
            sdk += 1
    jogo = {u["nome"]: u for u in us if _end(u) < limite_sdk and u["estado"] in ("pendente", "reprovada")}
    # niveis das folhas para cima (Kahn sobre o grafo restrito ao jogo; ciclos entram juntos no fim)
    chama = {n: {c for c in u["chama"] if c in jogo and c != n} for n, u in jogo.items()}
    nivel: dict[str, int] = {}
    restantes = set(jogo)
    k = 0
    while restantes:
        prontos = sorted((n for n in restantes if chama[n] <= nivel.keys()), key=lambda n: _end(jogo[n]))
        if not prontos:  # ciclo: pega os de menor numero de dependencias pendentes
            minimo = min(len(chama[n] - nivel.keys()) for n in restantes)
            prontos = sorted((n for n in restantes if len(chama[n] - nivel.keys()) == minimo), key=lambda n: _end(jogo[n]))
        for n in prontos:
            nivel[n] = k
        restantes -= set(prontos)
        k += 1
    ordem = sorted(jogo, key=lambda n: (nivel[n], _end(jogo[n])))
    lotes = [{"lote": i // tamanho, "unidades": [{"id": jogo[n]["id"], "nome": n, "nivel": nivel[n], "linhas": jogo[n]["origem"]["linhas"]}
                                                  for n in ordem[i:i + tamanho]]} for i in range(0, len(ordem), tamanho)]
    codigo._gravar_plano(p, plano)
    (p.pasta / "codigo" / "lotes.json").write_text(json.dumps({"programa": programa, "limite_sdk": hex(limite_sdk), "tamanho": tamanho,
                                                                  "niveis": k, "lotes": lotes}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{sdk} unidades do SDK descartadas; {len(ordem)} do jogo em {len(lotes)} lotes de ate {tamanho} ({k} niveis)")


def _lotes(p: Projeto, faixa: str) -> list[dict]:
    doc = json.loads((p.pasta / "codigo" / "lotes.json").read_text(encoding="utf-8"))
    return [doc["lotes"][i] for i in _faixas(faixa) if i < len(doc["lotes"])]


def pacotes(p: Projeto, faixa: str, gemini: bool, threads: int) -> None:
    ids = [x["id"] for lote in _lotes(p, faixa) for x in lote["unidades"]]
    plano = codigo.ler_plano(p)
    por_id = {u["id"]: u for u in plano["unidades"]}
    t0 = time.time()
    for uid in ids:  # pacote sem gemini nao grava o plano; o esqueleto so e criado se o .js ainda nao existir
        destino = p.pasta / por_id[uid]["destino"]
        codigo.pacote(p, uid, gemini=False, criar_esqueleto=not destino.exists())
    print(f"{len(ids)} pacotes em {time.time() - t0:.0f}s")
    if not gemini:
        return
    carregar_env()
    faltam = [uid for uid in ids if not (p.pasta / "codigo" / "rascunhos" / f"{uid}.js").is_file()]
    feitos, erros = {}, {}

    def um(uid: str) -> str:
        u = por_id[uid]
        texto = (p.pasta / u["origem"]["arquivo"]).read_text(encoding="utf-8", errors="replace")
        for tentativa in range(4):
            try:
                return codigo._rascunho_gemini(p, plano, u, texto)
            except Exception as e:  # noqa: BLE001
                if tentativa == 3:
                    raise
                time.sleep(10 * (tentativa + 1) if "429" in str(e) or "RESOURCE" in str(e) else 3)
        raise RuntimeError("inalcancavel")

    t0 = time.time()
    with ThreadPoolExecutor(threads) as ex:
        futs = {ex.submit(um, uid): uid for uid in faltam}
        for i, f in enumerate(as_completed(futs), 1):
            uid = futs[f]
            try:
                feitos[uid] = f.result()
            except Exception as e:  # noqa: BLE001
                erros[uid] = str(e)[:300]
            if i % 20 == 0:
                print(f"  gemini {i}/{len(faltam)} ({time.time() - t0:.0f}s, {len(erros)} erros)", flush=True)
    plano = codigo.ler_plano(p)
    for u in plano["unidades"]:
        if u["id"] in feitos:
            u["rascunho_gemini"] = feitos[u["id"]]
    codigo._gravar_plano(p, plano)
    print(f"gemini: {len(feitos)} rascunhos, {len(erros)} erros em {time.time() - t0:.0f}s")
    for uid, e in list(erros.items())[:5]:
        print(f"  {uid}: {e}")


def _verificar(p: Projeto, arquivos: list[Path]) -> dict[str, list[str]]:
    """scripts/verificar_traducoes.mjs: nomes usados sem import e carga real do modulo."""
    if not arquivos:
        return {}
    script = Path(__file__).resolve().parent / "verificar_traducoes.mjs"
    r = subprocess.run(["node", str(script), str(arquivos[0].parent), *[a.name for a in arquivos]], capture_output=True, text=True, timeout=600)
    try:
        return json.loads(r.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return {a.name: [f"verificador falhou: {r.stderr[-300:]}"] for a in arquivos}


def registrar(p: Projeto, faixa: str, arquivo_ids: str | None = None) -> None:
    if arquivo_ids:  # registra so os ids listados (um por linha), ex.: codigo/gemini_feitos.txt
        ids = {x.strip() for x in Path(arquivo_ids).read_text(encoding="utf-8").splitlines() if x.strip()}
    else:
        ids = {x["id"] for lote in _lotes(p, faixa) for x in lote["unidades"]}
    plano = codigo.ler_plano(p)
    c: Counter = Counter()
    arquivos = [p.pasta / u["destino"] for u in plano["unidades"] if u["id"] in ids and (p.pasta / u["destino"]).is_file()]
    falhas = _verificar(p, arquivos)
    for u in plano["unidades"]:
        if u["id"] not in ids:
            continue
        arq = p.pasta / u["destino"]
        if not arq.is_file() or MARCA_ESQUELETO in arq.read_text(encoding="utf-8", errors="replace"):
            c["sem_traducao"] += 1
            continue
        chk = subprocess.run(["node", "--check", str(arq)], capture_output=True, text=True)
        if chk.returncode != 0:
            u["estado"], u["motivo"] = "reprovada", ("sintaxe: " + chk.stderr.strip().splitlines()[-1])[:300] if chk.stderr.strip() else "sintaxe"
            c["sintaxe_invalida"] += 1
            continue
        if arq.name in falhas:
            u["estado"], u["motivo"] = "reprovada", "; ".join(falhas[arq.name])[:300]
            c["verificacao_falhou"] += 1
            print(f"  reprovada {arq.name}: {u['motivo']}")
            continue
        if u["estado"] in ("pendente", "reprovada") and not (p.pasta / "codigo" / "testes" / f"{u['id']}.json").is_file():
            u["estado"] = "traduzida"
            u.pop("motivo", None)
            u["hash_destino"] = codigo._sha(arq.read_bytes())
            c["traduzida"] += 1
        else:
            c[u["estado"]] += 1
    codigo._gravar_plano(p, plano)
    print(dict(c))


def status(p: Projeto) -> None:
    plano = codigo.ler_plano(p)
    print(plano["resumo"])
    arq = p.pasta / "codigo" / "lotes.json"
    if arq.is_file():
        doc = json.loads(arq.read_text(encoding="utf-8"))
        est = {u["id"]: u["estado"] for u in plano["unidades"]}
        prontos = [lote["lote"] for lote in doc["lotes"] if all(est[x["id"]] in ("traduzida", "testada", "descartada") for x in lote["unidades"])]
        print(f"lotes: {len(doc['lotes'])}; completos: {len(prontos)}" + (f" (ate o {max(prontos)})" if prontos else ""))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("acao", choices=["preparar", "pacotes", "registrar", "status"])
    ap.add_argument("--projeto", required=True)
    ap.add_argument("--programa")
    ap.add_argument("--limite-sdk", default="0x2b0000")
    ap.add_argument("--tamanho", type=int, default=40)
    ap.add_argument("--lotes", default="0")
    ap.add_argument("--gemini", action="store_true")
    ap.add_argument("--ids", help="registrar: arquivo com um id por linha (no lugar de --lotes)")
    ap.add_argument("--threads", type=int, default=8)
    a = ap.parse_args()
    p = Projeto.abrir(a.projeto, criar=False)
    if a.acao == "preparar":
        preparar(p, a.programa, int(a.limite_sdk, 0), a.tamanho)
    elif a.acao == "pacotes":
        pacotes(p, a.lotes, a.gemini, a.threads)
    elif a.acao == "registrar":
        registrar(p, a.lotes, a.ids)
    else:
        status(p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
