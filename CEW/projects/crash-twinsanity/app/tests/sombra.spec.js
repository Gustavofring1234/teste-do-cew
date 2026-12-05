import { test, expect } from '@playwright/test';
import { observar, abrir, estado } from './cew_helpers.js';

// Sombras pelos comandos de criacao (187 SetShadow, 188 SetShadowCircle, 189 SetShadowMesh): o Crash tem 5 circulos + 12
// segmentos presos as juntas, projetados no chao; caixas e criaturas com SetShadow tem 1 disco. Personagens iluminados pela
// luz da fase (ambiente + direcionais + pontuais do .sm2).
test('sombra do Crash nas juntas e personagens iluminados', async ({ page }) => {
  test.setTimeout(90_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.waitForTimeout(800);
  const s = await page.evaluate(() => window.__CEW_TESTE.sombras());
  expect(s.crash.partes).toBe(17);
  expect(s.crash.visiveis).toBeGreaterThan(10);
  const j = (await estado(page)).jogador;
  expect(Math.abs(s.crash.y - j.y)).toBeLessThan(0.3);     // no chao, sob o Crash
  expect(s.total).toBeGreaterThan(20);                       // caixas e criaturas com SetShadow
  // pula: a sombra fica no chao e clareia com a altura
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__CEW_ESTADO.jogador.y - (window.__CEW_TESTE.sombras().crash.y ?? 0) > 1, null, { timeout: 10_000 });
  const s2 = await page.evaluate(() => window.__CEW_TESTE.sombras());
  expect(s2.crash.opacidade).toBeLessThan(s.crash.opacidade);
  const l = await page.evaluate(() => window.__CEW_TESTE.luzes());
  expect(l.personagens).toBeGreaterThan(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
