"""Scripts de comportamento do Crash Twinsanity (.rm2 secao 10/1) -> estrutura (estados, corpos, condicoes, comandos).

Modulo do projeto crash-twinsanity (skill 10), escrito pelo agente em 2026-11-29.
Fonte cruzada: Twinsanity Editor (Smartkin, MIT), Twinsanity/Items/Code/Script.cs e DefaultEnums.cs (tabela de tamanho
dos comandos do PS2 e nomes de comandos/condicoes). Conferido: o parser consome cada script ate o ultimo byte.

Item: u16 id, u8 mascara, u8 flag (0 = principal, != 0 = cabecalho).
  Cabecalho: u32 n, n x (i32 id do principal + 1, u32 atribuicao).
  Principal: i32 n, nome, i32 n estados, i32 unidade inicial; estados em lista ligada:
    u16 bits (& 0x1f = n corpos, 0x1000 = slot, 0x4000 = tem SupportType1, 0x8000 = proximo), i16 script/slot;
    SupportType1: u8 nb, u8 nf, u16 versao, u32 bits, nf x f32, nb x u8.
  Depois, para cada estado com corpos, a lista ligada de corpos:
    i32 bits (& 0xff = n comandos, 0x200 = condicao, 0x400 = indice de estado destino, 0x800 = proximo corpo);
    [i32 estado destino] [condicao: u32 (id & 0xffff, nao = bit 16, parametro = >> 17), f32 intervalo, f32 limiar, f32 inverso]
    [comandos: u32 (id & 0xffff, 0x1000000 = proximo), (tamanho[id] - 12) / 4 argumentos u32].
"""

from __future__ import annotations

import struct

