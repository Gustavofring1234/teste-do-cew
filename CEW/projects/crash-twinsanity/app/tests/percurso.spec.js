import { test, expect } from '@playwright/test';
import { observar, abrir, estado } from './cew_helpers.js';

// Percurso da ilha: a montagem da praia traz os 10 pedacos do hub (beach, huba, hubb, highpath, bossarea, hubc, hubd, pier,
// totemex, docent + alwayson); ?inicio=<pedaco> comeca no CRASH daquele pedaco (coordenadas ja no mundo da montagem).
// Ordem da ilha (ligacoes.json, paredes de carregamento): beach -> huba -> hubb -> highpath -> bossarea.
const ORDEM = ['beach', 'huba', 'hubb', 'highpath', 'bossarea'];

for (const peca of ORDEM) {
  test(`percurso: ?inicio=${peca} pousa no chao com objetos, camera e colisao do pedaco`, async ({ page }) => {
    test.setTimeout(90_000);
    const obs = observar(page);
    await abrir(page, `/jogo.html?inicio=${peca}`);
    const e = await estado(page);
    expect(e.mapa.pecas).toEqual(expect.arrayContaining(ORDEM));
    expect(e.inicio).toBe(peca === 'beach' ? 'beach' : peca);
    expect(e.cenas[`hub-${peca}`].instanciadas).toBeGreaterThan(20);
    expect(await page.evaluate(() => window.__CEW_TESTE.zonas().length)).toBeGreaterThan(20);
    await page.waitForFunction(() => window.__CEW_ESTADO?.jogador?.noChao, null, { timeout: 15_000 });
    const j = (await estado(page)).jogador;
    expect(j.mortes).toBe(0);
    const chao = await page.evaluate((p) => window.__CEW_TESTE.chao(p.x, p.y + 1, p.z), j);
    expect(Math.abs(chao - j.y)).toBeLessThan(0.6);
    expect(obs.erros, obs.erros.join('\n')).toEqual([]);
  });
}

