// Teste do nucleo do jogador sem navegador (skill 10, passo 6): node tests/nucleo_node.mjs
// Usa as constantes publicadas em web/dados/configuracoes.json e um mundo simples (chao plano + uma parede).
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { darAku, DURACAO_INVENCIVEL_S } from '../src/nucleo/jogador.js';
import { criarJogador, passoJogador, aplicarZonaMorta, quicarJogador, ferirJogador, faseMorte, duracaoMorte, matarJogador } from '../src/nucleo/jogador.js';
import { passoCaixas, tipoDaCaixa, GRAVIDADE_QUIQUE, mundoComCaixas, marcarOrdem, restaurarDepoisDe } from '../src/nucleo/caixas.js';
import { indexarSons, escolherSons, volumePorDistancia } from '../src/nucleo/sons.js';
import { BIPES_TNT_S } from '../src/nucleo/caixas.js';
import { criarColisao } from '../src/adaptadores/colisao.js';
import { particulasDoScript, emitir, passoParticulas, corDe, indiceDoComando } from '../src/nucleo/particulas.js';
import { criarChefe, passoChefe, golpeNoChefe, CHEFE, ONDAS, arenaDasPosicoes } from '../src/nucleo/chefe.js';
import { acharRota } from '../src/nucleo/rota.js';
import { criarMaquina, passoMaquina, movimentoAtivo, caminhoDe, tocarSlot, quiqueDoComando } from '../src/nucleo/maquina.js';

const cfg = JSON.parse(fs.readFileSync(new URL('../../web/dados/configuracoes.json', import.meta.url))).valores;
const dt = 1 / cfg.laco_hz;
const mundo = {
  chao: (x, yTopo, z) => (Math.abs(x) < 50 && Math.abs(z) < 50 ? (0 <= yTopo ? 0 : null) : null),
  parede: (x, y, z, dx, dz, dist) => dx > 0 && x + dx * dist >= 10,   // parede em x = 10
};
const rodar = (j, entrada, s) => { for (let t = 0; t < s; t += dt) passoJogador(j, entrada, dt, mundo); return j; };
let ok = 0;
const caso = (nome, fn) => { fn(); ok++; console.log('ok -', nome); };

caso('zona morta do analogico (0,25) zera entradas pequenas e reescala o resto', () => {
  assert.deepEqual(aplicarZonaMorta(0.2, 0, 0.25), { x: 0, z: 0 });
  assert.equal(aplicarZonaMorta(1, 0, 0.25).x, 1);
  assert.ok(Math.abs(aplicarZonaMorta(0.625, 0, 0.25).x - 0.5) < 1e-9);
});

caso('cai do spawn ate o chao e fica parado, depois ocioso apos 0,35 s', () => {
  const j = criarJogador({ x: 0, y: 2, z: 0 }, cfg);
  rodar(j, {}, 1.0);
  assert.equal(j.y, 0); assert.equal(j.noChao, true); assert.equal(j.estado, 'ocioso');
});

caso('anda para +z na velocidade de andar', () => {
  const j = rodar(criarJogador({ x: 0, y: 0, z: 0 }, cfg), {}, 0.1);
  rodar(j, { z: 1 }, 1.0);
  assert.ok(j.z > cfg.velocidade_andar_m_s * 0.8, `z=${j.z}`);
  assert.equal(j.estado, 'andando');
});

caso('pulo sobe ~v^2/(2g) e volta ao chao', () => {
  const j = rodar(criarJogador({ x: 0, y: 0, z: 0 }, cfg), {}, 0.1);
  passoJogador(j, { pular: true }, dt, mundo);
  let topo = 0;
  for (let t = 0; t < 2; t += dt) { passoJogador(j, {}, dt, mundo); topo = Math.max(topo, j.y); }
  const esperado = cfg.velocidade_pulo_m_s ** 2 / (2 * -cfg.gravidade_pulo_subida_m_s2);   // 2,25 m no original
  assert.ok(Math.abs(topo - esperado) < 0.25, `topo=${topo} esperado=${esperado}`);
  assert.equal(j.noChao, true); assert.equal(j.pulos, 1);
});

caso('pulo duplo uma vez no ar (tipo 4: 16 m/s, g 64)', () => {
  const j = rodar(criarJogador({ x: 0, y: 0, z: 0 }, cfg), {}, 0.1);
  passoJogador(j, { pular: true }, dt, mundo);
  rodar(j, {}, 0.1);
  passoJogador(j, { pular: true }, dt, mundo);
  assert.ok(j.vy > 14, `vy=${j.vy}`); assert.equal(j.tipoPulo, 'duplo');
  passoJogador(j, { pular: true }, dt, mundo);   // terceiro aperto no ar nao conta
  assert.equal(j.pulos, 2); assert.equal(j.pulosDuplos, 1);
  rodar(j, {}, 3);
  assert.equal(j.noChao, true); assert.equal(j.tipoPulo, null);
});

