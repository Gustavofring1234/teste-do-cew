import { test, expect } from '@playwright/test';
import { observar, abrir, esperarEstado, semCaixaEmCima } from './cew_helpers.js';

// Particulas dos scripts (DoParticle, cmd 10 -> indice do sistema na secao 8 do Default.rm2): giro do Crash = CRASH_SPIN1,
// caixa quebrada = CRATE_BREAK (COM_BASIC_CRATE_BREAK).
test('particulas: giro e caixa quebrada soltam os sistemas dos scripts', async ({ page }) => {
  test.setTimeout(90_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('KeyX');
  const e1 = await esperarEstado(page, (s) => (s.particulas?.ultimas || []).includes('CRASH_SPIN1'), 15_000);
  expect(e1.particulas.vivas).toBeGreaterThan(0);
  const cxs = await page.evaluate(() => window.__CEW_TESTE.caixas());
  const a = cxs.find((c) => c.tipo === 'basica' && semCaixaEmCima(cxs)(c));
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x, c.y + c.altura + 0.3, c.z), a);
  await esperarEstado(page, (s) => (s.particulas?.ultimas || []).includes('CRATE_BREAK'), 20_000);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
