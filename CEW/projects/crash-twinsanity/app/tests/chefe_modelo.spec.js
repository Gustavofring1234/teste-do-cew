import { test, expect } from '@playwright/test';

// Modelo real do Cortex (objeto 594: skin 0x90395822 + 2 pecas rigidas nas juntas) e do Mecha-Bandicoot (626: skin 0xea5514b2 +
// 22 pecas rigidas), animados pelo estado da luta (clipes dos DoAnim dos scripts). "Atualizacao — modelo do Cortex".
test('chefe: Cortex e Mecha com modelo real e animacao por estado', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/jogo.html?inicio=bossarea');
  await page.waitForFunction(() => window.__CEW_PRONTO === true, null, { timeout: 180_000 });
  await page.waitForFunction(() => window.__CEW_TESTE?.chefe()?.mecha?.anim, null, { timeout: 60_000 });
  const c0 = await page.evaluate(() => window.__CEW_TESTE.chefe());
  expect(c0.modelo_real).toBe(true);
  expect(c0.anim).toBe('anim_116');           // ocioso (INIT/SPUN)
  expect(c0.mecha.anim).toBe('anim_601');     // DEFAULT
  const r = await page.evaluate(() => {
    const T = window.__CEW_TESTE, [x, y, z] = T.chefe().centro, vistos = new Set(), mecha = new Set();
    for (let k = 0; k < 200; k++) { T.posicionar(x, y + 0.5, z + 6); T.darAku(3); const e = T.chefeAvancar(0.2); vistos.add(e.anim); mecha.add(e.mecha?.anim); }
    return { cortex: [...vistos], mecha: [...mecha] };
  });
  expect(r.cortex.length).toBeGreaterThan(2);   // ocioso + intro + ataques
  expect(r.mecha.length).toBeGreaterThan(2);
});