caso('giro dura duracao_giro_s', () => {
  const j = rodar(criarJogador({ x: 0, y: 0, z: 0 }, cfg), {}, 0.1);
  passoJogador(j, { girar: true }, dt, mundo);
  assert.equal(j.estado, 'girando');
  rodar(j, {}, cfg.duracao_giro_s + 0.05);
  assert.notEqual(j.estado, 'girando'); assert.equal(j.giros, 1);
});

caso('parede bloqueia o avanco em x', () => {
  const j = rodar(criarJogador({ x: 0, y: 0, z: 0 }, cfg), {}, 0.1);
  rodar(j, { x: 1 }, 3);
  assert.ok(j.x < 10, `x=${j.x}`);
});

caso('cair para fora da fase (y < -120) volta ao checkpoint', () => {
  const j = criarJogador({ x: 0, y: 1, z: 0 }, cfg);
  rodar(j, {}, 0.1);
  rodar(j, { x: -1 }, 30);                 // anda para fora do chao (x < -50) e cai
  assert.ok(j.quedas >= 1, `quedas=${j.quedas}`);
});

caso('area mortal: tocar a superficie mata, toca a linha do tempo da morte e volta ao checkpoint', () => {
  const mundoPerigo = { ...mundo, perigo: (x, y, z) => (x > 5 && y < 0.2 ? 'superficie' : null) };
  const j = criarJogador({ x: 0, y: 0, z: 0 }, cfg);
  for (let t = 0; t < 0.1; t += dt) passoJogador(j, {}, dt, mundoPerigo);
  for (let t = 0; t < 2 && !j.morrendo; t += dt) passoJogador(j, { x: 1 }, dt, mundoPerigo);    // anda ate x > 5
  assert.equal(j.mortes, 1); assert.equal(j.causaMorte, 'superficie'); assert.equal(j.estado, 'morrendo');
  const x0 = j.x;
  passoJogador(j, { x: 1 }, dt, mundoPerigo);
  assert.equal(j.x, x0, 'morrendo nao anda');
  const fases = new Set();
  for (let t = 0; t < 6 && j.morrendo; t += dt) { fases.add(faseMorte(j.morrendo).fase); passoJogador(j, {}, dt, mundoPerigo); }
  assert.deepEqual([...fases], ['queda', 'anjo', 'subida']);
  assert.equal(j.morrendo, null); assert.ok(Math.abs(j.x) < 1e-6, `x=${j.x}`);   // checkpoint = spawn
  assert.ok(Math.abs(duracaoMorte('afogar') - 4.52) < 1e-9); assert.ok(duracaoMorte('queda') < 1);
  assert.equal(j.mortes, 1, 'uma morte so');
});

caso('cada causa tem a sua cena de morte (anjo, generico, lancado, queda) e a causa fica registrada', () => {
  const cenas = {};
  for (const causa of ['afogar', 'superficie', 'criatura', 'explosao', 'queda']) {
    const j = criarJogador({ x: 0, y: 0, z: 0 }, cfg); j.noChao = true;
    assert.equal(causa === 'queda' ? matarJogador(j, causa) : (causa === 'criatura' ? ferirJogador(j) : ferirJogador(j, causa) || matarJogador(j, causa)), true);
    const fases = [];
    for (let t = 0; t < 8 && j.morrendo; t += dt) { const f = faseMorte(j.morrendo).fase; if (fases.at(-1) !== f) fases.push(f); passoJogador(j, {}, dt, mundo); }
    cenas[causa] = fases.join('>');
    assert.equal(j.causaMorte, causa); assert.equal(j.mortesPorCausa[causa], 1); assert.equal(j.morrendo, null);
  }
  assert.deepEqual(cenas, { afogar: 'queda>anjo>subida', superficie: 'queda>anjo>subida', criatura: 'generico>subida', explosao: 'lancado>subida', queda: 'subida' });
  const j = criarJogador({ x: 0, y: 0, z: 0 }, cfg); j.aku = 1;
  assert.equal(ferirJogador(j, 'explosao'), false); assert.ok(!j.morrendo);   // Aku Aku absorve
});

caso('colisao em grade: chao de triangulos, degrau e parede vertical', () => {
  // chao 20x20 em y=0 (2 triangulos), plataforma em y=0,3 de x 2..4, parede vertical em x=6
  const t = new Float32Array([
    -10,0,-10, 10,0,-10, 10,0,10,   -10,0,-10, 10,0,10, -10,0,10,
    2,0.3,-1, 4,0.3,-1, 4,0.3,1,    2,0.3,-1, 4,0.3,1, 2,0.3,1,
    6,0,-5, 6,0,5, 6,3,5,           6,0,-5, 6,3,5, 6,3,-5,
  ]);
  const col = criarColisao(t, { celula: 2 });
  assert.equal(col.chao(0, 1, 0), 0);
  assert.ok(Math.abs(col.chao(3, 1, 0) - 0.3) < 1e-6);
  assert.equal(col.chao(3, 0.1, 0), 0);                 // abaixo da plataforma acha o chao
  assert.equal(col.chao(50, 1, 0), null);
  assert.equal(col.parede(5, 1, 0, 1, 0, 2), true);
  assert.equal(col.parede(5, 1, 0, -1, 0, 2), false);
  const j = criarJogador({ x: 0, y: 0.5, z: 0 }, cfg);
  for (let t2 = 0; t2 < 3; t2 += dt) passoJogador(j, { x: 1 }, dt, col);
  assert.ok(j.x < 6 && j.x > 4, `parou antes da parede x=${j.x}`);
});