TAMANHO_PS2 = [
    0x0C, 0x80, 0x0C, 0x20, 0x10, 0x0C, 0x00, 0x0C, 0x30, 0x24, 0x30, 0x48, 0x94, 0x0C, 0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x00, 0x00, 0x00, 0x10, 0x10, 0x00, 0x00, 0x10, 0x10, 0x20, 0x00, 0x10,
    0x00, 0x10, 0x10, 0x0C, 0x0C, 0x00, 0x00, 0x0C, 0x14, 0x00, 0x10, 0x00, 0x50, 0x10, 0x00, 0x30, 0x30, 0x30, 0x0C, 0x20, 0x0C, 0x0C, 0x1C, 0x40, 0x14, 0x10, 0x00, 0x10, 0x60, 0x0C, 0x20, 0x0C,
    0x30, 0x1C, 0x0C, 0x10, 0x14, 0x18, 0x30, 0x0C, 0x50, 0x00, 0x10, 0x10, 0x30, 0x0C, 0x14, 0x10, 0x50, 0x0C, 0x94, 0x94, 0x0C, 0x10, 0x28, 0x1C, 0x20, 0x10, 0x10, 0x10, 0x10, 0x10, 0x30, 0x10,
    0xC0, 0x0C, 0x0C, 0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x20, 0x10, 0x00, 0x60, 0x20, 0x0C, 0x0C, 0x30, 0x1C, 0x0C, 0x0C, 0x0C, 0x14, 0x14, 0x0C, 0x0C, 0x14, 0x10, 0x0C, 0x10, 0x20, 0x0C, 0x10,
    0x0C, 0x0C, 0x1C, 0x0C, 0x10, 0x0C, 0x0C, 0x0C, 0x14, 0x14, 0x14, 0x10, 0x10, 0x10, 0x10, 0x0C, 0x0C, 0x10, 0x10, 0x0C, 0x1C, 0x14, 0x18, 0x0C, 0x1C, 0x20, 0x10, 0x10, 0x10, 0x10, 0x98, 0x0C,
    0x0C, 0x0C, 0x14, 0x10, 0x18, 0x40, 0x10, 0x10, 0x30, 0x14, 0x18, 0x14, 0x10, 0x10, 0x0C, 0x0C, 0x14, 0x30, 0x30, 0x30, 0x14, 0x0C, 0x0C, 0x10, 0x10, 0x14, 0x0C, 0x1C, 0x24, 0x20, 0x24, 0x10,
    0x10, 0x30, 0x14, 0x0C, 0x0C, 0x30, 0x18, 0x20, 0x18, 0x18, 0x0C, 0x10, 0x2C, 0x14, 0x0C, 0x0C, 0x10, 0x10, 0x10, 0x0C, 0x0C, 0x0C, 0x10, 0x18, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
] + [0x00] * (9 * 32) + [  # ids 224-511 sem argumentos; o 2o bloco comeca no id 512 (calibrado: 100% dos scripts fecham)
    0x14, 0x10, 0x40, 0x10, 0x10, 0x0C, 0x14, 0x0C, 0x0C, 0x14, 0x0C, 0x3C, 0x18, 0x40, 0x2C, 0x10, 0x10, 0x10, 0x20, 0x0C, 0x10, 0x10, 0x14, 0x0C, 0x10, 0x10, 0x0C, 0x1C, 0x24, 0x80, 0x0C, 0x24,
    0x30, 0x48, 0x40, 0x00, 0x30, 0x50, 0x10, 0x0C, 0x0C, 0x10, 0x0C, 0x18, 0x0C, 0x40, 0x10, 0x18, 0x0C, 0x10, 0x0C, 0x40, 0x40, 0x40, 0x0C, 0x0C, 0x00, 0x10, 0x10, 0x10, 0x00, 0x18, 0x54, 0x14,
    0x10, 0x1C, 0x10, 0x10, 0x20, 0x10, 0x4C, 0x54, 0x0C, 0x10, 0x10, 0x10, 0x0C, 0x10, 0x10, 0x3C, 0x10, 0x10, 0x14, 0x18, 0x18, 0x10, 0x0C, 0x0C, 0x0C, 0x0C, 0x24, 0x28, 0x0C, 0x10, 0x0C, 0x0C,
    0x0C, 0x0C, 0x0C, 0x0C, 0x0C, 0x0C, 0x10, 0x10, 0x10, 0x18, 0x0C, 0x10, 0x10, 0x0C, 0x10, 0x0C, 0x0C, 0x14, 0x0C, 0x0C, 0x14, 0x18, 0x10, 0x10, 0x10, 0x18, 0x14, 0x00, 0x10, 0x0C, 0x18, 0x10,
    0x0C, 0x24, 0x24, 0x24, 0x24, 0x10, 0x00, 0x14, 0x10, 0x0C, 0x10, 0x10, 0x0C, 0x24, 0x0C, 0x28, 0x0C, 0x24, 0x28, 0x10, 0x10, 0x68, 0x0C,
]

COMANDOS = {0: "MakeInert", 3: "PosWarp", 4: "SetKey", 5: "NextKey", 6: "SetKeyLoop", 9: "DoAnim", 10: "DoParticle",
            11: "DoSound", 14: "NowMoveForwards", 26: "NowTurnTowards", 29: "RotWarp", 34: "SetState", 35: "ToggleState",
            44: "SetCollisions", 54: "SendUserMessage", 56: "ClearAnim", 61: "StopMoving", 68: "SetCounter",
            69: "ModifyCounter", 74: "ForceAnimUpdate", 85: "DestroyMe", 86: "SetSound", 124: "RunScriptSlot"}
CONDICOES = {0: "Next", 2: "Else", 3: "Random", 5: "TimeInUnit", 7: "AnimationFinished", 58: "GetAnimationTimeRemaining",
             62: "SqrMoveSpeed", 174: "Always", 514: "PlayerIsCrouching", 515: "PlayerIsGrounded", 530: "CanFall",
             557: "PlayerIsMoving", 561: "PlayerIsFalling", 565: "PlayerIsSpinning", 566: "PlayerIsSliding"}


class ErroScript(ValueError):
    pass


