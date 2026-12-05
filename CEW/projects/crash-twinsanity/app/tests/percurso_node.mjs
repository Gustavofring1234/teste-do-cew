// Percurso praia -> hub -> bossarea SEM navegador (node tests/percurso_node.mjs): monta a colisao real das pecas da montagem
// (web/dados/colisao + matrizes de dados/mapas/ligacoes.json, como jogo.js) e procura um caminho andavel/pulavel entre os
// pontos de partida (entidades CRASH) de cada pedaco na ordem da ilha: beach -> huba -> hubb -> highpath -> bossarea.
// Pulos: vao ate 6,5 m e degrau de 1,8 m (pulo do Crash 2,25 m; corrida 9 m/s) - a busca e conservadora no plano e generosa na subida.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { criarColisao } from '../src/adaptadores/colisao.js';
import { acharRota } from '../src/nucleo/rota.js';

const D = new URL('../../web/', import.meta.url);
const ler = (p) => JSON.parse(fs.readFileSync(new URL(p, D)));
if (!fs.existsSync(new URL('dados/mapas/ligacoes.json', D))) { console.log('sem dados do jogo (web/dados): percurso ignorado'); process.exit(0); }
const lig = ler('dados/mapas/ligacoes.json');
const ind = ler('dados/colisao/indice.json').pedacos;
const sup = ler('dados/colisao/superficies.json').superficies;
const solida = new Set(sup.filter((x) => x.solido_jogador).map((x) => x.id));
const mortais = new Set(sup.filter((x) => x.mortal).map((x) => x.id));
const RAIZ = 'levels\\earth\\hub\\beach';
const pecas = lig.montagens[RAIZ].pecas.filter((p) => !p.chunk.endsWith('\\alwayson'));

const tris = [], perigo = [];
for (const p of pecas) {
  const ic = ind[p.chunk]; if (!ic) continue;
  const buf = fs.readFileSync(new URL(ic.arquivo, D));
  const n = buf.readUInt32LE(0);
  const f = new Float32Array(buf.buffer.slice(buf.byteOffset + 4, buf.byteOffset + 4 + n * 36));
  const s = new Uint16Array(buf.buffer.slice(buf.byteOffset + 4 + n * 36, buf.byteOffset + 4 + n * 38));
  const M = p.matriz;
  for (let i = 0; i < n; i++) {
    const w = [];
    for (let v = 0; v < 3; v++) { const x = f[9 * i + 3 * v], y = f[9 * i + 3 * v + 1], z = f[9 * i + 3 * v + 2]; w.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]); }
    if (mortais.has(s[i])) perigo.push(...w);
    if (solida.has(s[i]) && s[i] !== 27) tris.push(...w);   // barreiras de carregamento (27) abertas: todos os vizinhos montados
  }
}
const mundo = criarColisao(new Float32Array(tris), { celula: 2 });
const gp = criarColisao(new Float32Array(perigo), { celula: 2 });
mundo.perigo = (x, y, z) => { const h = gp.chao(x, y + 0.6, z); return h != null && y - h <= 0.35 ? 'x' : null; };

// pontos de partida (CRASH de cada pedaco, no mundo) e passagens (centro das paredes de ligacao no mundo)
const spawn = {};
for (const p of pecas) {
  const nome = p.chunk.split('\\').pop();
  const cena = lig.chunks[p.chunk]?.cena_asset_id;
  const man = ler('asset_manifest.json').assets.find((a) => a.id === cena);
  if (!man) continue;
  const c = JSON.parse(fs.readFileSync(new URL(man.caminho_web, D)));
  const e = c.entidades.find((x) => x.tipo_original === 'CRASH');
  if (!e) continue;
  const [x, y, z] = e.posicao_m, M = p.matriz;
  spawn[nome] = { x: M[0] * x + M[4] * y + M[8] * z + M[12], y: M[1] * x + M[5] * y + M[9] * z + M[13], z: M[2] * x + M[6] * y + M[10] * z + M[14] };
}
// Achado: a pe, a praia chega a huba e hubb e ao pe da highpath ((46,31,249), 23 m do CRASH dela); dali a subida (plataformas
// moveis TRAINING_PATH_PLATFORM) e a bossarea (y 25,7; ligada a praia por beach->bossarea tipo 2 a +41,+42,+72 m) nao tem caminho
// estatico. Exigidos: beach>huba e huba>hubb. CEW_TRECHOS="a>b,c>d" troca a lista; sem ela roda so o trecho exigido (a busca completa leva minutos).
console.log("spawns", JSON.stringify(spawn, (k, v) => (typeof v === "number" ? +v.toFixed(1) : v)));
const trechos = (process.env.CEW_TRECHOS || 'beach>huba,huba>hubb').split(',').map((t) => t.split('>'));
const exigidos = process.env.CEW_TRECHOS ? 0 : 1;
let ok = 0;
for (const [a, b] of trechos) {
  const t0 = Date.now();
  const pa = { ...spawn[a], y: spawn[a].y + 0.5 };
  const r = acharRota(mundo, pa, spawn[b], { passo: 1.0, vao: 6.5, sobe: 1.8, max: +(process.env.CEW_MAX || 700000) });
  console.log(`${a} -> ${b}: ${r.achou ? 'caminho' : 'SEM caminho'} (${r.caminho.length} pontos, ${r.caminho.filter((c) => c.pulo).length} pulos, ${r.expandidos} nos, ${Date.now() - t0} ms, restou ${r.distancia_final.toFixed(1)} m)${r.achou ? '' : ' regiao alcancada ' + JSON.stringify(r.limites, (k, v) => (typeof v === 'number' ? +v.toFixed(0) : v))}`);
  if (!r.achou) console.log("  mais perto:", JSON.stringify(r.caminho.slice(-1)[0], (k, v) => (typeof v === "number" ? +v.toFixed(1) : v)));
  if (r.achou) ok++;
}
// cobertura minima exigida: a praia chega ate o hub e ate o pe do chefe pelo menos nos 2 primeiros trechos (os demais so informam)
assert.ok(ok >= Math.max(exigidos, 0) && (exigidos === 0 || ok === trechos.length), `trechos com caminho: ${ok}/${trechos.length}`);
console.log(`${ok}/${trechos.length} trechos com caminho`);
