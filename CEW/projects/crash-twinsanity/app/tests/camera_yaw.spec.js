import { test, expect } from '@playwright/test';
import { observar, abrir } from './cew_helpers.js';

// Yaw das zonas de camera (dados/cameras): ligado por padrao. Convencao (Atualizacao 30): yaw da zona = direcao em que a camera
// olha (camera atras do Crash); evidencia: o CRASH de hubb (89 graus), highpath (180) e bossarea (180) olha para o yaw da zona
// vizinha (90, -175, 180). A camera gira suave ao entrar na zona.
test('ao entrar numa zona a camera gira para o yaw dela', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach&perigo=0');
  const zonas = await page.evaluate(() => window.__CEW_TESTE.zonas());
  const alvos = zonas.filter((z) => z.yaw_graus != null && z.pedaco === 'beach' && [9, 7].includes(z.id));
  expect(alvos.length).toBeGreaterThan(0);
  const dif = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  let yawAnterior = (await page.evaluate(() => window.__CEW_TESTE.camera())).yaw;
  for (const z of alvos) {
    // segura o Crash no centro da zona (algumas ficam sobre o mar: com ?perigo=0 nao morre, e o teste o prende la)
    await page.evaluate((zz) => {
      const T = window.__CEW_TESTE, [x, y, w] = zz.centro;
      clearInterval(window.__prende);
      window.__prende = setInterval(() => T.posicionar(x, y, w), 20);
    }, z);
    const esperado = (z.yaw_graus * Math.PI) / 180;   // Atualizacao 30: yaw da zona = direcao do olhar
    await page.waitForFunction((e) => { const c = window.__CEW_TESTE.camera(); return Math.abs(Math.atan2(Math.sin(c.yaw - e), Math.cos(c.yaw - e))) < 0.05; }, esperado, { timeout: 30_000 });
    const c = await page.evaluate(() => window.__CEW_TESTE.camera());
    expect(c.zona).toBe(`${z.pedaco}#${z.id}`);
    expect(dif(c.yaw, esperado)).toBeLessThan(0.05);
    yawAnterior = c.yaw;
  }
  await page.evaluate(() => clearInterval(window.__prende));
  expect(obs.erros).toEqual([]);
  void yawAnterior;
});
