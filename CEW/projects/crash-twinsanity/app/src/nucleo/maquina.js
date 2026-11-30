// Interpretador da maquina de estados dos scripts de criaturas (secao 10/1 do .rm2, exportada por
// conversores/tt/twinsanity_scripts.py como `maquina`). Sem motor grafico: testavel em Node (tests/nucleo_node.mjs).
//
// Semantica INFERIDA dos dados (o executavel nao foi lido por inteiro; PROVISORIO onde marcado):
//  - uma execucao = script + estado atual + tempo no estado; um estado com sub-script (campo s >= 0) roda esse sub-script
//    como execucao filha; o filho termina ao chegar num estado sem corpos (bits & 0x1F == 0) e o pai segue ("volta ao pai");
//  - os corpos do estado sao testados em ordem (o "Else", cond 2, so se nenhum outro valer, em qualquer posicao); o 1o cuja condicao vale executa os comandos e vai para o estado destino
//    (o pai pode sair antes de o filho terminar: o filho e descartado);
//  - bloco de movimento tipo 0 = temporizador do estado (1 float = s; 2 floats = sorteio entre min e max): "Next" (cond 0)
//    so vale depois dele, e quando o filho terminou. Confere com COM_CRASH_DEFAULT_DEATH (0,5 / 2,82 / 1,2 s);
//  - condicoes (tabela 0x2ecc40): 0 Next, 2 Else, 3 Random (sorteio unico na entrada do estado, vale se > limiar), 5 TimeInUnit
//    (tempo >= limiar), 7 AnimationFinished, 58 GetAnimationTimeRemaining (> limiar), 174 Always, 517 distancia^2 ao Crash
//    (> limiar), 47 inteiro 0 da instancia == parametro, 565 PlayerIsSpinning, 13 "ha alvo ainda nao alcancado" (PROVISORIO:
//    0x22a518 olha o alvo do objeto); 77: sempre verdadeira (PROVISORIO); 91/92 contadores do objeto (SetCounter 68 / ModifyCounter 69); 21 e as demais: falsas (variaveis/mensagens nao modeladas). O bit "nao" inverte.
// Comandos tratados: 68/69 contadores, 9 DoAnim, 10 DoParticle, 11 DoSound, 549 (alvo), 85 DestroyMe; os outros sao ignorados (e contados em `ignorados`).

export function criarTabela(obj) {
  const t = new Map();
  for (const s of obj?.scripts || []) {
    if (s.maquina) t.set(s.script, { id: s.script, nome: s.nome, maquina: s.maquina, doanim: s.doanim, slot: s.slot });
    for (const x of s.subscripts || []) if (x.maquina && !t.has(x.script)) t.set(x.script, { id: x.script, nome: x.nome, maquina: x.maquina, doanim: x.doanim });
  }
  return t;
}

const MOVE = new Set([0x48, 0x68, 0x50, 0x53, 0x56]);
const sorteioTimer = (mv, rand) => (!mv || mv.t !== 0 || !mv.f.length ? 0 : mv.f.length >= 2 ? mv.f[0] + rand() * (mv.f[1] - mv.f[0]) : mv.f[0]);

// campo `s` do estado: nos scripts da familia CREATURE_BASIC (macaco) e um SLOT do objeto (16 MOVE, 19 IDLE_STATIONARY, 21
// IDLE_WANDER...; o id 21 global seria COM_CRASH_FALLING_DEATH); nos demais, o id do script. Slot tem prioridade (< 256).
function resolver(m, s) { return s >= 0 && s < 256 && m.slots.has(s) ? m.slots.get(s) : s; }

function nova(m, id) {
  const sc = m.tabela.get(id);
  const ex = { id, nome: sc.nome, sc, est: sc.maquina.inicial || 0, t: 0, filho: null, fim: false };
  entrar(m, ex, ex.est);
  m.ctx.entrou?.(ex.nome, ex);
  return ex;
}

function entrar(m, ex, est) {
  const maq = ex.sc.maquina, st = maq.estados[est];
  m.ctx.estadoMudou?.(ex);
  ex.est = est; ex.t = 0; ex.filho = null; ex.sorteio = m.rand(); ex.timer = sorteioTimer(st.mv, m.rand);
  // sem corpos, sem sub-script e sem movimento = terminal (um estado so com movimento, ex. 0xc000, anda ate o pai sair dele)
  if (!st.c.length && st.s < 0 && !(st.mv && st.mv.t !== 0)) { ex.fim = true; return; }
  const sub = resolver(m, st.s);
  if (st.s >= 0 && m.tabela.has(sub)) ex.filho = nova(m, sub);
  else if (!st.c.length && !(st.mv && st.mv.t !== 0)) ex.fim = true;
}