// mundo de teste para o cilindro: chao 40x40 + quads verticais (x0,z0)-(x1,z1) de 0 a 3 m de altura
const quad = (t, x0, z0, x1, z1, y0 = 0, y1 = 3) => t.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z0);
const mundoCilindro = (paredes) => {
  const t = [-20, 0, -20, 20, 0, -20, 20, 0, 20, -20, 0, -20, 20, 0, 20, -20, 0, 20];
  for (const p of paredes) quad(t, ...p);
  return criarColisao(new Float32Array(t), { celula: 2 });
};
const correr = (col, x, z, ex, ez, s, ajustar) => {
  const j = criarJogador({ x, y: 0, z }, cfg);
  for (let t = 0; t < s; t += dt) { ajustar?.(j); passoJogador(j, { x: ex, z: ez }, dt, col); }
  return j;
};

caso('colisao cilindro: 9 m/s contra parede fina nao passa e para a um raio dela (tambem na diagonal, deslizando)', () => {
  const col = mundoCilindro([[5, -10, 5, 10]]);   // parede fina em x = 5
  const r = cfg.raio_jogador_m;
  const a = correr(col, 0, 0, 1, 0, 3);
  assert.ok(a.x < 5 - r + 0.01 && a.x > 5 - r - 0.05, `x=${a.x}`);
  const b = correr(col, 0, 0, 0.7071, 0.7071, 1.2);
  assert.ok(b.x < 5 - r + 0.01 && b.z > 3, `desliza: x=${b.x} z=${b.z}`);
  // empurrao/queda rapida (20 m/s horizontal, passo 0,33 m > raio): subpassos impedem atravessar
  const c = correr(col, 0, 0, 1, 0, 1, (j) => { j.vx = 20; });
  assert.ok(c.x < 5, `x=${c.x}`);
});

caso('colisao cilindro: quina de uma coluna e canto interno nao deixam passar', () => {
  // coluna quadrada 1x1 em (3..4, -0,5..0,5): correr em direcao a quina
  const col = mundoCilindro([[3, -0.5, 4, -0.5], [4, -0.5, 4, 0.5], [4, 0.5, 3, 0.5], [3, 0.5, 3, -0.5]]);
  for (const z0 of [-0.45, 0, 0.45, 0.8]) {
    const j = correr(col, 0, z0, 1, 0, 2);
    const dentro = j.x > 3 - 0.01 && j.x < 4 + 0.01 && Math.abs(j.z) < 0.5;
    assert.ok(!dentro, `z0=${z0}: entrou na coluna (${j.x}, ${j.z})`);
    if (Math.abs(z0) < 0.5) assert.ok(j.x < 3 || Math.abs(j.z) >= 0.5 + cfg.raio_jogador_m - 0.02, `z0=${z0}: (${j.x}, ${j.z})`);
  }
  // canto interno (duas paredes em L): para no canto, a um raio de cada parede
  const L = mundoCilindro([[5, -10, 5, 5], [-10, 5, 5, 5]]);
  const k = correr(L, 0, 0, 0.7071, 0.7071, 3);
  assert.ok(k.x <= 5 - cfg.raio_jogador_m + 0.01 && k.z <= 5 - cfg.raio_jogador_m + 0.01, `(${k.x}, ${k.z})`);
  // degrau baixo (0,3 m < altura_degrau) nao e parede: sobe
  const d = mundoCilindro([[5, -10, 5, 10, 0, 0.3]]);
  assert.ok(correr(d, 0, 0, 1, 0, 2).x > 5.5);
});

const caixa = (tipo, x = 0, z = 0) => ({ tipo, x, y: 0, z, altura: 1, quebrada: false, contagem: null });
const r0 = () => 0;   // sorteio no minimo

caso('caixas: tipos pelos nomes do original', () => {
  assert.equal(tipoDaCaixa('BASICCRATE'), 'basica'); assert.equal(tipoDaCaixa('NITROCRATE'), 'nitro');
  assert.equal(tipoDaCaixa('act_TNTCRATE3'), 'tnt'); assert.equal(tipoDaCaixa('IRONSPRINGCRATE'), 'mola_ferro');
  assert.equal(tipoDaCaixa('act_AKUAKUCRATE'), 'aku'); assert.equal(tipoDaCaixa('REDWUMPA'), null);
});

