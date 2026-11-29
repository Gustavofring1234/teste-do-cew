// Teste do nucleo do jogador sem navegador (skill 10, passo 6): node tests/nucleo_node.mjs
// Usa as constantes publicadas em web/dados/configuracoes.json e um mundo simples (chao plano + uma parede).
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { criarJogador, passoJogador, aplicarZonaMorta } from '../src/nucleo/jogador.js';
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

console.log(`\n${ok} casos aprovados`);
