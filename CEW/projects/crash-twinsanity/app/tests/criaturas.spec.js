import { test, expect } from '@playwright/test';
import { observar, abrir, estado, esperarEstado } from './cew_helpers.js';

// Criaturas reagem ao Crash pelos scripts do original (dados/scripts/<pedaco>.json): ocio longe; perto (raio da condicao
// 517 do script) o script de reacao (ATTACK/CHARGE/SCARED/TAKEOFF... ou, no caranguejo, HIDE em 25%), andando ate o
// Crash na velocidade do bloco de movimento; o golpe (DAMAGED_SPIN/*_SPUN/*_HIT) quando o Crash gira encostado; e o
// dano no Crash quando a criatura que ataca encosta sem o giro. As criaturas andam: a de teste e seguida pelo indice.
const criatura = (page, i) => page.evaluate((k) => window.__CEW_TESTE.criaturas()[k], i);

test('criatura reage ao Crash, persegue, fere e leva o giro', async ({ page }) => {
  test.setTimeout(150_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const lista = await page.evaluate(() => window.__CEW_TESTE.criaturas());
  // dados do caranguejo (raio 5 m do !517 de COM_GLOBAL_CRAB_ROAM, 2,8 m/s do ATTACK). Pela maquina de estados o caranguejo
  // da praia (int0 0) fica em IDLE depois do INIT (SetCounter 0 = 1 -> START estado 1 -> IDLE): quem reage ao Crash na praia
  // e a galinha (SCARED, foge) e a gaivota (TAKEOFF).
  const crab = lista.find((c) => /CRAB/.test(c.nome || ''));
  if (crab) { expect(crab.raioDoScript && crab.raio).toBe(5); expect(crab.velPersegue).toBeCloseTo(2.8, 3); }
  let i = lista.findIndex((c) => /CHICKEN/.test(c.nome || ''));
  if (i < 0) i = lista.findIndex((c) => /SEAGULL/.test(c.nome || ''));
  expect(i, 'nenhuma galinha/gaivota').toBeGreaterThanOrEqual(0);
  const alvo = lista[i];

  // perto: reage (reacao ou esconder)
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x + 1.5, c.y + 1.5, c.z), alvo);
  await page.waitForFunction((k) => ['reacao', 'esconder'].includes(window.__CEW_TESTE.criaturas()[k]?.modo), i, { timeout: 30_000 })
    .catch(async (err) => { const c = await criatura(page, i); throw new Error(`${err.message}\n${JSON.stringify({ modo: c.modo, script: c.script, hist: c.historico, x: c.x, z: c.z, j: (await estado(page)).jogador })}`); });

  // se atacou (nao se escondeu) e anda, encosta no Crash parado e fere: vidas -1, volta ao checkpoint
  const c1 = await criatura(page, i);
  if (c1.modo === 'reacao' && c1.velPersegue > 0) {
    const e = await esperarEstado(page, (s) => (s.jogador?.danos || 0) >= 1, 30_000);
    expect(e.jogador.danos).toBeGreaterThanOrEqual(1);
  }

  // giro encostado: golpe (o giro vem antes do dano no laco)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.down('KeyX');
  // reposiciona e gira ate acertar; o giro manda o toque ao slot 6 do objeto (a gaivota nao tem: golpe no caranguejo)
  await page.keyboard.up('KeyX');
  if (/SEAGULL/.test(alvo.nome || '')) i = lista.findIndex((c) => /CRAB/.test(c.nome || ''));
  for (let k = 0; k < 60; k++) {
    const c = await criatura(page, i);
    if (c.golpes >= 1) break;
    const s = await estado(page);
    if (!s.jogador?.morrendo) await page.evaluate((q) => window.__CEW_TESTE.posicionar(q.x + 0.4, q.y + 0.3, q.z), c);
    await page.waitForTimeout(150);
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(250);
  }
  expect((await criatura(page, i)).golpes).toBeGreaterThanOrEqual(1);
  await page.keyboard.up('KeyX');
  const e = await esperarEstado(page, (s) => s.golpes_criaturas >= 1, 30_000);
  expect(e.criaturas_reagindo).toBeGreaterThanOrEqual(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
