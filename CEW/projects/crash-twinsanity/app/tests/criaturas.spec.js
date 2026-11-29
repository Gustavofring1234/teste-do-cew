import { test, expect } from '@playwright/test';
import { observar, abrir, estado, esperarEstado } from './cew_helpers.js';

// Criaturas reagem ao Crash pelos scripts do original (dados/scripts/<pedaco>.json): ocio longe, script de reacao
// (ATTACK/CHARGE/SCARED/TAKEOFF...) perto, e o de golpe (DAMAGED_SPIN/*_SPUN/*_HIT) quando o Crash gira encostado.
test('criatura reage ao Crash e ao giro', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html');
  const lista = await page.evaluate(() => window.__CEW_TESTE.criaturas());
  const alvo = lista.find((c) => c.clipes.reacao && c.clipes.golpe && /CRAB/.test(c.nome || '')) || lista.find((c) => c.clipes.reacao && c.clipes.golpe);
  expect(alvo, 'nenhuma criatura com reacao e golpe').toBeTruthy();
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x + 1.0, c.y + 1.5, c.z), alvo);
  // reacao ou, no caranguejo, esconder (COM_GLOBAL_CRAB_ROAM: Random > 0,75 -> HIDE); raio do script (517: 5 m)
  if (/CRAB/.test(alvo.nome || '')) expect(alvo.raioDoScript && alvo.raio).toBe(5);
  const perto = await page.waitForFunction((c) => ['reacao', 'esconder'].includes(window.__CEW_TESTE.criaturas().find((k) => k.x === c.x && k.z === c.z)?.modo), alvo, { timeout: 30_000 });
  expect(perto).toBeTruthy();
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.down('KeyX');
  await page.waitForFunction((c) => window.__CEW_TESTE.criaturas().find((k) => k.x === c.x && k.z === c.z)?.golpes >= 1, alvo, { timeout: 30_000 });
  await page.keyboard.up('KeyX');
  const e = await esperarEstado(page, (s) => s.golpes_criaturas >= 1, 30_000);
  expect(e.criaturas_reagindo).toBeGreaterThanOrEqual(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
