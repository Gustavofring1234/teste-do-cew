// Testes do nucleo das mecanicas do hub (Atualizacao 30): node tests/hub_node.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { criarJogador, passoJogador, GOLPES, toqueDoJogador } from '../src/nucleo/jogador.js';
import { passoCaixas, tipoDaCaixa } from '../src/nucleo/caixas.js';
import { criarPlataforma, criarPendulo, criarToraQueda, criarPiranha, passoMecanismos, passoBolas, mundoComMecanismos, TORA, PLATAFORMA, PENDULO } from '../src/nucleo/mecanismos.js';
import { tipoDoColetavel, coletar } from '../src/nucleo/coletaveis.js';
import { construirGrafo, noMaisPerto, caminho, passeio } from '../src/nucleo/navegacao.js';

const cfg = JSON.parse(fs.readFileSync(new URL('../../web/dados/configuracoes.json', import.meta.url))).valores;
const dt = 1 / cfg.laco_hz;
const mundo = { chao: (x, yTopo) => (yTopo >= 0 ? 0 : null), parede: () => false };
let ok = 0;
const caso = (nome, fn) => { fn(); ok++; console.log('ok -', nome); };
const novo = (x = 0, y = 0, z = 0) => { const j = criarJogador({ x, y, z }, cfg); for (let i = 0; i < 20; i++) passoJogador(j, {}, dt, mundo); return j; };
const caixa = (tipo, x = 0, z = 0, extra = {}) => ({ tipo, x, y: 0, z, altura: 1, largura: 1, quebrada: false, contagem: null, ...extra });

caso('tipos novos: detonador, multipla e reforcada', () => {
  assert.equal(tipoDaCaixa('DETONATOR_CRATE'), 'detonador');
  assert.equal(tipoDaCaixa('MULTIPLEHITCRATE1'), 'multipla');
  assert.equal(tipoDaCaixa('REINFORCEDWOODENCRATE'), 'reforcada');
});

caso('golpe forte: agachar no ar paira 0,2 s, cai rapido e o impacto abre a janela do toque', () => {
  const j = novo();
  passoJogador(j, { pular: true }, dt, mundo);
  for (let i = 0; i < 20; i++) passoJogador(j, {}, dt, mundo);
  assert.ok(j.y > GOLPES.altura_min_m && !j.noChao);
  passoJogador(j, { agachar: true }, dt, mundo);
  assert.equal(j.estado, 'golpe_forte'); assert.equal(j.golpesFortes, 1);
  const y0 = j.y;
  for (let i = 0; i < 6; i++) passoJogador(j, {}, dt, mundo);     // 0,1 s: ainda paira
  assert.ok(Math.abs(j.y - y0) < 0.05, `y=${j.y} y0=${y0}`);
  let visto = false;
  for (let i = 0; i < 120 && !j.noChao; i++) { passoJogador(j, {}, dt, mundo); if (j.mergulho?.fase === 'cai') visto = true; }
  assert.ok(visto); assert.ok(j.noChao); assert.equal(j.impactos, 1);
  assert.ok(j.golpeForte > 0);
  assert.equal(toqueDoJogador(j, 1, 0, 0), 'golpe_forte');       // a 1 m do impacto
  assert.equal(toqueDoJogador(j, 3, 0, 0), null);
  for (let i = 0; i < 40; i++) passoJogador(j, {}, dt, mundo);
  assert.equal(j.golpeForte, 0);
});

caso('golpe forte so no ar e acima de 0,6 m do chao; no chao nada acontece', () => {
  const j = novo();
  passoJogador(j, { agachar: true }, dt, mundo);
  assert.ok(!j.mergulho);
});