class _Leitor:
    def __init__(self, b: bytes, p: int = 0):
        self.b, self.p = b, p

    def ler(self, fmt: str):
        try:
            v = struct.unpack_from("<" + fmt, self.b, self.p)
        except struct.error as e:
            raise ErroScript(f"fim inesperado em {self.p:#x}") from e
        self.p += struct.calcsize("<" + fmt)
        return v if len(v) > 1 else v[0]


def _comandos(r: _Leitor) -> list[dict]:
    saida = []
    while True:
        v = r.ler("I")
        cid = v & 0xFFFF
        tam = TAMANHO_PS2[cid] if cid < len(TAMANHO_PS2) else 0  # tamanho 0 = sem argumentos (como no editor)
        n = (tam - 0xC) // 4 if tam > 0xC else 0
        args = list(r.ler(f"{n}I")) if n > 1 else ([r.ler("I")] if n == 1 else [])
        saida.append({"id": cid, "nome": COMANDOS.get(cid, f"cmd_{cid}"), "args": args, "alto": v >> 16 & 0xFEFF})
        if not v & 0x1000000:
            return saida


def _corpos(r: _Leitor) -> list[dict]:
    saida = []
    while True:
        bits = r.ler("i")
        c: dict = {"bits": bits}
        if bits & 0x400:
            c["estado_destino"] = r.ler("i")
        if bits & 0x200:
            u, intervalo, limiar, inv = r.ler("Ifff")
            c["condicao"] = {"id": u & 0xFFFF, "nome": CONDICOES.get(u & 0xFFFF, f"cond_{u & 0xFFFF}"), "nao": bool(u >> 16 & 1),
                             "parametro": u >> 17, "intervalo": intervalo, "limiar": limiar}
        if bits & 0xFF:
            c["comandos"] = _comandos(r)
        saida.append(c)
        if not bits & 0x800:
            return saida


def ler_script(x: bytes) -> dict:
    r = _Leitor(x)
    sid, mascara, flag = r.ler("HBB")
    if flag:
        n = r.ler("I")
        pares = [r.ler("iI") for _ in range(n)]
        s = {"id": sid, "tipo": "cabecalho", "prioridade": mascara, "principais": [p - 1 for p, _ in pares],
             "atribuicao": [a for _, a in pares]}
    else:
        n = r.ler("i")
        if not 0 <= n < 256:
            raise ErroScript("nome invalido")
        nome = r.ler(f"{n}s").decode("latin-1")
        n_estados, inicial = r.ler("ii")
        estados = []
        if n_estados > 0:
            while True:
                bits, alvo = r.ler("Hh")
                e = {"bits": bits, "script": alvo}
                if bits & 0x4000:
                    nb, nf, _ver, b1 = r.ler("BBHI")
                    e["movimento"] = {"bits": b1, "floats": list(r.ler(f"{nf}f")) if nf > 1 else ([r.ler("f")] if nf else []),
                                      "bytes": list(r.ler(f"{nb}B")) if nb > 1 else ([r.ler("B")] if nb else [])}
                estados.append(e)
                if not bits & 0x8000:
                    break
            for e in estados:
                if e["bits"] & 0x1F:
                    e["corpos"] = _corpos(r)
        s = {"id": sid, "tipo": "principal", "mascara": mascara, "nome": nome, "n_estados": n_estados, "inicial": inicial,
             "estados": estados}
    s["sobra"] = len(x) - r.p
    return s


# ---------------------------------------------------------------------------------------------- saida por fase
# DoAnim (comando 9), 6 argumentos: [0] bits (ex.: 0x3ff1 ocioso/andar/cair, 0x2ff1 aterrissar, 0xaff1 pular - significado
# ainda nao decodificado), [1] f32 tempo de mistura (s), [2..4] ?, [5] ate 4 bytes = slots da lista de animacoes do objeto
# (0xff = vazio; varios = o jogo escolhe um). Conferido: COM_CRASH_IDLE -> slot 8 -> anim 0 (ocioso visto no visualizador).