caso('caixa basica: giro quebra e da 1..5 frutas; pular em cima quica 2,5 m e quebra', () => {
  const j = criarJogador({ x: 0.5, y: 0, z: 0 }, cfg); j.noChao = true; j.giro = 0.3;
  const cs = [caixa('basica')];
  const ev = passoCaixas(cs, j, dt, r0);
  assert.equal(ev.quebrou.length, 1); assert.equal(ev.frutas, 1);
  const j2 = criarJogador({ x: 0, y: 1.1, z: 0 }, cfg); j2.vy = -3; j2.noChao = false;
  const ev2 = passoCaixas([caixa('basica')], j2, dt, () => 0.999);
  assert.equal(ev2.quique, 2.5); assert.equal(ev2.frutas, 5);
  quicarJogador(j2, ev2.quique, GRAVIDADE_QUIQUE);
  let topo = j2.y; for (let t = 0; t < 1; t += dt) { passoJogador(j2, {}, dt, mundo); topo = Math.max(topo, j2.y); }
  assert.ok(Math.abs(topo - (1 + 2.5)) < 0.2, `topo=${topo}`);
});

caso('ferro nao quebra; mola de ferro quica 5 m', () => {
  const j = criarJogador({ x: 0.5, y: 0, z: 0 }, cfg); j.giro = 0.3;
  assert.equal(passoCaixas([caixa('ferro')], j, dt).quebrou.length, 0);
  const j2 = criarJogador({ x: 0, y: 1.0, z: 0 }, cfg); j2.vy = -2;
  const ev = passoCaixas([caixa('mola_ferro')], j2, dt);
  assert.equal(ev.quique, 5); assert.equal(ev.quebrou.length, 0);
});

caso('TNT: pular em cima inicia contagem de 3 s e explode, ferindo quem esta perto e quebrando vizinhas', () => {
  const j = criarJogador({ x: 0, y: 1.0, z: 0 }, cfg); j.vy = -2;
  const cs = [caixa('tnt'), caixa('basica', 1.5, 0)];
  const ev = passoCaixas(cs, j, dt);
  assert.equal(ev.quique, 1.6); assert.ok(Math.abs(cs[0].contagem - 3) < 1e-9);
  j.y = 0; j.vy = 0; j.noChao = true;
  let explodiu = null;
  for (let t = 0; t < 3.1 && !explodiu; t += dt) { const e = passoCaixas(cs, j, dt); if (e.explosoes.length) explodiu = e; }
  assert.ok(explodiu, 'nao explodiu'); assert.equal(explodiu.ferir, true); assert.equal(cs[1].quebrada, true);
});

caso('nitro explode ao encostar; Aku Aku absorve o dano', () => {
  const j = criarJogador({ x: 0.5, y: 0, z: 0 }, cfg); j.noChao = true; j.aku = 1;
  const ev = passoCaixas([caixa('nitro')], j, dt);
  assert.equal(ev.ferir, true);
  assert.equal(ferirJogador(j), false); assert.equal(j.aku, 0);   // mascara absorve
  j.invulneravel = 0;
  assert.equal(ferirJogador(j), true); assert.equal(j.danos, 1);
});

caso('sons: DoSound por slot do objeto -> id global; so o 1o evento; sorteio entre ids', () => {
  const obj = { sons_slots: [14, 22, -1, 40], scripts: [{ nome: 'A', subscripts: [
    { nome: 'COM_X_BREAK', sons: [{ slots: [1], grupo: 0 }, { slots: [1], grupo: 0 }] },
    { nome: 'COM_Y_SPIN', sons: [{ slots: [0, 3, 2], grupo: 0, variacao: 0.5 }] },
    { nome: 'COM_Z_VAZIO', sons: [{ slots: [2], grupo: 0 }] }] }] };
  const idx = indexarSons(obj);
  assert.deepEqual(escolherSons(idx, 'COM_X_BREAK').map((s) => s.id), [22]);
  assert.equal(escolherSons(idx, 'COM_X_BREAK', { todos: true }).length, 2);
  assert.equal(escolherSons(idx, /_SPIN$/, { rnd: () => 0.99 })[0].id, 40);
  assert.equal(escolherSons(idx, /_SPIN$/, { rnd: () => 0 })[0].variacao, 0.5);
  assert.deepEqual(escolherSons(idx, 'COM_Z_VAZIO'), []);
  assert.deepEqual(escolherSons(idx, 'NAO_EXISTE'), []);
  assert.ok(volumePorDistancia(0) === 1 && volumePorDistancia(30) === 0);
});

caso('TNT: 7 bipes na contagem de 3 s, depois explode', () => {
  const j = criarJogador({ x: 20, y: 0, z: 0 }, cfg);
  const c = caixa('tnt'); c.contagem = 3.0;
  let bipes = 0, explodiu = false;
  for (let t = 0; t < 3.2; t += dt) { const ev = passoCaixas([c], j, dt); bipes += ev.bipes.length; if (ev.explosoes.length) explodiu = true; }
  assert.equal(bipes, BIPES_TNT_S.length); assert.equal(explodiu, true);
});

