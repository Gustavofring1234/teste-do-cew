import { test, expect } from '@playwright/test';
import { observar, abrir, estado, esperarEstado } from './cew_helpers.js';

// Inimigos pela maquina de estados dos scripts (nucleo/maquina.js): andam pela rota/em volta de onde nasceram; o giro manda o
// toque ao slot 6 do objeto e o pulo em cima ao slot 5 (como nas caixas). Caranguejo: HIT_NONRADIUS -> DAMAGED_SPIN ->
// DEAD_BODYPOP -> DESTROY -> DestroyMe (morre, some e nao fere mais). Minhoca: SPUN (recua e volta) / SQUASHLAUNCH (lanca o
// Crash, cmd 523 altura 10 m) e nao morre.
const criaturas = (page) => page.evaluate(() => window.__CEW_TESTE.criaturas());
// As criaturas andam no quadro (dt limitado a 0,1 s) e o Crash no passo fixo (5 passos/quadro): a ~0,5-1 fps esperas de relogio
// quase nao avancam o jogo. Tudo em tempo de JOGO pelo gancho avancar, num so evaluate.
// encosta o Crash na criatura k e gira ate ela registrar o golpe
const girarNa = (page, k) => page.evaluate((k) => {
  const T = window.__CEW_TESTE;
  for (let i = 0; i < 40; i++) {
    const c = T.criaturas()[k];
    if (c.golpes >= 1) return true;
    T.posicionar(c.x + 0.5, c.y + 0.5, c.z);
    T.avancar(0.5, `(e) => e.criaturas[${k}].golpes >= 1`, { girar: true });
  }
  return T.criaturas()[k].golpes >= 1;
}, k);

test('criaturas andam pelos scripts; a revoada segue o caminho ligado', async ({ page }) => {
  test.setTimeout(90_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.evaluate(() => window.__CEW_TESTE.avancar(20, '(e) => e.criaturas.filter((c) => c.andou > 0.5).length >= 3'));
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
  expect(await girarNa(page, iC)).toBe(true);
  await page.evaluate((k) => window.__CEW_TESTE.avancar(15, `(e) => e.criaturas[${k}].morta`), iC);
  await page.waitForFunction((k) => window.__CEW_TESTE.criaturas()[k].morta, iC, { timeout: 40_000 });
  const morto = (await criaturas(page))[iC];
  expect(morto.historico.join(' ')).toMatch(/DEAD_BODYPOP.*DESTROY|DESTROY/);
  const e0 = await esperarEstado(page, (s) => s.criaturas_mortas >= 1, 10_000);
  // parado em cima do caranguejo morto: nao leva dano
  await page.evaluate((c) => { window.__CEW_TESTE.posicionar(c.x, c.y + 0.3, c.z); window.__CEW_TESTE.avancar(3); }, morto);
  expect((await estado(page)).jogador.danos || 0).toBe(e0.jogador?.danos || 0);

  // minhoca: giro -> SPUN e volta ao script principal, sem morrer
  const m0 = (await criaturas(page))[iM];
  expect(await girarNa(page, iM)).toBe(true);
  expect((await criaturas(page))[iM].toque).toBe('COM_EARTH_WORM_SPUN');
  await page.evaluate((k) => window.__CEW_TESTE.avancar(15, `(e) => /^COM_EARTH_WORM_START/.test(e.criaturas[${k}].script || '')`), iM);
  await page.waitForFunction((k) => /^COM_EARTH_WORM_START/.test(window.__CEW_TESTE.criaturas()[k].script || ''), iM, { timeout: 20_000 });
  expect((await criaturas(page))[iM].morta).toBe(false);
  // pulo em cima -> SQUASHLAUNCH: quique alto do Crash
  const q0 = (await estado(page)).jogador.quiques || 0;
  await page.evaluate(({ k, q0 }) => {
    const T = window.__CEW_TESTE;
    for (let i = 0; i < 30 && (window.__CEW_ESTADO.jogador.quiques || 0) <= q0; i++) {
      const c = T.criaturas()[k];
      T.posicionar(c.x, c.y + 1.4, c.z);
      T.avancar(0.6, `(e) => (e.jogador.quiques || 0) > ${q0}`);
    }
  }, { k: iM, q0 });
  await page.waitForFunction((q0) => (window.__CEW_ESTADO.jogador.quiques || 0) > q0, q0, { timeout: 30_000 });
  expect((await criaturas(page))[iM].morta).toBe(false);
  expect(m0.morta).toBe(false);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