def _secoes(b: bytes) -> dict[int, bytes]:
    _, n, _ = struct.unpack_from("<III", b, 0)
    return {struct.unpack_from("<I", b, 20 + i * 12)[0]: b[struct.unpack_from("<I", b, 12 + i * 12)[0]:][:struct.unpack_from("<I", b, 16 + i * 12)[0]]
            for i in range(n)}


def listas_objeto(x: bytes) -> tuple[str, list[int], list[int], list[int]] | None:
    """Objeto (10/0): nome, OGIs, animacoes e scripts (cabecalhos) por slot (layout do GameObject.cs)."""
    try:
        n = struct.unpack_from("<I", x, 12)[0]
        nome, p = x[16:16 + n].decode("latin-1"), 16 + n
        p += 4 + 4 * struct.unpack_from("<I", x, p)[0]
        listas = []
        for _ in range(3):
            k = struct.unpack_from("<I", x, p)[0]
            listas.append(list(struct.unpack_from(f"<{k}H", x, p + 4)))
            p += 4 + 2 * k
        return nome, listas[0], listas[1], listas[2]
    except struct.error:
        return None


def doanims(s: dict, anims: list[int]) -> list[dict]:
    saida = []
    for e in s.get("estados", []):
        for c in e.get("corpos", []):
            for cmd in c.get("comandos", []):
                if cmd["id"] != 9 or len(cmd["args"]) < 6:
                    continue
                slots = [v for v in struct.pack("<I", cmd["args"][5]) if v != 0xFF]
                saida.append({"slots": slots, "animacoes": [anims[k] for k in slots if k < len(anims) and anims[k] != 0xFFFF],
                              "bits": f"{cmd['args'][0]:#x}", "mistura_s": round(struct.unpack("<f", struct.pack("<I", cmd["args"][1]))[0], 3)})
    return saida


# Condicao 517 (vtable 0x2f0b50, avaliacao FUN_001284c0): distancia AO QUADRADO entre o objeto e o Crash (DAT_0030a5a8),
# 1e30 se estiverem em pedacos diferentes. Como as demais, vale "resultado > limiar" (bit "nao" inverte): "!517 lim 25"
# = Crash a menos de 5 m. Ex.: COM_GLOBAL_CRAB_ROAM estado 0 -> 8 -> Random 0,75 -> HIDE ou ATTACK.
COND_DISTANCIA_CRASH = 517


def distancias_crash(s: dict) -> list[dict]:
    saida = []
    for i, e in enumerate(s.get("estados", [])):
        for c in e.get("corpos", []):
            cd = c.get("condicao")
            if cd and cd["id"] == COND_DISTANCIA_CRASH and cd["limiar"] > 0:
                saida.append({"estado": i, "raio_m": round(cd["limiar"] ** 0.5, 3), "perto": cd["nao"],
                              "estado_destino": c.get("estado_destino")})
    return saida


# Bloco de movimento dos estados (bit 0x4000): tipo = bits & 0xff. Tipo 0x48/0x68 = ir ate um alvo: o 1o float guarda
# um inteiro (alvo: 251 = alvo atual, definido antes por cmd 549; 248 = alvo da investida; 252 = ponto de caminho;
# 246/250/254 outros) e o 2o e a velocidade (m/s). Ex.: CRAB_PATHFIND 2,8, CRAB_PATHFIND_RUN 4,0, CRAB_ATTACK 2,8 (alvo 251),
# CREATURE_BASIC_ANGRY_CHARGE 10,0 (alvo 248). Significado dos demais tipos/floats ainda nao conferido no executavel.
def movimentos(s: dict) -> list[dict]:
    saida = []
    for i, e in enumerate(s.get("estados", [])):
        m = e.get("movimento")
        if not m:
            continue
        fl = m["floats"]
        alvo = struct.unpack("<I", struct.pack("<f", fl[0]))[0] if fl and 0 < abs(fl[0]) < 1e-38 else None
        saida.append({"estado": i, "tipo": m["bits"] & 0xFF, "bits": f"{m['bits']:#x}", "alvo": alvo,
                      "floats": [round(v, 4) for v in (fl[1:] if alvo is not None else fl)]})
    return saida


