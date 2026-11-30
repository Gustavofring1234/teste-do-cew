// Teste do nucleo do jogador sem navegador (skill 10, passo 6): node tests/nucleo_node.mjs
// Usa as constantes publicadas em web/dados/configuracoes.json e um mundo simples (chao plano + uma parede).
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { criarJogador, passoJogador, aplicarZonaMorta, quicarJogador, ferirJogador, faseMorte, duracaoMorte, matarJogador } from '../src/nucleo/jogador.js';
import { passoCaixas, tipoDaCaixa, GRAVIDADE_QUIQUE } from '../src/nucleo/caixas.js';
import { indexarSons, escolherSons, volumePorDistancia } from '../src/nucleo/sons.js';
import { BIPES_TNT_S } from '../src/nucleo/caixas.js';
import { criarColisao } from '../src/adaptadores/colisao.js';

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

console.log(`\n${ok} casos aprovados`);