function cond(m, ex, st, k) {
  if (!k) return true;
  const c = m.ctx;
  let v;
  switch (k.id) {
    case 0: v = (!ex.filho || ex.filho.fim) && ex.t >= (ex.timer || 0) && (!MOVE.has(st.mv?.t) || !!c.chegou?.()); break;   // estado com movimento: Next = chegou ao alvo
    case 2: case 174: v = true; break;
    case 3: v = ex.sorteio > k.l; break;
    case 5: v = ex.t >= k.l; break;
    case 7: v = c.animTerminou ? c.animTerminou() : false; break;
    case 58: v = (c.animRestante ? c.animRestante() : 0) > k.l; break;
    case 517: v = (c.distancia2 ? c.distancia2() : 1e30) > k.l; break;
    case 47: v = (c.int0 ?? 0) === k.p; break;
    case 565: v = !!c.jogadorGirando?.(); break;
    case 13: v = !!c.temAlvo?.(); break;
    case 9: v = (c.distCasa2 ? c.distCasa2() : 0) > k.l; break;   // PROVISORIO: distancia^2 ate a posicao inicial (IDLE_WANDER 450)
    case 547: v = !!c.chegou?.(); break;   // PROVISORIO: fim do caminho = chegou ao alvo
    case 91: v = (m.cont[k.p] || 0) > k.l; break;      // contador[p] do objeto (cond 0x229540)
    case 92: v = (m.cont[k.p] || 0) === k.l; break;    // contador[p] == limiar (0x229568)
    case 77: v = true; break;   // PROVISORIO (0x251a38: ponteiro de alvo valido em obj+0x118): sempre ha alvo
    case 14: v = !!c.temRota?.(); break;        // 0x22a580: byte +0x41 da navegacao (obj+0x124) != 0 -> ha rota/pontos ligados
    case 21: v = !!c.temAlvo?.(); break;        // 0x22a760: navegacao tem no de destino (caminho achado) -> ha alvo
    case 8: v = !!c.bloqueado?.(); break;       // 0x22a3e8: bit 3 do estado da navegacao -> caminho falhou/bloqueado
    case 51: v = m.msg.id === k.p && m.t - m.msg.t <= Math.max(k.i, 0.05); break;   // 0x23cbb0: ultima mensagem (obj+0x8e) == p ha <= intervalo s
    case 52: v = ((m.cont[0x44] || 0) + 1) === k.p; break;   // 0x22a6a8: byte +0x44 da navegacao + 1 == p (indice do no) - PROVISORIO
    case 56: v = !!(c.ativo ? c.ativo() : true); break;     // 0x11e330: bit 0 de obj+0x88 (objeto ativo/visivel) - PROVISORIO
    case 67: v = !!(((c.flags ?? 0) >>> k.p) & 1); break;    // 0x229998: bit p das flags da instancia (*(obj+0x80)), 3o u32 da instancia
    case 133: v = !!c.temPai?.(); break;        // 0x228ad8: obj+0x154 != -1 (criado por outro objeto) - nao modelado: falso
    case 138: v = (c.distAlvo2 ? c.distAlvo2() : 1e30) > k.l; break;   // 0x2416d0: distancia^2 ao alvo atual (gaivota 900/400) - PROVISORIO
    case 66: v = !!c.chegou?.(); break;         // PROVISORIO: macaco ECOLOGY_IDLE (fim do movimento ate o alvo)
    // tipo do toque recebido (HIT_NONRADIUS): 521 giro, 523 deslizar, 522 golpe forte/joelhada, 535 pulo em cima, 532 ?
    case 521: v = c.toque?.() === 'giro'; break;
    case 523: v = c.toque?.() === 'deslizar'; break;
    case 522: case 532: v = c.toque?.() === 'golpe_forte'; break;
    case 535: v = c.toque?.() === 'pulo'; break;
    case 524: v = false; break;   // PROVISORIO: !524 leva ao ramo da morte (DROP_TOOL -> DEAD_BODYPOP); criatura comum morre
    case 53: case 37: case 147: v = true; break;   // PROVISORIO: 53 pousou/parou, 37 particula pronta, 147 fim do recuo
    case 46: case 106: v = false; break;
    case 55: case 86: case 89: v = false; break; // 55 objeto do tipo 6 perto, 86 byte obj+0x154/255, 89 flag 0x2000 + distancia: nao modelados
    default: v = false; m.desconhecidas.add(k.id);
  }
  return k.nao ? !v : v;
}

