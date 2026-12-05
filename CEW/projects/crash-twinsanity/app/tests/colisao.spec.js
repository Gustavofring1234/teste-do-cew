import { test, expect } from '@playwright/test';
import { observar, abrir, estado } from './cew_helpers.js';

// Colisao do Crash (Atualizacao 24): cilindro contra os triangulos de parede (solidos flags&0x40 e barreiras tipo 27) com
// subpassos. Num ponto real da praia: acha uma parede perto do Crash, corre contra ela a 9 m/s (e na diagonal) e confere que
// ele nao passa para o outro lado e para a ~raio dela.
test('Crash correndo contra uma parede real da praia nao atravessa', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  const alvo = await page.evaluate(() => window.__CEW_TESTE.acharParede());
  expect(alvo, 'nenhuma parede perto do Crash').not.toBeNull();
  for (const ang of [0, 35, -35]) {
    const r = await page.evaluate(async ({ a, ang }) => {
      const T = window.__CEW_TESTE;
      T.posicionar(a.x, a.y + 0.05, a.z);
      await new Promise((ok) => setTimeout(ok, 300));
      const rad = ang * Math.PI / 180;
      const dx = a.dx * Math.cos(rad) - a.dz * Math.sin(rad), dz = a.dx * Math.sin(rad) + a.dz * Math.cos(rad);
      T.entrada({ x: dx, z: dz });
      await new Promise((ok) => setTimeout(ok, 2500));
      T.entrada(null);
      const s = window.__CEW_ESTADO.jogador;
      return { x: s.x, y: s.y, z: s.z };
    }, { a: alvo, ang });
    // lado da parede: projecao na direcao original (a parede esta a alvo.dist do ponto de partida)
    const avancou = (r.x - alvo.x) * alvo.dx + (r.z - alvo.z) * alvo.dz;
    if (ang === 0) expect(avancou, `passou da parede (${JSON.stringify(r)})`).toBeLessThan(alvo.dist + 0.05);
    // o segmento da partida ate onde parou nao cruza parede (ficou do lado de ca, deslizando)
    const len = Math.hypot(r.x - alvo.x, r.z - alvo.z);
    const cruzou = len > 0.01 && await page.evaluate(({ a, r, len }) => window.__CEW_TESTE.parede(a.x, a.y + 0.55, a.z, (r.x - a.x) / len, (r.z - a.z) / len, len), { a: alvo, r, len });
    expect(cruzou, `angulo ${ang}: atravessou (${JSON.stringify(r)})`).toBe(false);
  }
  const e = await estado(page);
  expect(e.jogador.colisoes || 0).toBeGreaterThan(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