# DoSound (comando 11, 15 args; executor FUN_0021dd58, vtable 0x2fd898, construtor 0x102b5c). args[0] = flags (+0xc):
# bits 0-3 = quantos ids (0 e 1 = um; senao sorteia um com FUN_0018c018), 0x780000 = todos ligados (id direto; senao usa o
# som "por superficie" de uma tabela de contato), 0x4000 = variacao aleatoria do 2o parametro (args[8], provavelmente tom),
# 0x10000 = volume fixo em args[7], 0x20000 = atenuacao por distancia (args[5]), bits 8-10 = grupo/canal (3 = contagem do TNT).
# args[1..] = ids u16 (SLOTS do objeto, 0xffff = vazio); o id global vem da 5a lista do objeto (sons_do_objeto):
# FUN_0021e260 -> FUN_002615f8(lista, slot) & 0x7fff. Ex.: TNT_COUNTDOWN slot 0 -> id 14; BASIC_CRATE_BREAK slot 1 -> id 21.
def sons_do_script(s: dict) -> list[dict]:
    saida = []
    for i, e in enumerate(s.get("estados", [])):
        for c in e.get("corpos", []):
            for cmd in c.get("comandos", []):
                if cmd["id"] != 11 or len(cmd["args"]) < 9:
                    continue
                a = cmd["args"]
                n = max(1, a[0] & 0xF)
                raw = struct.pack("<4I", *a[1:5])
                slots = [v for v in struct.unpack("<8H", raw)[:n] if v != 0xFFFF]
                item = {"estado": i, "slots": slots, "grupo": a[0] >> 8 & 7}
                if a[0] & 0x4000:
                    item["variacao"] = round(struct.unpack("<f", struct.pack("<I", a[8]))[0], 3)
                if a[0] & 0x10000:
                    item["volume"] = round(struct.unpack("<f", struct.pack("<I", a[7]))[0], 3)
                if slots:
                    saida.append(item)
    return saida


def comandos_criacao(x: bytes) -> list[dict]:
    """Comandos de criacao do objeto (10/0): bloco no FIM do objeto, [u32 n] + comandos no formato dos scripts (u32 id |
    0x1000000 = ha proximo, depois os argumentos). Achado pela busca do deslocamento cujo bloco termina exatamente no fim
    do objeto (act_CRASH: 18 comandos = SetShadow 187 + 5 SetShadowCircle 188 + 12 SetShadowMesh 189)."""
    try:
        n = struct.unpack_from("<I", x, 12)[0]
        p0 = 16 + n
    except struct.error:
        return []
    # o 1o deslocamento (byte a byte: o nome tem tamanho livre) cujo bloco e encadeado (0x1000000 em todos menos o ultimo)
    # e termina no fim do objeto; um sufixo do bloco tambem "fecha" (o contador cai num argumento 4), por isso do inicio
    for o in range(p0, len(x) - 8):
        k = struct.unpack_from("<I", x, o)[0]
        if not 0 < k <= 64:
            continue
        v = struct.unpack_from("<I", x, o + 4)[0]
        if (v & 0xFEFF0000) or (v & 0xFFFF) >= len(TAMANHO_PS2):
            continue
        try:
            r = _Leitor(x, o + 4)
            cmds = []
            for _ in range(k):
                cmds.append(_um_comando(r))
            encadeado = all(c["proximo"] for c in cmds[:-1]) and not cmds[-1]["proximo"]
            if r.p == len(x) and len(cmds) == k and encadeado:
                return [{"id": c["id"], "args": c["args"]} for c in cmds]
        except (ErroScript, struct.error):
            continue
    return []