function executar(m, ex, corpo) {
  const maq = ex.sc.maquina, c = m.ctx;
  for (const [id, ...args] of corpo.m) {
    if (id === 9) {
      const dest = corpo.d != null ? maq.estados[corpo.d] : maq.estados[ex.est];
      const unica = dest?.c.some((q) => q.k && (q.k.id === 7 || q.k.id === 58));
      c.anim?.(args, !unica, ex);
    } else if (id === 10) c.particula?.(args, ex);
    else if (id === 11) c.som?.(args, ex);
    else if (id === 549) c.alvo?.(ex.nome, args, ex);   // escolhe o alvo da navegacao (ATTACK -> Crash; ROAM -> ponto de caminho)
    // SetCounter (68) / ModifyCounter (69): args[0] & 0xFFFF = indice do byte do objeto; args[1] = valor << 3 (3 bits baixos =
    // etiqueta de tipo, como a etiqueta 4 dos floats): 0x8 = 1, 0x40 = 8, 0xfffffff8 = -1 (conferido nos pares com a cond 92)
    else if (id === 68) m.cont[args[0] & 0xFFFF] = ((args[1] | 0) >> 3) & 0xFF;
    else if (id === 69) m.cont[args[0] & 0xFFFF] = Math.max(0, Math.min(255, (m.cont[args[0] & 0xFFFF] || 0) + ((args[1] | 0) >> 3)));
    else if (id === 85) { m.destruido = true; c.destruir?.(ex); }
    else if (id === 124) { const sl = args[0] & 0xFF; if (m.slots.has(sl)) ex.trocar = m.slots.get(sl); }   // RunScriptSlot: passa a rodar o script do slot
    else if (id === 54) c.mensagemEnviada?.(args, ex);
    else if (id === 523) { const q = quiqueDoComando(args); if (q) c.quicar?.(q, ex); }
    else m.ignorados[id] = (m.ignorados[id] || 0) + 1;
  }
}

function passoEx(m, ex, dt) {
  if (ex.fim) return;
  ex.t += dt;
  if (ex.filho) { passoEx(m, ex.filho, dt); }
  const st = ex.sc.maquina.estados[ex.est];
  // estado so de movimento (sem corpos): termina quando chega ao alvo (o pai segue no Next) - PROVISORIO
  if (!st.c.length && st.mv && MOVE.has(st.mv.t) && m.ctx.chegou?.()) { ex.fim = true; return; }
  // 1o corpo (fora o "Else", cond 2) cuja condicao vale; se nenhum valer, o Else (fallback, em qualquer posicao: confere com
  // COM_CRASH_DEFAULT_DEATH e PATHFIND, onde o Else vem primeiro)
  let corpo = st.c.find((q) => !(q.k && q.k.id === 2) && cond(m, ex, st, q.k));
  // varios Random com o mesmo limiar no estado (ex.: IDLE_WANDER 4 corpos Random 0,0001): sorteia entre eles (PROVISORIO)
  if (corpo?.k?.id === 3) {
    const rs = st.c.filter((q) => q.k && q.k.id === 3 && !q.k.nao && q.k.l === corpo.k.l);
    if (rs.length > 1) corpo = rs[Math.floor(ex.sorteio * rs.length) % rs.length];
  }
  if (!corpo) corpo = st.c.find((q) => q.k && q.k.id === 2 && cond(m, ex, st, q.k));
  if (!corpo) {
    if (!st.c.length && ex.filho && ex.filho.fim) ex.fim = true;   // estado so com sub-script (ex.: HIT_NONRADIUS E1 -> SPIN): acaba junto
    return;
  }
  executar(m, ex, corpo);
  m.transicoes++;
  if (ex.trocar != null) { const id = ex.trocar; ex.trocar = null; Object.assign(ex, nova(m, id)); return; }
  if (corpo.d != null && corpo.d < ex.sc.maquina.estados.length) entrar(m, ex, corpo.d);
}

