import { test, expect } from '@playwright/test';
import { observar, abrir, esperarEstado, semCaixaEmCima } from './cew_helpers.js';

// Caixas pelas regras dos scripts do original (src/nucleo/caixas.js): pular em cima da basica quica (cmd 523, 2,5 m) e
// quebra dando 1..5 frutas (cmd 512); o giro quebra outra basica; nitro explode ao encostar.
test('caixas: pular em cima quica e quebra, giro quebra, nitro explode', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const caixas = await page.evaluate(() => window.__CEW_TESTE.caixas());
  const livre = semCaixaEmCima(caixas);
  const basicas = caixas.map((c, i) => ({ ...c, i, livre: livre(c) })).filter((c) => c.tipo === 'basica' && c.livre);
  expect(basicas.length).toBeGreaterThan(1);

  // cai em cima da 1a basica
  const a = basicas[0];
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x, c.y + c.altura + 0.3, c.z), a);
  const e1 = await esperarEstado(page, (s) => (s.jogador?.quiques || 0) >= 1 && (s.hud?.caixas || 0) >= 1, 20_000);
  expect(e1.hud.frutas).toBeGreaterThanOrEqual(1);
  expect(e1.hud.frutas).toBeLessThanOrEqual(5 + 5);   // pode ter pego frutas soltas perto

  // gira encostado na 2a basica (mais longe da 1a)
  const b = basicas.find((c) => Math.hypot(c.x - a.x, c.z - a.z) > 4) || basicas[1];
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  // ao lado da caixa (o lado sem parede: a colisao em cilindro empurra o Crash para fora das paredes e da caixa solida) e gira;
  // repete (um toque so gira uma vez e com quadros lentos pode cair antes de o Crash assentar)
  const lados = [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]];
  for (let k = 0; k < 24 && !(await page.evaluate((i) => window.__CEW_TESTE.caixas()[i].quebrada, b.i)); k++) {
    const [ox, oz] = lados[k % 4];
    await page.evaluate(({ c, ox, oz }) => window.__CEW_TESTE.posicionar(c.x + ox, c.y + 0.05, c.z + oz), { c: b, ox, oz });
    await page.waitForTimeout(350);
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(400);
  }
  expect(await page.evaluate((i) => window.__CEW_TESTE.caixas()[i].quebrada, b.i)).toBe(true);

  // nitro (se houver no pedaco): encostar explode
  const n = caixas.findIndex((c) => c.tipo === 'nitro');
  if (n >= 0) {
    const c = caixas[n];
    await page.evaluate((k) => window.__CEW_TESTE.posicionar(k.x + 0.5, k.y + 0.05, k.z), c);
    const e3 = await esperarEstado(page, (s) => (s.hud?.explosoes || 0) >= 1, 20_000);
    expect(e3.hud.explosoes).toBeGreaterThanOrEqual(1);
  }
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