def _um_comando(r: "_Leitor") -> dict:
    v = r.ler("I")
    cid = v & 0xFFFF
    tam = TAMANHO_PS2[cid] if cid < len(TAMANHO_PS2) else 0
    n = (tam - 0xC) // 4 if tam > 0xC else 0
    args = list(r.ler(f"{n}I")) if n > 1 else ([r.ler("I")] if n == 1 else [])
    return {"id": cid, "args": args, "proximo": bool(v & 0x1000000)}


def _f4(a: int) -> float:
    return round(struct.unpack("<f", struct.pack("<I", a & 0xFFFFFFF0))[0], 4)


def sombra_do_objeto(cmds: list[dict]) -> dict | None:
    """Sombra pelos comandos de criacao: 187 SetShadow [?, a, b, c] (floats com etiqueta 4: Crash 30/20/20 = alcance/
    distancias de esmaecimento - PROVISORIO), 188 SetShadowCircle (args[0] >> 16 = junta, raios x/z: Crash juntas 0/2/3/4/28),
    189 SetShadowMesh (bytes 2/3 de args[0] = juntas A/B de um segmento, args[1] = raio: membros do Crash)."""
    if not any(c["id"] in (187, 188, 189) for c in cmds):
        return None
    sombra = {"parametros": [], "circulos": [], "segmentos": []}
    for c in cmds:
        a = c["args"]
        if c["id"] == 187 and len(a) >= 4:
            sombra["parametros"] = [_f4(v) for v in a[1:4]]
        elif c["id"] == 188 and len(a) >= 3:
            sombra["circulos"].append({"junta": a[0] >> 16 & 0xFFFF, "raio": [_f4(a[1]), _f4(a[2])]})
        elif c["id"] == 189 and len(a) >= 2:
            sombra["segmentos"].append({"juntas": [a[0] >> 16 & 0xFF, a[0] >> 24 & 0xFF], "raio": _f4(a[1])})
    return sombra


def sons_do_objeto(x: bytes) -> list[int]:
    """5a lista do objeto 10/0 (depois de OGIs, animacoes, scripts e uma 4a lista): id global de som por slot."""
    try:
        n = struct.unpack_from("<I", x, 12)[0]
        p = 16 + n
        p += 4 + 4 * struct.unpack_from("<I", x, p)[0]
        for k in range(5):
            m = struct.unpack_from("<I", x, p)[0]
            if k == 4:
                return [v & 0x7FFF if v != 0xFFFF else -1 for v in struct.unpack_from(f"<{m}H", x, p + 4)]
            p += 4 + 2 * m
    except struct.error:
        return []
    return []


# Maquina de estados completa de um script (para o interpretador do jogo, app/src/nucleo/maquina.js). Compacta:
# estados [{b: bits, s: sub-script ou -1, mv: {t: tipo, alvo, f: floats} | None,
#           c: [{b: bits, d: estado destino | None, k: {id, nao, p, i, l} | None, m: [[cmd, args...]]}]}]
# Semantica (inferida dos dados, nao do executavel): cada estado roda o sub-script `s` (se houver) e testa seus corpos `c` em
# ordem; o 1o cuja condicao vale executa os comandos e vai para `d`. "Next" (cond 0) vale quando o sub-script terminou (ou nao ha);
# um estado sem corpos (bits & 0x1F == 0) e terminal.
def maquina(s: dict) -> dict:
    estados = []
    for e in s.get("estados", []):
        mv = None
        if e.get("movimento"):
            fl = e["movimento"]["floats"]
            alvo = struct.unpack("<I", struct.pack("<f", fl[0]))[0] if fl and 0 < abs(fl[0]) < 1e-38 else None
            mv = {"t": e["movimento"]["bits"] & 0xFF, "alvo": alvo, "f": [round(v, 4) for v in (fl[1:] if alvo is not None else fl)]}
        corpos = []
        for c in e.get("corpos", []):
            cd = c.get("condicao")
            corpos.append({"b": c["bits"], "d": c.get("estado_destino"),
                           "k": cd and {"id": cd["id"], "nao": cd["nao"], "p": cd["parametro"], "i": round(cd["intervalo"], 4), "l": round(cd["limiar"], 4)},
                           "m": [[k["id"], *k["args"]] for k in c.get("comandos", [])]})
        estados.append({"b": e["bits"], "s": e["script"], "mv": mv, "c": corpos})
    return {"inicial": s.get("inicial", 0), "estados": estados}