test('percurso: da plataforma de highpath ao pe da bossarea ha caminho (3 pulos) e o piso da arena e solido', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach&inicio=highpath');
  const r = await page.evaluate(() => {
    const x = window.__CEW_TESTE.rota({ x: 38.5, y: 25.7, z: 95.7 }, { passo: 1.0, vao: 6.5, sobe: 1.8, max: 200000 });
    return { achou: x.achou, pulos: x.caminho.filter((c) => c.pulo).length, n: x.caminho.length };
  });
  expect(r.achou).toBe(true);
  expect(r.pulos).toBeLessThan(10);
  // plataforma rigida (TRAINING_PATH_PLATFORM) e piso da arena (620/627) tem colisao pelo modelo
  const topo = await page.evaluate(() => [window.__CEW_TESTE.chao(64, 60, 191.9), window.__CEW_TESTE.chao(41, 40, 68.8), window.__CEW_TESTE.chao(38.4, 40, 68.8)]);
  expect(topo[0]).toBeGreaterThan(36); expect(topo[1]).toBeGreaterThan(24); expect(topo[2]).toBeGreaterThan(24);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

// Rota completa praia -> hub -> bossarea por etapas (teleportes entre os trechos que a busca a pe confirma em
// tests/percurso_node.mjs: beach->huba->hubb->pe da highpath; a subida das plataformas moveis da highpath e o salto ate a
// bossarea ficam por teleporte - PROVISORIO). Em cada etapa o Crash pousa no chao (sem cair no vazio) e a 1a etapa confere a
// ligacao dos pedacos (barreiras de carregamento abertas, 10 pedacos montados).
const ETAPAS = [
  ['beach', 6.3, 0.1, -39.6], ['huba', -148.4, 0, 155.3], ['hubb', -64, 0, 230.3],
  ['pe da highpath', 46, 31, 249], ['highpath', 64.5, 36.2, 234.9], ['bossarea', 38.5, 25.7, 95.7],
];
test('percurso: "Jogar" comeca em huba (raiz da montagem, CRASH de huba) e ?fase=beach muda a raiz', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html');
  const e = await estado(page);
  expect(e.fase).toBe('huba');
  expect(e.mapa.raiz).toBe('levels\\earth\\hub\\huba');
  expect(e.mapa.pecas).toEqual(expect.arrayContaining(['beach', 'huba', 'hubb', 'highpath', 'bossarea']));
  expect(e.inicio).toBeNull();
  await page.waitForFunction(() => window.__CEW_ESTADO?.jogador?.noChao, null, { timeout: 15_000 });
  const j = (await estado(page)).jogador;
  expect(Math.hypot(j.x - -77.96, j.z - 113.72)).toBeLessThan(3);   // CRASH da cena hub-huba (no mundo da montagem de huba)
  expect(j.mortes).toBe(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

// as etapas abaixo usam coordenadas do mundo da montagem da praia (?fase=beach)
test('percurso: rota por etapas da praia ate a bossarea sem cair no vazio e com o chefe montado', async ({ page }) => {
  test.setTimeout(180_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const e0 = await estado(page);
  expect(e0.mapa.pecas).toEqual(expect.arrayContaining(['beach', 'huba', 'hubb', 'highpath', 'bossarea']));
  expect(e0.colisao_fonte.barreiras_de_carregamento_abertas).toBeGreaterThan(0);
  for (const [nome, x, y, z] of ETAPAS) {
    await page.evaluate(([a, b, c]) => window.__CEW_TESTE.posicionar(a, b + 1.5, c), [x, y, z]);
    await page.waitForFunction(() => window.__CEW_ESTADO?.jogador?.noChao, null, { timeout: 15_000 });
    const j = (await estado(page)).jogador;
    expect(j.mortes, `morreu em ${nome}`).toBe(0);
    expect(Math.abs(j.y - y), `altura em ${nome}`).toBeLessThan(2.5);
  }
  expect(await page.evaluate(() => window.__CEW_TESTE.chefe())).not.toBeNull();
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

// Subida da highpath: a plataforma movel (TRAINING_PATH_PLATFORM2, nucleo/mecanismos.js) sobe 20 m quando o Crash pisa nela; de cima
// (y 56,8) ha caminho a pe/pulos ate o CRASH e o piso da arena da bossarea. A subida em si e conferida em hub.spec.js (leva ~1 min
// de relogio com a maquina ocupada); aqui o gancho `plataformaEmCima` pula a espera. PROVISORIO: o trecho pe da highpath -> plataforma
// (salto de ~6 m da borda do poco para a plataforma, 5 m abaixo) nao e achado pela busca conservadora e fica por teleporte.
test('percurso: a plataforma da highpath leva o Crash para cima e dali ha caminho a pe ate a bossarea', async ({ page }) => {
  test.setTimeout(240_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const pl = (await page.evaluate(() => window.__CEW_TESTE.mecanismos())).find((m) => m.tipo === 'plataforma');
  expect(pl, 'plataforma da highpath').toBeTruthy();
  await page.evaluate((p) => window.__CEW_TESTE.posicionar(p.x, p.y + 0.3, p.z), pl);
  await page.waitForFunction(() => window.__CEW_TESTE.mecanismos().find((m) => m.tipo === 'plataforma').estado === 'subindo', null, { timeout: 15_000 });
  const topo = await page.evaluate(() => window.__CEW_TESTE.plataformaEmCima());
  expect(topo.y - pl.y).toBeGreaterThan(19);
  await page.evaluate((t) => window.__CEW_TESTE.posicionar(t.x, t.y + 0.4, t.z), topo);
  await page.waitForFunction(() => window.__CEW_ESTADO?.jogador?.noChao, null, { timeout: 20_000 });
  for (const alvo of [{ x: 38.5, y: 25.7, z: 95.7 }, { x: 41, y: 25, z: 68.8 }]) {
    const r = await page.evaluate((al) => { const x = window.__CEW_TESTE.rota(al, { passo: 1, vao: 6.5, sobe: 1.8, max: 200000 }); return { achou: x.achou, pulos: x.caminho.filter((c) => c.pulo).length }; }, alvo);
    expect(r.achou, `rota do topo ate ${JSON.stringify(alvo)}`).toBe(true);
    expect(r.pulos).toBeLessThan(6);
  }
  expect((await estado(page)).jogador.mortes).toBe(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
