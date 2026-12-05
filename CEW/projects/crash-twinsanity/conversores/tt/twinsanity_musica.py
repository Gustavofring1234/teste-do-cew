"""Musica de fundo do Crash Twinsanity: vinculo fase/evento -> faixa do CRASH6/MUSIC.MH (skill 10, 2026-12-04).

Evidencias (conferidas no SLUS_209.09 e nos .rm2):
- O SLUS monta "Crash6\\Music" + "%s.mb" (FUN_002ab160) e le o .MH/.MB inteiro; a faixa e escolhida por INDICE do .MH
  (os OGG ja convertidos se chamam NNN_musica = indice NNN em MUSIC.MH).
- Cada pedaco (.rm2) traz uma instancia act_DJ (script COM_DJ_DEFAULT, comando 88 com arg0 = 1) cujo inteiro 0 e o indice da faixa
  (valores 7..63 = exatamente as faixas longas de MUSIC.MH; ex.: Hub/praia/pier = 27, Caverna = 28, Totem = 31). O inteiro 2
  e o numero da fase (o comando 534 do mesmo script grava esse numero no estado global +0x4f4, bits 16-20: nao e musica).
- Comando 88 (fluxo de audio) de cutscenes/chefes: arg0 = (indice << 3) | modo; ex.: COM_CORTEX_TRAINING_MINIBOSS_START
  arg0 = 240 -> 30 (chefe da bossarea), COM_DINGODILE_BOSSFIGHT_DIRECTOR_ACTIVATED 320 -> 40, COM_FINAL_BOSS_ACTIVATED 512 -> 64.
Saida: dados/musica.json = { faixas: {indice: {arquivo, duracao_s}}, pedacos: {nome: {faixa, instancia}}, cues: {script: [faixas]} }.

Uso: python twinsanity_musica.py <pasta extraida> <asset_manifest.json> <dados/musica.json>
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import twinsanity_scripts as T  # noqa: E402


def faixas_do_manifesto(manifesto: dict) -> dict[int, dict]:
    saida = {}
    for a in manifesto["assets"]:
        if a.get("tipo") != "audio":
            continue
        m = re.search(r"MUSIC\.MH!/(\d+)_musica", a["origem"]["caminho"])
        if m:
            saida[int(m.group(1))] = {"arquivo": a["caminho_web"]}
    return saida


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    raiz, manifesto, destino = Path(argv[0]), Path(argv[1]), Path(argv[2])
    faixas = faixas_do_manifesto(json.loads(manifesto.read_text(encoding="utf-8")))
    pedacos: dict[str, dict] = {}
    cues: dict[str, set[int]] = {}
    for f in sorted(raiz.rglob("*.rm2")):
        try:
            top = T._secoes(f.read_bytes())
            cod = T._secoes(top[10])
            objs, scr = T._secoes(cod[0]), T._secoes(cod[1])
            props = T.propriedades_instancias(top)
        except Exception:
            continue
        djs = set()
        for oid, x in objs.items():
            lo = T.listas_objeto(x)
            if lo and re.fullmatch(r"act_DJ\d*", lo[0].split("|")[-1]):
                djs.add(oid)
        for iid, p in props.items():
            if p["objeto"] in djs and p["inteiros"] and p["inteiros"][0] in faixas:
                pedacos.setdefault(f.stem, {"faixa": p["inteiros"][0], "instancia": iid})
        for h, x in scr.items():
            try:
                s = T.ler_script(x)
            except Exception:
                continue
            if s["tipo"] != "principal":
                continue
            for st in s["estados"]:
                for co in st.get("corpos", []):
                    for c in co.get("comandos", []):
                        a0 = c["args"][0] if c["id"] == 88 and c["args"] else None
                        if a0 is not None and a0 & 7 == 0 and (a0 >> 3) in faixas:
                            cues.setdefault(s["nome"], set()).add(a0 >> 3)
    doc = {"schema_version": "1.0", "gerado_por": "cew", "conversor": "projeto:conversores/tt/twinsanity_musica.py",
           "faixas": {str(k): v for k, v in sorted(faixas.items())}, "pedacos": pedacos,
           "cues": {k: sorted(v) for k, v in sorted(cues.items())}}
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(faixas)} faixas, {len(pedacos)} pedacos, {len(cues)} cues -> {destino}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