caso('deslize: agachar correndo trava a direcao por 0,7 s e vale como toque "deslizar"', () => {
  const j = novo();
  for (let i = 0; i < 40; i++) passoJogador(j, { x: 0, z: 1 }, dt, mundo);
  passoJogador(j, { agachar: true, x: 0, z: 1 }, dt, mundo);
  assert.equal(j.estado, 'deslizando');
  const z0 = j.z;
  for (let i = 0; i < 20; i++) passoJogador(j, { x: 1, z: 0 }, dt, mundo);   // virar nao muda a direcao
  assert.ok(j.x < 0.01 && j.z - z0 > 2.5, `x=${j.x} dz=${j.z - z0}`);
  assert.equal(toqueDoJogador(j, j.x, j.y, j.z + 0.5), 'deslizar');
  for (let i = 0; i < 40; i++) passoJogador(j, {}, dt, mundo);
  assert.equal(j.deslize, 0);
});

caso('caixa reforcada: giro e pulo nao quebram; golpe forte (queda) quebra e da 5..10 frutas', () => {
  const j = novo(0, 0, 0); const cx = [caixa('reforcada', 0.6, 0)];
  j.giro = 0.3; const ev = passoCaixas(cx, j, dt, () => 0.5);
  assert.equal(ev.quebrou.length, 0);
  const j2 = novo(0, 3, 0); j2.noChao = false; j2.mergulho = { t: 1, fase: 'cai' }; j2.vy = -26; j2.x = 0.1; j2.y = 1.4;
  const ev2 = passoCaixas(cx, j2, dt, () => 0.5);
  assert.equal(cx[0].quebrada, true); assert.ok(ev2.frutas >= 5 && ev2.frutas <= 10);
});

caso('caixa reforcada: deslize e explosao quebram', () => {
  const j = novo(0, 0, 0); j.deslize = 0.5; const cx = [caixa('reforcada', 0.6, 0)];
  passoCaixas(cx, j, dt, () => 0.5); assert.equal(cx[0].quebrada, true);
  const cx2 = [caixa('nitro', 0, 5), caixa('reforcada', 1, 5)];
  const j3 = novo(20, 0, 20); cx2[0].contagem = null;
  // explode o nitro por toque
  const j4 = novo(0, 0, 5); const ev = passoCaixas(cx2, j4, dt);
  assert.ok(ev.explosoes.length >= 1); assert.equal(cx2[1].quebrada, true);
});

caso('multipla: quica 3,2 m com fruta por pulo na janela de 10 s; giro quebra; depois da janela o pulo quebra', () => {
  const cx = [caixa('multipla')];
  const j = novo(0, 0, 0); j.y = 1.0; j.noChao = false; j.vy = -3;
  let ev = passoCaixas(cx, j, dt, () => 0.5);
  assert.equal(ev.quique, 3.2); assert.equal(ev.frutas, 1); assert.equal(cx[0].quebrada, false); assert.equal(cx[0].janela > 9.9, true);
  for (let t = 0; t < 10.2; t += dt) passoCaixas(cx, novo(9, 0, 9), dt, () => 0.5);
  const j2 = novo(0, 0, 0); j2.y = 1.0; j2.noChao = false; j2.vy = -3;
  ev = passoCaixas(cx, j2, dt, () => 0.5);
  assert.equal(cx[0].quebrada, true);
  const cx2 = [caixa('multipla')]; const j3 = novo(0.6, 0, 0); j3.giro = 0.3;
  passoCaixas(cx2, j3, dt, () => 0.5); assert.equal(cx2[0].quebrada, true);
});

caso('detonador: giro (ou pulo) detona UMA vez e explode so o nitro ligado pela instancia', () => {
  const det = caixa('detonador', 0, 0, { chave: 'hubb:5:5', liga: ['hubb:5:2'] });
  const alvo = caixa('nitro', 10, 0, { chave: 'hubb:5:2' });
  const outro = caixa('nitro', -10, 0, { chave: 'hubb:5:9' });
  const cx = [det, alvo, outro];
  const j = novo(0.6, 0, 0); j.giro = 0.3;
  const ev = passoCaixas(cx, j, dt);
  assert.equal(ev.detonou.length, 1); assert.equal(alvo.quebrada, true); assert.equal(outro.quebrada, false);
  assert.equal(det.quebrada, false);
  assert.equal(ev.explosoes.length, 1);
  const ev2 = passoCaixas(cx, j, dt); assert.equal(ev2.detonou.length, 0);
});