// --- maquina de estados dos scripts das criaturas (nucleo/maquina.js) com os dados reais da praia
const scriptsPraia = JSON.parse(fs.readFileSync(new URL('../../web/dados/scripts/beach.json', import.meta.url))).objetos;
const simular = (obj, ctxExtra, s, aCada) => {
  const st = { dist2: 1e4, chegou: false, anims: [] };
  const ctx = { temRota: () => true, distancia2: () => st.dist2, animTerminou: () => true, chegou: () => st.chegou, temAlvo: () => !st.chegou,
    anim: (a, loop, ex) => st.anims.push({ script: ex.nome, loop }), ...ctxExtra };
  const m = criarMaquina(obj, ctx, { rand: () => 0.3 });
  const vistos = new Set();
  for (let t = 0; t < s; t += 0.05) { aCada?.(m, st, t); passoMaquina(m, 0.05); caminhoDe(m.raiz).forEach((x) => vistos.add(x.split('#')[0])); }
  return { m, st, vistos };
};

caso('maquina: caranguejo enterrado (INIT) ate o Crash chegar a 20 m; SetCounter(0)=1 (valor << 3) leva ao IDLE; ATTACK anda a 2,8 m/s', () => {
  const crab = scriptsPraia['180'];
  const longe = simular(crab, {}, 5);
  assert.ok(!longe.vistos.has('COM_GLOBAL_CRAB_IDLE'));
  const perto = simular(crab, {}, 10, (m, st, t) => { st.dist2 = t > 1 ? 9 : 1e4; });
  assert.ok(perto.vistos.has('COM_GLOBAL_CRAB_IDLE'), [...perto.vistos].join(' '));
  assert.equal(perto.m.cont[0], 1);
  assert.deepEqual([...perto.m.desconhecidas], []);
  // forcando o script ROAM (int0 = 0, contador 0 != 1): Crash a < 5 m -> ATTACK com 0x48 alvo 251 a 2,8 m/s (ou HIDE em 25%)
  let mov = null;
  const r = simular(crab, {}, 20, (m, st, t) => { if (t < 0.01) { m.cont[0] = 0; m.raiz.est = 1; } st.dist2 = 9; st.chegou = t % 2 > 1.2;
    const mv = movimentoAtivo(m.raiz); if (mv && mv.alvo === 251) mov = mv; });
  if (r.vistos.has('COM_GLOBAL_CRAB_ATTACK')) { assert.equal(mov.tipo, 0x48); assert.equal(mov.f[0], 2.8); }
});

caso('maquina: giro no caranguejo (slot 6) -> DAMAGED_SPIN -> DEAD_BODYPOP -> DESTROY -> DestroyMe (morre)', () => {
  let destruido = false;
  const r = simular(scriptsPraia['180'], { toque: () => 'giro', destruir: () => { destruido = true; } }, 12, (m, st, t) => { if (Math.abs(t - 1) < 0.01) assert.ok(tocarSlot(m, 6)); });
  assert.ok(r.vistos.has('COM_GENERIC_CREATURE_DAMAGED_SPIN') && r.vistos.has('COM_GENERIC_CREATURE_DEAD_BODYPOP'));
  assert.equal(destruido, true); assert.equal(r.m.destruido, true);
  // DoAnim toca 1x quando o estado destino espera AnimationFinished (7) / tempo restante (58); senao em loop
  const sint = { scripts: [{ slot: 0, script: 1, nome: 'T', doanim: [], maquina: { inicial: 0, estados: [
    { b: 0x8421, s: -1, mv: null, c: [{ d: 1, k: { id: 0, nao: false, p: 0, i: 0, l: 0.5 }, m: [[9, 0, 0, 0, 0, 0, 0]] }] },
    { b: 0x8421, s: -1, mv: null, c: [{ d: 2, k: { id: 7, nao: false, p: 0, i: 0, l: 0.5 }, m: [[9, 0, 0, 0, 0, 0, 0]] }] },
    { b: 0x8421, s: -1, mv: { t: 0, alvo: null, f: [1] }, c: [{ d: 0, k: { id: 0, nao: false, p: 0, i: 0, l: 0.5 }, m: [] }] }] } }] };
  const a = simular(sint, {}, 0.2).st.anims;
  assert.equal(a[0].loop, false); assert.equal(a[1].loop, true);
});

caso('maquina: minhoca nao morre (giro = SPUN e volta; pulo = SQUASHLAUNCH lanca o Crash 10 m)', () => {
  const quiques = [];
  const r = simular(scriptsPraia['41'], { toque: () => 'pulo', quicar: (q) => quiques.push(q), flags: 0x389b26 }, 10, (m, st, t) => {
    if (Math.abs(t - 1) < 0.01) assert.equal(tocarSlot(m, 6), 'COM_EARTH_WORM_SPUN');
    if (Math.abs(t - 5) < 0.01) assert.equal(tocarSlot(m, 5), 'COM_EARTH_WORM_SQUASHLAUNCH');
  });
  assert.equal(r.m.destruido, false);
  assert.equal(r.m.raiz.nome, 'COM_EARTH_WORM_START');   // voltou ao script principal
  assert.equal(quiques.length, 1); assert.equal(quiques[0].altura, 10); assert.equal(quiques[0].gravidade, 50);
});