def subscripts(s: dict, scr: dict[int, bytes], anims: list[int], limite: int = 40) -> list[dict]:
    """Scripts que os estados chamam (campo script >= 0 do estado), em largura, sem repetir: nome e DoAnims de cada um.
    Ex.: COM_GLOBAL_CRAB_START -> estado 3 roda COM_GLOBAL_CRAB_IDLE (DoAnim slot 7 -> anim 32)."""
    saida, vistos, fila = [], {s["id"]}, [s]
    while fila and len(saida) < limite:
        atual = fila.pop(0)
        for e in atual.get("estados", []):
            sid = e["script"]
            if sid < 0 or sid in vistos or sid not in scr:
                continue
            vistos.add(sid)
            try:
                sub = ler_script(scr[sid])
            except ErroScript:
                continue
            if sub["tipo"] != "principal":
                continue
            item = {"script": sid, "nome": sub["nome"], "doanim": doanims(sub, anims), "maquina": maquina(sub)}
            if distancias_crash(sub):
                item["distancia_crash"] = distancias_crash(sub)
            if movimentos(sub):
                item["movimentos"] = movimentos(sub)
            if sons_do_script(sub):
                item["sons"] = sons_do_script(sub)
            saida.append(item)
            fila.append(sub)
    return saida


def scripts_da_fase(fase: bytes, default: bytes | None = None) -> dict:
    fontes = []
    for b in (default, fase):  # a fase tem prioridade sobre o global
        if b:
            cod = _secoes(_secoes(b)[10])
            fontes.append((_secoes(cod[0]), _secoes(cod[1])))
    objetos = {}
    # os scripts da fase completam os globais: um objeto da fase (ex.: act_CHECKPOINTCRATE da praia) aponta scripts que so
    # existem no Default.rm2 - antes ele sobrescrevia o objeto global com uma lista vazia
    todos: dict = {}
    for i, (objs, scr) in enumerate(fontes):
        todos.update(scr)
        fontes[i] = (objs, dict(todos))
    for objs, scr in fontes:
        for oid, x in objs.items():
            lo = listas_objeto(x)
            if not lo or not lo[3]:
                continue
            nome, _ogis, anims, scripts = lo
            lista = []
            for slot, h in enumerate(scripts):
                if h == 0xFFFF or h not in scr:
                    continue
                cab = ler_script(scr[h])
                for m in cab.get("principais", []) if cab["tipo"] == "cabecalho" else [h]:
                    if m in scr:
                        s = ler_script(scr[m])
                        item = {"slot": slot, "script": m, "nome": s.get("nome"), "doanim": doanims(s, anims), "maquina": maquina(s),
                                "subscripts": subscripts(s, scr, anims)}
                        if distancias_crash(s):
                            item["distancia_crash"] = distancias_crash(s)
                        if movimentos(s):
                            item["movimentos"] = movimentos(s)
                        if sons_do_script(s):
                            item["sons"] = sons_do_script(s)
                        lista.append(item)
            objetos[str(oid)] = {"nome": nome.rsplit("|", 1)[-1], "sons_slots": sons_do_objeto(x), "scripts": lista}
            sombra = sombra_do_objeto(comandos_criacao(x))
            if sombra:
                objetos[str(oid)]["sombra"] = sombra
    return objetos