caso('plataforma: sobe 20 m a 4 m/s quando o Crash pisa, leva o Crash e o topo vira chao', () => {
  const pl = criarPlataforma({ x: 0, y: 0, z: 0 }); const lista = [pl];
  const m2 = mundoComMecanismos(mundo, lista);
  const j = novo(5, 0, 0);
  passoMecanismos(lista, j, dt); assert.equal(pl.estado, 'parada');
  j.x = 0; j.y = 0; j.noChao = true;
  for (let t = 0; t < 2; t += dt) { passoMecanismos(lista, j, dt); passoJogador(j, {}, dt, m2); }
  assert.equal(pl.estado, 'subindo'); assert.ok(Math.abs(pl.dy - 8) < 0.3, `dy=${pl.dy}`); assert.ok(Math.abs(j.y - pl.y) < 0.2 && j.noChao, `j.y=${j.y} pl.y=${pl.y}`);
  for (let t = 0; t < 4; t += dt) { passoMecanismos(lista, j, dt); passoJogador(j, {}, dt, m2); }
  assert.equal(pl.estado, 'em_cima'); assert.ok(Math.abs(pl.y - PLATAFORMA.subida_m) < 1e-6); assert.ok(j.noChao && Math.abs(j.y - 20) < 0.2);
  assert.equal(m2.chao(0, 25, 0), 20); assert.equal(m2.chao(10, 25, 0), 0);
});

caso('pendulo: balanca +-50 graus em 4 s; fere quem esta na tora, uma vez a cada 1,5 s', () => {
  const pe = criarPendulo({ x: 0, y: 10, z: 0 }); const j = novo(0, 0, 0);
  let fer = 0, max = 0;
  // Crash sob a tora (x = 0, y do centro da tora = pivo - 7,3 = 2,7 -> sobe o Crash para dentro da tora quando ela passa em baixo)
  j.y = 2.7 - 0.5; j.x = 0; j.z = 0;
  for (let t = 0; t < 4; t += dt) { const r = passoMecanismos([pe], j, dt); max = Math.max(max, Math.abs(pe.ang)); if (r.ferir) fer++; j.y = 2.2; j.z = 0; }
  assert.ok(Math.abs(max - PENDULO.amplitude_graus * Math.PI / 180) < 0.02);
  assert.ok(fer >= 1 && fer <= 3, `ferimentos=${fer}`);
  const longe = novo(30, 0, 30); assert.equal(passoMecanismos([criarPendulo({ x: 0, y: 10, z: 0 })], longe, dt).ferir, false);
});

caso('tora que cai: explosao a menos de 4,5 m a derruba para longe da explosao e vira ponte solida', () => {
  const t1 = criarToraQueda({ x: 0, y: 0, z: 0 }); const lista = [t1];
  const j = novo(30, 0, 30);
  passoMecanismos(lista, j, dt, { explosoes: [{ x: 10, y: 0, z: 0 }] }); assert.equal(t1.estado, 'em_pe');
  const r = passoMecanismos(lista, j, dt, { explosoes: [{ x: -2.6, y: 0, z: 0 }] });
  assert.equal(t1.estado, 'caindo'); assert.ok(t1.dx > 0.99); assert.equal(r.eventos[0].tipo, 'tora_cai');
  for (let t = 0; t < 6 && t1.estado !== 'caida'; t += dt) passoMecanismos(lista, j, dt);
  assert.equal(t1.estado, 'caida');
  const m2 = mundoComMecanismos(mundo, lista);
  assert.equal(m2.chao(8, 5, 0), TORA.topo_deitada_m);     // em cima do tronco deitado
  assert.equal(m2.chao(8, 5, 6), 0);                       // ao lado
  assert.equal(m2.chao(8, 0.5, 0), 0);                     // abaixo do topo: o tronco nao e chao
});

