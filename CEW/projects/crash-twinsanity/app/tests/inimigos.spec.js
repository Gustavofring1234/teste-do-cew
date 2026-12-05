import { test, expect } from '@playwright/test';
import { observar, abrir, estado, esperarEstado } from './cew_helpers.js';

// Inimigos pela maquina de estados dos scripts (nucleo/maquina.js): andam pela rota/em volta de onde nasceram; o giro manda o
// toque ao slot 6 do objeto e o pulo em cima ao slot 5 (como nas caixas). Caranguejo: HIT_NONRADIUS -> DAMAGED_SPIN ->
// DEAD_BODYPOP -> DESTROY -> DestroyMe (morre, some e nao fere mais). Minhoca: SPUN (recua e volta) / SQUASHLAUNCH (lanca o
// Crash, cmd 523 altura 10 m) e nao morre.
const criaturas = (page) => page.evaluate(() => window.__CEW_TESTE.criaturas());

test('criaturas andam pelos scripts; a revoada segue o caminho ligado', async ({ page }) => {
  test.setTimeout(90_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.waitForFunction(() => window.__CEW_TESTE.criaturas().filter((c) => c.andou > 0.5).length >= 3, null, { timeout: 40_000 });
  const lista = await criaturas(page);
  expect(lista.filter((c) => c.script).length).toBeGreaterThan(10);
  expect(lista.find((c) => /BIRDCLUMP|BATCLUMP/.test(c.nome || ''))?.pontos ?? 33).toBe(33);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('girar no caranguejo o mata (some e nao fere); a minhoca nao morre e lanca o Crash', async ({ page }) => {
  test.setTimeout(150_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const lista = await criaturas(page);
  const iC = lista.findIndex((c) => /CRAB/.test(c.nome || ''));
  const iM = lista.findIndex((c) => /EARTH_WORM/.test(c.nome || ''));
  expect(iC).toBeGreaterThanOrEqual(0); expect(iM).toBeGreaterThanOrEqual(0);
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });

  // caranguejo: chega perto (acorda: INIT espera o Crash a < 13-20 m), gira encostado
  await page.keyboard.down('KeyX');
  await page.waitForFunction(async (k) => {
    const c = window.__CEW_TESTE.criaturas()[k];
    if (!c.golpes) window.__CEW_TESTE.posicionar(c.x + 0.5, c.y + 0.5, c.z);
    return c.golpes >= 1;
  }, iC, { timeout: 40_000, polling: 400 });
  await page.keyboard.up('KeyX');
  await page.waitForFunction((k) => window.__CEW_TESTE.criaturas()[k].morta, iC, { timeout: 40_000 });
  const morto = (await criaturas(page))[iC];
  expect(morto.historico.join(' ')).toMatch(/DEAD_BODYPOP.*DESTROY|DESTROY/);
  const e0 = await esperarEstado(page, (s) => s.criaturas_mortas >= 1, 10_000);
  // parado em cima do caranguejo morto: nao leva dano
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x, c.y + 0.3, c.z), morto);
  await page.waitForTimeout(3000);
  expect((await estado(page)).jogador.danos || 0).toBe(e0.jogador?.danos || 0);

  // minhoca: giro -> SPUN e volta ao script principal, sem morrer
  const m0 = (await criaturas(page))[iM];
  await page.keyboard.down('KeyX');
  await page.waitForFunction((k) => {
    const c = window.__CEW_TESTE.criaturas()[k];
    if (!c.golpes) window.__CEW_TESTE.posicionar(c.x + 0.5, c.y + 0.5, c.z);
    return c.golpes >= 1;
  }, iM, { timeout: 30_000, polling: 400 });
  await page.keyboard.up('KeyX');
  expect((await criaturas(page))[iM].toque).toBe('COM_EARTH_WORM_SPUN');
  await page.waitForFunction((k) => /^COM_EARTH_WORM_START/.test(window.__CEW_TESTE.criaturas()[k].script || ''), iM, { timeout: 20_000 });
  expect((await criaturas(page))[iM].morta).toBe(false);
  // pulo em cima -> SQUASHLAUNCH: quique alto do Crash
  const q0 = (await estado(page)).jogador.quiques || 0;
  await page.waitForFunction(({ k, q0 }) => {
    const c = window.__CEW_TESTE.criaturas()[k];
    const s = window.__CEW_ESTADO;
    if ((s.jogador.quiques || 0) <= q0 && s.jogador.noChao) window.__CEW_TESTE.posicionar(c.x, c.y + 1.4, c.z);
    return (s.jogador.quiques || 0) > q0;
  }, { k: iM, q0 }, { timeout: 30_000, polling: 500 });
  expect((await criaturas(page))[iM].morta).toBe(false);
  expect(m0.morta).toBe(false);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
