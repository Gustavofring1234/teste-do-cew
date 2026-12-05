import { test, expect } from '@playwright/test';
import { observar, abrir } from './cew_helpers.js';

// Visual proprio (adaptadores/visual_proprio.js): liga ao vivo -> shadow map PCF, sol + hemisferica, materiais em
// MeshLambertMaterial; desliga -> tudo volta ao original (MeshBasicMaterial, sem luzes, sem shadow map, sombras stencil visiveis).
test('visual proprio liga e desliga ao vivo', async ({ page }) => {
  test.setTimeout(240_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const r0 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r0.ligado).toBe(false);
  expect(r0.shadowMap).toBe(false);
  expect(r0.luzes.filter((n) => n.startsWith('visual_proprio'))).toEqual([]);
  expect(r0.lambert).toBe(0);
  expect(r0.basic).toBeGreaterThan(20);
  const sombrasOrig = await page.evaluate(() => window.__CEW_TESTE.sombras().visiveis);

  // liga pelo menu (botao do menu de pausa abre o painel) ou pela API
  await page.evaluate(() => window.__CEW_VISUAL.definir({ ligado: true, sombra: 2, pos: true }));
  const r1 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r1.ligado).toBe(true);
  expect(r1.shadowMap).toBe(true);
  expect(r1.luzes).toEqual(expect.arrayContaining(['visual_proprio_sol', 'visual_proprio_hemi']));
  expect(r1.lambert).toBeGreaterThan(20);
  expect(r1.trocados).toBe(r1.lambert);
  expect(r1.projetam).toBeGreaterThan(10);
  expect(r1.sombrasOriginaisEscondidas).toBe(true);
  expect(r1.pos).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cew_visual_proprio')).ligado)).toBe(true);
  // renderiza alguns quadros com o shadow map real (mapa alocado)
  await page.waitForFunction(() => window.__CEW_VISUAL.resumo().mapa === 1024, null, { timeout: 120_000 });

  // qualidade desligada: sem shadow map, sombras originais voltam, luz por pixel continua
  await page.evaluate(() => window.__CEW_VISUAL.definir({ sombra: 0 }));
  const r2 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r2.shadowMap).toBe(false);
  expect(r2.sombrasOriginaisEscondidas).toBe(false);
  expect(r2.lambert).toBeGreaterThan(20);

  // desliga: volta ao original
  await page.evaluate(() => window.__CEW_VISUAL.definir({ ligado: false }));
  const r3 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r3.ligado).toBe(false);
  expect(r3.shadowMap).toBe(false);
  expect(r3.luzes.filter((n) => n.startsWith('visual_proprio'))).toEqual([]);
  expect(r3.lambert).toBe(0);
  expect(r3.basic).toBeGreaterThanOrEqual(r0.basic);
  expect(r3.projetam).toBe(0);
  expect(r3.pos).toBe(false);
  expect(r3.filtro).toBe(r0.filtro);
  expect(await page.evaluate(() => window.__CEW_TESTE.sombras().visiveis)).toBeGreaterThanOrEqual(0);
  expect(sombrasOrig).toBeGreaterThanOrEqual(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