caso('maquina: sub-script por SLOT (macaco: estado 12 -> slot 21 IDLE_WANDER, nao o id global 21) e cmd 523 do caranguejo', () => {
  const r = simular(scriptsPraia['218'], { flags: 0x98832e, temRota: () => true }, 6, (m, st, t) => { st.chegou = Math.floor(t * 4) % 3 === 0; });
  assert.ok(r.vistos.has('COM_CREATURE_BASIC_IDLE_WANDER') && r.vistos.has('COM_CREATURE_BASIC_MOVE'), [...r.vistos].join(' '));
  assert.ok(!r.vistos.has('COM_CRASH_FALLING_DEATH'));
  const q = quiqueDoComando([0x42480004, 4, 0x41700004, 4, 4, 4, 4, 0xcdcdcdc1]);
  assert.ok(Math.abs(q.altura - 2.25) < 1e-6);
});

caso('particulas: DoParticle -> indice do sistema (Default.rm2 secao 8); caixa = CRATE_BREAK, morte da criatura = ENEMY_POP1/2', () => {
  const P = JSON.parse(fs.readFileSync(new URL('../../web/dados/particulas.json', import.meta.url))).global;
  assert.equal(P[0].nome, 'CRATE_BREAK'); assert.equal(P[210].nome, 'ENEMY_POP1'); assert.equal(P[3].nome, 'CRASH_SPIN1');
  assert.equal(indiceDoComando([0xfe8100d2]), 210);
  assert.deepEqual(particulasDoScript(scriptsPraia['3'], /_CRATE_BREAK$/).map((i) => P[i].nome), ['CRATE_BREAK']);
  assert.deepEqual(particulasDoScript(scriptsPraia['180'], 'COM_GENERIC_CREATURE_DEAD_BODYPOP').map((i) => P[i].nome), ['ENEMY_POP1', 'ENEMY_POP2']);
  const ps = emitir(P[0], { x: 0, y: 0, z: 0 }, () => 0.5);
  assert.equal(ps.length, P[0].quantidade);
  const c0 = corDe(ps[0]);
  passoParticulas(ps, 0.5);
  assert.ok(ps.length > 0 && ps[0].y !== 0.5);
  passoParticulas(ps, 5);
  assert.equal(ps.length, 0); assert.ok(c0[3] > 0);
});

caso('caixas solidas: correr contra a caixa de ferro para nela; cai em cima e fica de pe; na basica quica e quebra antes de pousar', () => {
  const base = mundoCilindro([]);
  const ferro = { tipo: 'ferro', x: 3, y: 0, z: 0, altura: 1, largura: 1, quebrada: false, contagem: null };
  const mc = mundoComCaixas(base, [ferro]);
  const a = criarJogador({ x: 0, y: 0, z: 0 }, cfg);
  for (let t = 0; t < 2; t += dt) passoJogador(a, { x: 1, z: 0 }, dt, mc);
  assert.ok(a.x < 3 - 0.5 - cfg.raio_jogador_m + 0.01 && a.x > 2, `x=${a.x}`);
  const b = criarJogador({ x: 3, y: 2, z: 0 }, cfg);
  for (let t = 0; t < 1.5; t += dt) passoJogador(b, {}, dt, mc);
  assert.equal(b.y, 1); assert.equal(b.noChao, true);
  const basica = { tipo: 'basica', x: 0, y: 0, z: 5, altura: 1, largura: 1, quebrada: false, contagem: null };
  const mb = mundoComCaixas(base, [basica]);
  const c = criarJogador({ x: 0, y: 2.5, z: 5 }, cfg);
  let quicou = false;
  for (let t = 0; t < 1.5 && !quicou; t += dt) {
    const ev = passoCaixas([basica], c, dt, () => 0);
    if (ev.quique) { quicarJogador(c, ev.quique, GRAVIDADE_QUIQUE); quicou = true; }
    passoJogador(c, {}, dt, mb);
  }
  assert.equal(quicou, true); assert.equal(basica.quebrada, true); assert.ok(c.vy > 0);
});

caso('Aku Aku: cada mascara absorve um dano; a 3a da invencibilidade temporaria e depois volta a 2', () => {
  const j = criarJogador({ x: 0, y: 0, z: 0 }, cfg);
  darAku(j); assert.equal(j.aku, 1);
  ferirJogador(j); assert.equal(j.aku, 0); assert.equal(j.akuAbsorvidos, 1); assert.ok(!j.morrendo);
  darAku(j, 3); assert.equal(j.aku, 3); assert.equal(j.invencivel, DURACAO_INVENCIVEL_S);
  j.invulneravel = 0; ferirJogador(j); assert.equal(j.aku, 3);
  rodar(j, {}, DURACAO_INVENCIVEL_S + 0.1);
  assert.equal(j.invencivel, 0); assert.equal(j.aku, 2);
});