// movimento do estado mais profundo que tenha bloco de movimento (tipo != 0) -> { tipo, alvo, f, script }
export function movimentoAtivo(ex) {
  if (!ex || ex.fim) return null;
  const f = ex.filho && !ex.filho.fim ? movimentoAtivo(ex.filho) : null;
  if (f) return f;
  const mv = ex.sc.maquina.estados[ex.est].mv;
  return mv && mv.t !== 0 ? { tipo: mv.t, alvo: mv.alvo, f: mv.f, script: ex.nome } : null;
}
export function scriptFolha(ex) { return ex.filho && !ex.filho.fim ? scriptFolha(ex.filho) : ex; }
export function caminhoDe(ex) { const r = []; for (let e = ex; e && !e.fim; e = e.filho) r.push(`${e.nome}#${e.est}`); return r; }

export function criarMaquina(obj, ctx, { rand = Math.random, raiz = null } = {}) {
  const tabela = criarTabela(obj);
  const idRaiz = raiz ?? obj?.scripts.find((s) => s.slot === 0)?.script;
  if (idRaiz == null || !tabela.has(idRaiz)) return null;
  const slots = new Map((obj?.scripts || []).map((x) => [x.slot, x.script]));
  const m = { tabela, ctx, rand, slots, desconhecidas: new Set(), ignorados: {}, transicoes: 0, raiz: null, retorno: [], idRaiz,
    cont: new Array(256).fill(0), msg: { id: -1, t: -1e9 }, t: 0, destruido: false };
  m.raiz = nova(m, idRaiz);
  return m;
}

export function passoMaquina(m, dt) {
  m.t += dt;
  if (m.destruido) return;
  if (m.raiz.fim && m.retorno.length) m.raiz = m.retorno.pop();   // acabou o script forcado: volta ao pai
  else if (m.raiz.fim) m.raiz = nova(m, m.idRaiz);                  // script raiz terminou: recomeca
  passoEx(m, m.raiz, dt);
  if (m.raiz.fim && m.retorno.length) m.raiz = m.retorno.pop();
}

// interrompe o script atual e roda o 1o script cujo nome case (ex.: golpe /_DAMAGED_SPIN$/); ao terminar volta onde estava
export function forcarScript(m, regras) {
  for (const r of [].concat(regras)) {
    for (const sc of m.tabela.values()) {
      if (r.test(sc.nome) && sc.id !== m.raiz.id) { m.retorno.push(m.raiz); m.raiz = nova(m, sc.id); return sc.nome; }
    }
  }
  return null;
}

// mensagem recebida pelo objeto (condicao 51 a le por id e tempo)
export function enviarMensagem(m, id) { m.msg = { id, t: m.t }; }

// toque no objeto pelo SLOT do script (como nas caixas: 6 giro, 5 pular em cima, 2 explosao/raio, 7 golpe forte): interrompe o
// script atual e roda o do slot; ao terminar volta onde estava (se o script nao destruir o objeto, cmd 85)
export function tocarSlot(m, slot) {
  const id = m.slots.get(slot);
  if (id == null || !m.tabela.has(id) || m.destruido) return null;
  if (m.raiz.id !== m.idRaiz && m.retorno.length) return null;   // ja reagindo a um toque
  m.retorno.push(m.raiz); m.raiz = nova(m, id);
  return m.raiz.nome;
}

// cmd 523 (quique do Crash) nos scripts: floats com tag 4 nos bits baixos; o modo (args[7] & 0xF) diz qual campo vale:
// 2 = altura em m em args[5] (caixa basica 2,5; mola 5; minhoca SQUASHLAUNCH 10), 1 = velocidade vertical em args[2]
// (caranguejo JUMPEDON 15 m/s -> 15^2 / (2 x 50) = 2,25 m; HEADBUTTED -0,1 = empurra para baixo). args[0] = gravidade (50).
const f4 = (a) => new Float32Array(new Uint32Array([(a >>> 0) & 0xFFFFFFF0]).buffer)[0];
export function quiqueDoComando(args) {
  const g = f4(args[0]) || 50, modo = (args[7] >>> 0) & 0xF;
  if (modo === 2) return { gravidade: g, altura: f4(args[5]) };
  if (modo === 1) { const v = f4(args[2]); return { gravidade: g, altura: v > 0 ? (v * v) / (2 * g) : 0 }; }
  return null;
}
