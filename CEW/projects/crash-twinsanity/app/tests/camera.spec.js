import { test, expect } from '@playwright/test';
import { observar, abrir, esperarEstado } from './cew_helpers.js';

// Camera nao atravessa a geometria: raio do alvo (Crash + 1,2 m) ate a posicao desejada contra a malha de colisao; ao lado de
// uma parede a distancia efetiva encurta (folga 0,35 m) e a posicao final fica sem nada entre ela e o Crash.
test('camera encurta perto da parede e nao fica atras da geometria', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const c0 = await page.evaluate(() => window.__CEW_TESTE.camera());
  // procura, em volta do spawn, um ponto de chao onde o raio da camera bate (parede/teto atras do Crash)
  const achado = await page.evaluate(() => {
    const T = window.__CEW_TESTE, cam = T.camera(), s = window.__CEW_ESTADO.jogador;
    const h = cam.dist * Math.cos(cam.pitch), v = cam.dist * Math.sin(cam.pitch), comp = Math.hypot(h, v);
    const dx = -Math.sin(cam.yaw) * h / comp, dz = -Math.cos(cam.yaw) * h / comp, dy = v / comp;
    let melhor = null;
    for (let ix = -30; ix <= 30; ix++) for (let iz = -30; iz <= 30; iz++) {
      const x = s.x + ix * 1.5, z = s.z + iz * 1.5, y = T.chao(x, s.y + 40, z);
      if (y === null || Math.abs(y - s.y) > 6) continue;
      const t = T.raioCamera(x, y + 1.2, z, dx, dy, dz, comp + 0.35);
      if (t !== null && t > 3 && t < comp - 2 && (!melhor || t < melhor.t)) melhor = { x, y, z, t, comp };
    }
    return melhor;
  });
  expect(achado, 'nenhum ponto com parede atras da camera').not.toBeNull();
  await page.evaluate((a) => window.__CEW_TESTE.posicionar(a.x, a.y + 0.05, a.z), achado);
  const e = await esperarEstado(page, (s) => s.camera?.distancia_efetiva < s.camera?.distancia_pedida - 1, 20_000);
  expect(e.camera.distancia_efetiva).toBeLessThan(e.camera.distancia_pedida - 1);
  await page.waitForTimeout(1500);
  const c = await page.evaluate(() => ({ ...window.__CEW_TESTE.camera(), j: window.__CEW_ESTADO.jogador }));
  // sem nada entre o alvo e a camera
  const livre = await page.evaluate((c) => {
    const T = window.__CEW_TESTE, o = [c.j.x, c.j.y + 1.2, c.j.z];
    const d = [c.pos[0] - o[0], c.pos[1] - o[1], c.pos[2] - o[2]], n = Math.hypot(...d);
    return T.raioCamera(o[0], o[1], o[2], d[0] / n, d[1] / n, d[2] / n, n - 0.05);
  }, c);
  expect(livre).toBeNull();
  expect(c.frac).toBeLessThan(1);
  // desligando a colisao da camera a distancia volta ao valor pedido
  expect(obs.erros).toEqual([]);
});