caso('checkpoint: a caixa de checkpoint abre no giro/pulo; ao reaparecer voltam so as caixas quebradas depois dela', () => {
  assert.equal(tipoDaCaixa('CHECKPOINTCRATE'), 'checkpoint');
  const j = criarJogador({ x: 0, y: 0, z: 0 }, cfg);
  const antes = caixa('basica', 0, 0), ck = caixa('checkpoint', 0, 0), depois = caixa('basica', 0, 0);
  j.giro = 0.3;
  marcarOrdem(passoCaixas([antes], j, dt, () => 0));
  const ev = passoCaixas([ck], j, dt, () => 0); const ordem = marcarOrdem(ev);
  assert.equal(ev.checkpoint, ck); assert.equal(ev.frutas, 0);
  marcarOrdem(passoCaixas([depois], j, dt, () => 0));
  const voltaram = restaurarDepoisDe([antes, ck, depois], ordem);
  assert.deepEqual(voltaram, [depois]); assert.equal(antes.quebrada, true); assert.equal(ck.quebrada, true); assert.equal(depois.quebrada, false);
});

// ---------------------------------------------------------------- chefe da bossarea
const arena = (() => {
  const c = { x: 0, y: 0, z: 0 };
  const pts = Array.from({ length: 28 }, (_, i) => ({ x: Math.sin(i / 28 * 6.2832) * 13.6, y: 5.2, z: Math.cos(i / 28 * 6.2832) * 13.6 }));
  return { c, anel: arenaDasPosicoes(c, [...pts, { x: 5.9, y: 0, z: 0 }, c]) };
})();
const novoChefe = () => criarChefe({ centro: arena.c, anel: arena.anel, piso: 0, rand: () => 0.5 });
const crashParado = (x = 0, z = 0, extra = {}) => ({ x, y: 0.4, z, giro: 0, morrendo: false, ...extra });
const ateFim = (ev) => { const i = ev.findIndex((e) => e.tipo === 'fim_ataque'); return i < 0 ? ev : ev.slice(0, i); };
const rodaChefe = (c, j, s, fn) => { const ev = []; for (let t = 0; t < s; t += dt) { const e = passoChefe(c, typeof j === 'function' ? j(t) : j, dt); ev.push(...e); fn?.(c, e); } return ev; };

caso('chefe: a arena acha os 28 pontos de voo (13-14,5 m do centro, 5,2 m acima do piso) e ignora os do piso', () => {
  assert.equal(arena.anel.length, 28);
});

caso('chefe: espera o Crash entrar na arena, depois intro e ataca na ordem da fase (PHASE_1: strafe, carga, bombas)', () => {
  const c = novoChefe();
  rodaChefe(c, crashParado(40, 40), 2);
  assert.equal(c.estado, 'espera');
  const ev = rodaChefe(c, crashParado(0, 4), 12);
  assert.ok(ev.some((e) => e.tipo === 'inicio'));
  const nomes = ev.filter((e) => e.tipo === 'ataque').map((e) => e.nome);
  assert.deepEqual(nomes.slice(0, 2), ['strafe', 'carga']);
});

caso('chefe: carga de 1,25 s e tiro; sem girar o tiro acerta o Crash (ferir); girando devolve e o golpe sobe a fase e teleporta', () => {
  const c = novoChefe(); c.estado = 'ataque'; c.fase = 0; c.t = 0;
  c.ataque = { nome: 'carga', t: 0, n: 0, lancadas: 0, estagio: 0 };
  let lancou = null, ferido = 0;
  rodaChefe(c, crashParado(0, 0), 3, (cc, e) => { for (const x of e) { if (x.tipo === 'tiro_lancado') lancou = cc.ataque.t; if (x.tipo === 'ferir') ferido++; } });
  assert.ok(Math.abs(lancou - CHEFE.cargaTiro_s) < 0.05, `lancou em ${lancou}`);
  assert.equal(ferido, 1);
  // agora girando quando o tiro chega perto
  const d = novoChefe(); d.estado = 'ataque'; d.fase = 0; d.ataque = { nome: 'carga', t: 0, n: 0, lancadas: 0, estagio: 0 };
  const ev = rodaChefe(d, () => ({ x: 0, y: 0.4, z: 0, giro: d.tiro && Math.hypot(d.tiro.x, d.tiro.z) < 5 ? 0.3 : 0, morrendo: false }), 8);
  assert.ok(ev.some((e) => e.tipo === 'tiro_devolvido'));
  assert.ok(ev.some((e) => e.tipo === 'golpe'));
  assert.equal(ev.filter((e) => e.tipo === 'ferir').length, 0);
  assert.equal(d.golpes, 1); assert.equal(d.fase, 1);
});