caso('piranha: morde de perto, cospe a 5,5-14 m, bola fere (giro rebate) e giro/golpe forte a matam', () => {
  const pi = criarPiranha({ x: 0, y: 0, z: 0 });
  const j = novo(0.8, 0, 0);
  assert.equal(passoMecanismos([pi], j, dt).ferir, true);
  const pi2 = criarPiranha({ x: 0, y: 0, z: 0 }), j2 = novo(10, 0, 0);
  const ev = passoMecanismos([pi2], j2, dt);
  const tiro = ev.eventos.find((e) => e.tipo === 'piranha_cospe'); assert.ok(tiro);
  assert.ok(tiro.bola.vx > 7);
  const bolas = [tiro.bola];
  let fer = false; for (let t = 0; t < 2 && bolas.length; t += dt) fer = passoBolas(bolas, j2, dt).ferir || fer;
  assert.equal(fer, true);
  const b2 = [{ ...tiro.bola, t: 0 }, ]; j2.giro = 0.3; b2[0].x = 9.5; b2[0].z = 0; b2[0].y = 0.8;
  assert.ok(passoBolas(b2, j2, dt).rebatidas >= 1 && b2.length === 0);
  const pi3 = criarPiranha({ x: 0, y: 0, z: 0 }), j3 = novo(1.2, 0, 0); j3.giro = 0.3;
  const e3 = passoMecanismos([pi3], j3, dt); assert.equal(pi3.morta, true); assert.equal(e3.ferir, false);
  const pi4 = criarPiranha({ x: 0, y: 0, z: 0 }), j4 = novo(1.5, 0, 0); j4.golpeForte = 0.2;
  passoMecanismos([pi4], j4, dt); assert.equal(pi4.morta, true);
});

caso('coletaveis: gema (6 cores), cristal, vida extra e saude pelo nome do objeto', () => {
  assert.deepEqual(tipoDoColetavel('GEM_PURPLE'), { tipo: 'gema', cor: 3 });
  assert.deepEqual(tipoDoColetavel('GEM_CLEAR'), { tipo: 'gema', cor: 5 });
  assert.equal(tipoDoColetavel('CRYSTAL').tipo, 'cristal');
  assert.equal(tipoDoColetavel('EXTRALIFENINA').tipo, 'vida');
  assert.equal(tipoDoColetavel('EXTRALIFECRATE'), null);
  assert.equal(tipoDoColetavel('REDWUMPA106').tipo, 'fruta');
  assert.equal(tipoDoColetavel('POWER_CRYSTAL'), null);
  const placar = { vidas: 3, frutas: 0 };
  coletar(placar, { tipo: 'gema', cor: 2 }); coletar(placar, { tipo: 'gema', cor: 2 }); coletar(placar, { tipo: 'vida' }); coletar(placar, { tipo: 'cristal' });
  assert.deepEqual(placar.gemas, [0, 0, 2, 0, 0, 0]); assert.equal(placar.vidas, 4); assert.equal(placar.cristais, 1);
});

caso('navegacao: grafo de posicoes liga so o que tem chao/sem parede; caminho contorna a parede; passeio sorteia no alcancavel', () => {
  // chao em x,z in [-20,20]; parede em x = 0 para |z| < 10 (so passa por z >= 10)
  const m = { chao: (x, y, z) => (Math.abs(x) < 20 && Math.abs(z) < 20 ? 0 : null), parede: (x, y, z, dx, dz, d) => { const x2 = x + dx * d, z2 = z + dz * d; return ((x < 0) !== (x2 < 0)) && Math.abs((z + z2) / 2) < 10; } };
  const nos = [{ x: -10, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: -8, y: 0, z: 14 }, { x: 8, y: 0, z: 14 }, { x: 60, y: 0, z: 0 }];
  const g = construirGrafo(nos, m, { alcance: 25 });
  assert.ok(!g.viz[0].includes(1), 'parede entre 0 e 1');
  assert.deepEqual(caminho(g, 0, 1), [0, 2, 3, 1]);
  assert.deepEqual(caminho(g, 0, 4), []);       // 4 esta fora do chao e longe
  assert.equal(noMaisPerto(g, { x: -9, y: 0, z: 1 }), 0);
  const p = passeio(g, { x: -9, y: 0, z: 1 }, { x: -10, y: 0, z: 0 }, () => 0.9, { min: 3, max: 40 });
  assert.ok(p.length >= 2 && p[0] === nos[0]);
});

console.log(`\n${ok} casos aprovados`);