# Rotas das instancias (layer 0 do .rm2): subsecao 3 = posicoes (vec4), subsecao 4 = caminhos (u32 n + n x vec4 + sobra);
# a instancia aponta para os ids em `ligacoes` (posicoes/caminhos). Conferido: 69 posicoes e 2 caminhos na praia.
def rotas_da_fase(fase: bytes) -> dict:
    top = _secoes(fase)
    posicoes, caminhos = {}, {}
    for camada in range(8):
        if len(top.get(camada, b"")) < 12:
            continue
        sub = _secoes(top[camada])
        for ident, x in _itens(sub.get(3, b"")):
            if len(x) >= 12:
                posicoes[f"{camada}:{ident}"] = [round(v, 4) for v in struct.unpack_from("<3f", x, 0)]
        for ident, x in _itens(sub.get(4, b"")):
            n = struct.unpack_from("<I", x, 0)[0]
            if 0 < n < 4096 and 4 + 16 * n <= len(x):
                caminhos[f"{camada}:{ident}"] = [[round(v, 4) for v in struct.unpack_from("<3f", x, 4 + 16 * i)] for i in range(n)]
    return {"posicoes": posicoes, "caminhos": caminhos, "instancias": propriedades_instancias(top)}


# Propriedades de cada instancia (subsecao 6 das camadas): depois das 3 listas de ligacoes e do id do objeto (u16) vem
# 3 u32 e 3 listas [u32 n][n x 4 B] = inteiros 16.16, floats e inteiros (Atualizacao 13). O 3o u32 sao as FLAGS da
# instancia: a condicao 67 dos scripts (0x229998) testa o bit p de *(obj+0x80) (ex.: minhoca 0x389b26 -> bits 19/20/21;
# macaco 0x98832e -> bit 20 = IDLE_PATROL). Os inteiros vao como estao (cond 47 = inteiro 0 == p).
def propriedades_instancias(top: dict) -> dict:
    saida = {}
    for camada in range(8):
        if len(top.get(camada, b"")) < 12:
            continue
        try:
            sub = _secoes(top[camada])
        except Exception:
            continue
        if len(sub.get(6, b"")) < 12:
            continue
        for iid, x in _itens(sub[6]):
            try:
                p = 0x1C
                for _ in range(3):
                    n = struct.unpack_from("<I", x, p)[0]
                    if n > 1000:
                        raise ValueError
                    p += 12 + 2 * n
                oid = struct.unpack_from("<H", x, p)[0]
                p += 2
                u = struct.unpack_from("<3I", x, p)
                p += 12
                listas = []
                for k in range(3):
                    n = struct.unpack_from("<I", x, p)[0]
                    if n > 256:
                        raise ValueError
                    p += 4
                    listas.append(list(struct.unpack_from(f"<{n}{'f' if k == 1 else 'i'}", x, p)))
                    p += 4 * n
            except (struct.error, ValueError):
                continue
            saida[f"{camada}:{iid}"] = {"objeto": oid, "flags": u[2], "u32": list(u[:2]), "fixos": listas[0],
                                        "floats": [round(v, 4) for v in listas[1]], "inteiros": listas[2]}
    return saida


def _itens(b: bytes):
    if len(b) < 12:
        return
    for k, v in _secoes(b).items():
        yield k, v


def main(argv: list[str]) -> int:
    import json
    import sys
    from pathlib import Path
    if len(argv) != 3:
        print("uso: python twinsanity_scripts.py <fase.rm2> <Default.rm2> <saida.json>", file=sys.stderr)
        return 2
    fase, default, saida = map(Path, argv)
    objs = scripts_da_fase(fase.read_bytes(), default.read_bytes())
    rotas = rotas_da_fase(fase.read_bytes())
    doc = {"rotas": rotas, "schema_version": "1.0", "gerado_por": "cew", "fase": fase.name,
           "conversor": "projeto:conversores/tt/twinsanity_scripts.py",
           "convencao": "por objeto: scripts por slot (secao 10/1) e as animacoes (ids da secao 10/2, = anim_<id> no GLB) que cada DoAnim toca",
           "objetos": objs}
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(objs)} objetos com scripts -> {saida}")
    return 0


if __name__ == "__main__":
    import sys
    raise SystemExit(main(sys.argv[1:]))
