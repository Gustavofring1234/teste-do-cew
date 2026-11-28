"""Traducao direta pelo Gemini (skill 09), com rodizio de varias chaves e modelos.

Diferente do `pacotes --gemini` (rascunho generico), aqui o Gemini recebe CONVENCOES.md + as decisoes do
INSTRUCOES_TRADUTOR.md + as assinaturas das funcoes chamadas e escreve a traducao FINAL no destino.
Cada arquivo passa por `node --check` e `verificar_traducoes.mjs`; se falhar, o erro volta ao modelo uma vez.
Se ainda falhar, o arquivo original e restaurado e o id vai para codigo/gemini_falhas.txt (fica para o Haiku).
Nao grava o plano: depois rode `traducao_lote.py registrar --lotes ...`.

Chaves: GEMINI_API_KEYS=k1,k2,... no .env (ou GEMINI_API_KEY). Cota por (chave, modelo): ao esgotar a cota diaria
de um par, passa para o proximo.

Uso: python scripts/traducao_gemini.py --projeto crash-twinsanity --lotes 66-132 [--threads 8]
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ))

from cew.config import carregar_env  # noqa: E402

MODELOS = ["gemini-3.5-flash", "gemini-3-flash-preview", "gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"]
URL = "https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent"
MARCA_ESQUELETO = "ainda nao traduzida"
LIMITE_SDK = 0x2B7000


class Pool:
    """Pares (chave, modelo) disponiveis; esgotado = cota diaria; esfriando = limite por minuto."""

    def __init__(self, chaves: list[str]):
        self.pares = [(k, m) for m in MODELOS for k in chaves]
        self.esgotado: set = set()
        self.ate: dict = {}
        self.i = 0
        self.lock = threading.Lock()

    def pegar(self):
        while True:
            with self.lock:
                vivos = [p for p in self.pares if p not in self.esgotado]
                if not vivos:
                    return None
                agora = time.time()
                prontos = [p for p in vivos if self.ate.get(p, 0) <= agora]
                if prontos:
                    self.i += 1
                    return prontos[self.i % len(prontos)]
                espera = min(self.ate.get(p, 0) for p in vivos) - agora
            time.sleep(max(1.0, espera))

    def esfriar(self, par, s: float):
        with self.lock:
            self.ate[par] = time.time() + s

    def esgotar(self, par):
        with self.lock:
            self.esgotado.add(par)
            print(f"  [pool] cota diaria esgotada: chave ...{par[0][-6:]} / {par[1]} ({len(self.pares) - len(self.esgotado)} pares restantes)", flush=True)


def chamar(pool: Pool, sistema: str, conversa: list[dict]) -> str:
    corpo = json.dumps({"systemInstruction": {"parts": [{"text": sistema}]}, "contents": conversa,
                        "generationConfig": {"temperature": 0.2, "maxOutputTokens": 32768}}).encode()
    for _ in range(40):
        par = pool.pegar()
        if par is None:
            raise RuntimeError("SEM_COTA")
        req = urllib.request.Request(URL.format(m=par[1]), corpo, {"Content-Type": "application/json", "x-goog-api-key": par[0]})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                dados = json.loads(r.read())
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")
            if e.code == 429:
                if re.search(r"PerDay|per day|daily", msg, re.I):
                    pool.esgotar(par)
                else:
                    m = re.search(r'"retryDelay":\s*"(\d+)', msg)
                    pool.esfriar(par, float(m.group(1)) + 1 if m else 30)
                continue
            if e.code in (404, 403, 400) and ("not found" in msg.lower() or "permission" in msg.lower() or "not supported" in msg.lower()):
                pool.esgotar(par)
                continue
            time.sleep(5 + random.random() * 5)
            continue
        except Exception:  # noqa: BLE001  (rede/timeout)
            time.sleep(5 + random.random() * 5)
            continue
        cand = (dados.get("candidates") or [{}])[0]
        texto = "".join(p.get("text", "") for p in cand.get("content", {}).get("parts", []) if not p.get("thought"))
        if texto.strip():
            return texto
        time.sleep(2)
    raise RuntimeError("muitas tentativas sem resposta")


def extrair(texto: str) -> tuple[str | None, str | None]:
    js = re.search(r"```(?:js|javascript|mjs)\s*\n(.*?)```", texto, re.S)
    teste = re.search(r"```json\s*\n(.*?)```", texto, re.S)
    return (js.group(1).strip() + "\n" if js else None), (teste.group(1).strip() if teste else None)


def assinatura(arq: Path) -> str:
    for linha in arq.read_text(encoding="utf-8", errors="replace").splitlines():
        if linha and not linha.startswith("//") and "(" in linha:
            return linha.strip()
    return ""


def montar_sistema(p: Path) -> str:
    logica = p / "app/src/logica/slus_209-dc2fa7"
    instr = (p / "codigo/INSTRUCOES_TRADUTOR.md").read_text(encoding="utf-8")
    decisoes = instr[instr.index("Decisions already made"):instr.index("Do NOT run any")]
    ex_c = (p / "codigo/original/slus_209-dc2fa7/0000000000162cd0_FUN_00162cd0.c").read_text(encoding="utf-8")
    ex_js = "\n".join(l for l in (logica / "FUN_00162cd0.js").read_text(encoding="utf-8").splitlines() if not l.lstrip().startswith("//"))
    return f"""You translate Ghidra pseudo-C of PS2 functions (Crash Twinsanity, SLUS_209.09, MIPS R5900) into JavaScript ES modules
