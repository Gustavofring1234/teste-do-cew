import { test, expect } from '@playwright/test';
import { observar, abrir, esperarEstado, semCaixaEmCima } from './cew_helpers.js';

// Sons do original: DoSound dos scripts -> slot do objeto -> id -> OGG (dados/sons/beach.json). O pulo do Crash toca o slot 0
// de COM_GENERIC_CHARACTER_STANDING_JUMP (id 137) e quebrar uma caixa basica toca COM_BASIC_CRATE_BREAK (slot 1 -> id 21).
test('sons: pulo e caixa tocam os OGGs dos scripts apos o primeiro gesto', async ({ page }) => {
  test.setTimeout(145_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');   // o Enter do titulo e o primeiro gesto
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Space');
  const e1 = await esperarEstado(page, (s) => (s.som?.tocados || 0) >= 1, 45_000);
  expect(e1.som.ativo).toBe(true);
  expect(e1.som.ultimos.some((u) => /^beach_(137|138)\.ogg$/.test(u))).toBe(true);

  const caixas = await page.evaluate(() => window.__CEW_TESTE.caixas());
  const a = caixas.find((c) => c.tipo === 'basica' && semCaixaEmCima(caixas)(c));
  const antes = e1.som.tocados;
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x, c.y + c.altura + 0.3, c.z), a);
  const e2 = await esperarEstado(page, (s) => (s.hud?.caixas || 0) >= 1 && s.som.ultimos.some((u) => /^(beach|default)_21\.ogg$/.test(u)), 45_000);
  expect(e2.som.tocados).toBeGreaterThan(antes);
  expect(e2.som.erros).toBe(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