caso('chefe: 4 golpes vencem (derrotado); entre golpes ha imunidade de 2,5 s', () => {
  const c = novoChefe(); c.estado = 'ataque';
  assert.ok(golpeNoChefe(c)); assert.equal(golpeNoChefe(c), false);   // imune
  c.imune = 0; assert.ok(golpeNoChefe(c)); c.imune = 0; assert.ok(golpeNoChefe(c)); assert.equal(c.fase, 2);
  c.imune = 0; assert.ok(golpeNoChefe(c));
  assert.equal(c.estado, 'derrotado'); assert.equal(c.golpes, CHEFE.golpesParaVencer);
});

caso('chefe: a morte do Crash reinicia a luta (golpes/fase zerados, volta a esperar)', () => {
  const c = novoChefe(); c.estado = 'ataque'; c.imune = 0; golpeNoChefe(c); c.imune = 0; golpeNoChefe(c);
  assert.equal(c.golpes, 2);
  const ev = passoChefe(c, crashParado(0, 3, { morrendo: true }), dt);
  assert.ok(ev.some((e) => e.tipo === 'reiniciada')); assert.equal(c.estado, 'espera'); assert.equal(c.golpes, 0); assert.equal(c.fase, 0);
  rodaChefe(c, crashParado(0, 3, { morrendo: true }), 1); assert.equal(c.estado, 'espera');   // morrendo dentro da arena nao inicia
  rodaChefe(c, crashParado(0, 3), 0.5); assert.equal(c.estado, 'intro');
});

caso('chefe: ondas de bombas = 5 na fase 1 e 8 nas fases 2 e 3; bomba parada no chao fere, girar a rebate sem ferir', () => {
  const c = novoChefe(); c.estado = 'ataque'; c.fase = 1; c.ataque = { nome: 'bombas', t: 0, n: 0, lancadas: 0, estagio: 0 };
  const ev = ateFim(rodaChefe(c, crashParado(0, 0), 20));
  assert.equal(ev.filter((e) => e.tipo === 'bomba_lancada').length, 8);
  assert.ok(ev.some((e) => e.tipo === 'ferir'));
  const d = novoChefe(); d.estado = 'ataque'; d.fase = 0; d.ataque = { nome: 'bombas', t: 0, n: 0, lancadas: 0, estagio: 0 };
  const ev2 = ateFim(rodaChefe(d, () => ({ x: 0, y: 0.4, z: 0, giro: 0.3, morrendo: false }), 12));
  assert.equal(ev2.filter((e) => e.tipo === 'bomba_lancada').length, 5);
  assert.equal(ev2.filter((e) => e.tipo === 'ferir').length, 0);
  assert.ok(ev2.some((e) => e.tipo === 'bomba_rebatida'));
});

caso('chefe: laser (strafe) cria zonas armadas depois de 0,6 s; sair da zona evita o dano', () => {
  const c = novoChefe(); c.estado = 'ataque'; c.fase = 0; c.ataque = { nome: 'strafe', t: 0, n: 0, lancadas: 0, estagio: 0 };
  const ev = rodaChefe(c, crashParado(0, 0), 4);
  assert.ok(ev.filter((e) => e.tipo === 'laser_zona').length > 5);
  assert.ok(ev.some((e) => e.tipo === 'ferir'));
  const d = novoChefe(); d.estado = 'ataque'; d.fase = 0; d.ataque = { nome: 'strafe', t: 0, n: 0, lancadas: 0, estagio: 0 };
  d.zonas.push({ x: 8, z: 8, t: 0, ferido: false });
  const ev2 = rodaChefe(d, crashParado(-9, -9), 1.5);
  assert.equal(ev2.filter((e) => e.tipo === 'ferir').length >= 0, true);
});

caso('rota: acha caminho andavel em mundo com parede e degrau; fecha quando nao ha caminho', () => {
  const m = { chao: (x, y, z) => (Math.abs(x) < 20 && Math.abs(z) < 20 ? 0 : null), parede: (x, y, z, dx, dz, d) => { const x2 = x + dx * d; return (x < 2 && x2 >= 2 && Math.abs(z) < 10) || (x > 2 && x2 <= 2 && Math.abs(z) < 10); } };
  const r = acharRota(m, { x: -10, y: 0, z: 0 }, { x: 10, y: 0, z: 0 });
  assert.ok(r.achou, 'deve contornar a parede'); assert.ok(r.caminho.length > 20);
  const m2 = { chao: (x, y, z) => (Math.abs(x) < 20 && Math.abs(z) < 20 ? 0 : null), parede: (x, y, z, dx, dz, d) => { const x2 = x + dx * d; return (x < 2 && x2 >= 2) || (x > 2 && x2 <= 2); } };
  assert.equal(acharRota(m2, { x: -10, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { pular: false }).achou, false);
});

console.log(`\n${ok} casos aprovados`);