that run against a shared runtime emulating PS2 memory. Translate BEHAVIOUR faithfully line by line; never invent logic.

# CONVENCOES.md
{(logica / 'CONVENCOES.md').read_text(encoding='utf-8')}

# _runtime.js (the only runtime; import from './_runtime.js')
```js
{(logica / '_runtime.js').read_text(encoding='utf-8')}
```

# {decisoes}

# Output format (strict)
Reply with exactly one ```js fenced block holding the COMPLETE module:
NO header comment and NO explanatory comments (plain code; only short `// CEW: ...` markers where the rules require them), imports, `export function <name>(...)`, and the final
`registrarFuncao(<address>, <name>);`. Import every called game function (address < 0x2b7000) as
`import {{ FUN_x }} from './FUN_x.js';` and call SDK functions (address >= 0x2b7000) as `sdk.FUN_x(...)` (never import those).
Import from './_runtime.js' only names you actually use. Every identifier you use must be defined or imported.
ONLY if the function depends purely on its arguments (no mem/hw/sdk/calls/globals), add a second ```json block:
{{"casos":[{{"nome":"...","entrada":[...],"saida":...}}]}} with 2-4 cases you computed carefully from the pseudo-C.

# Example
pseudo-C:
```c
{ex_c}
```
translation:
```js
{ex_js}
```
"""


def montar_usuario(p: Path, u: dict, por_nome: dict) -> str:
    src = (p / u["origem"]["arquivo"]).read_text(encoding="utf-8", errors="replace")
    if len(src) > 120000:
        src = src[:120000] + "\n/* ... truncado ... */"
    linhas = []
    for c in u["chama"][:80]:
        v = por_nome.get(c)
        end = int(c[4:], 16) if c.startswith("FUN_") else 0
        tipo = "SDK -> sdk." + c if end >= LIMITE_SDK else "game -> import"
        linhas.append(f"- {c} ({tipo}): {assinatura(p / v['origem']['arquivo']) if v else '?'}")
    return (f"Function: {u['nome']}  address: {u['origem']['endereco']}  export name: {u['nome']}\n"
            f"Callees (signatures from their pseudo-C):\n" + ("\n".join(linhas) or "(none)") +
            f"\n\npseudo-C:\n```c\n{src}\n```")


def verificar(p: Path, arq: Path) -> list[str]:
    r = subprocess.run(["node", "--check", str(arq)], capture_output=True, text=True)
    if r.returncode != 0:
        return ["syntax: " + "\n".join(r.stderr.strip().splitlines()[-4:])]
    r = subprocess.run(["node", str(RAIZ / "scripts/verificar_traducoes.mjs"), str(arq.parent), arq.name], capture_output=True, text=True, timeout=300)
    try:
        prob = json.loads(r.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return ["verifier failed: " + r.stderr[-300:]]
    return prob.get(arq.name, [])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--projeto", required=True)
    ap.add_argument("--lotes", required=True)
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--refazer", action="store_true", help="traduz mesmo se o destino ja tiver traducao nao-esqueleto")
    a = ap.parse_args()
    carregar_env(RAIZ / ".env")
    chaves = [k.strip() for k in (os.environ.get("GEMINI_API_KEYS") or os.environ.get("GEMINI_API_KEY", "")).split(",") if k.strip()]
    pool = Pool(chaves)
    p = RAIZ / "projects" / a.projeto
    plano = json.loads((p / "codigo/plano_traducao.json").read_text(encoding="utf-8"))
    por_id = {u["id"]: u for u in plano["unidades"]}
    por_nome = {u["nome"]: u for u in plano["unidades"]}
    lotes = json.loads((p / "codigo/lotes.json").read_text(encoding="utf-8"))["lotes"]
    faixa: list[int] = []
    for parte in a.lotes.split(","):
        x, _, y = parte.partition("-")
        faixa += range(int(x), int(y or x) + 1)
    ids = [x["id"] for i in faixa if i < len(lotes) for x in lotes[i]["unidades"]]
    feitos_arq = p / "codigo/gemini_feitos.txt"
    feitos = set(feitos_arq.read_text().split()) if feitos_arq.is_file() else set()
    ids = [i for i in ids if i not in feitos and por_id[i]["estado"] in ("pendente", "reprovada")]
    sistema = montar_sistema(p)
    lock = threading.Lock()
    cont = {"ok": 0, "falha": 0, "teste": 0}
    t0 = time.time()
    print(f"{len(ids)} unidades; {len(chaves)} chaves x {len(MODELOS)} modelos; {a.threads} threads", flush=True)

    parar = p / "codigo/gemini_parar"

    def um(uid: str) -> str:
        if parar.exists():
            return "pulada"
        u = por_id[uid]
        destino = p / u["destino"]
        original = destino.read_bytes() if destino.is_file() else None
        conversa = [{"role": "user", "parts": [{"text": montar_usuario(p, u, por_nome)}]}]
        problemas: list[str] = ["sem bloco ```js na resposta"]
        for rodada in range(3):
            resp = chamar(pool, sistema, conversa)
            js, teste = extrair(resp)
            if js is None:
                problemas = ["no ```js block in the reply"]
            else:
                destino.write_text(js, encoding="utf-8")
                problemas = [] if MARCA_ESQUELETO not in js else ["contains placeholder text"]
                problemas += verificar(p, destino)
                if not problemas:
                    if teste:
                        try:
                            casos = json.loads(teste)["casos"]
                            doc = {"schema_version": "1.0", "gerado_por": "cew", "unidade": uid, "funcao": u["nome"],
                                   "casos": [{**c, "origem": "pseudo_c"} for c in casos]}
                            (p / "codigo/testes" / f"{uid}.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
                            with lock:
                                cont["teste"] += 1
                        except (ValueError, KeyError, TypeError):
                            pass
                    return "ok"
            conversa += [{"role": "model", "parts": [{"text": resp}]},
                         {"role": "user", "parts": [{"text": "The module fails these checks; reply with the corrected complete ```js module:\n- " + "\n- ".join(problemas)}]}]
        if original is not None:
            destino.write_bytes(original)
        elif destino.exists():
            destino.unlink()
        raise RuntimeError("; ".join(problemas)[:300])

    with ThreadPoolExecutor(a.threads) as ex:
        futs = {ex.submit(um, uid): uid for uid in ids}
        for i, f in enumerate(as_completed(futs), 1):
            uid = futs[f]
            try:
                if f.result() == "pulada":
                    continue
                with lock:
                    cont["ok"] += 1
                    with open(feitos_arq, "a") as fh:
                        fh.write(uid + "\n")
            except Exception as e:  # noqa: BLE001
                with lock:
                    cont["falha"] += 1
                    with open(p / "codigo/gemini_falhas.txt", "a") as fh:
                        fh.write(f"{uid}\t{por_id[uid]['nome']}\t{str(e)[:200]}\n")
                if "SEM_COTA" in str(e):
                    print("sem cota em nenhum par (chave, modelo); parando", flush=True)
                    for g in futs:
                        g.cancel()
            if i % 10 == 0 or i == len(ids):
                print(f"  {i}/{len(ids)} {cont} {time.time() - t0:.0f}s", flush=True)
    print("fim", cont, flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
