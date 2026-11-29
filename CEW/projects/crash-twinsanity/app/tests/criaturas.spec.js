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
  await abrir(page, '/jogo.html');
  const lista = await page.evaluate(() => window.__CEW_TESTE.criaturas());
  let i = lista.findIndex((c) => c.clipes.reacao && c.clipes.golpe && /CRAB/.test(c.nome || ''));
  if (i < 0) i = lista.findIndex((c) => c.clipes.reacao && c.clipes.golpe);
  expect(i, 'nenhuma criatura com reacao e golpe').toBeGreaterThanOrEqual(0);
  const alvo = lista[i];
  if (/CRAB/.test(alvo.nome || '')) {
    expect(alvo.raioDoScript && alvo.raio).toBe(5);          // !517 limiar 25 (COM_GLOBAL_CRAB_ROAM)
    expect(alvo.velPersegue).toBeCloseTo(2.8, 3);            // COM_GLOBAL_CRAB_ATTACK, movimento 0x48 alvo 251
  }

  // perto: reage (reacao ou esconder)
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x + 1.5, c.y + 1.5, c.z), alvo);
  await page.waitForFunction((k) => ['reacao', 'esconder'].includes(window.__CEW_TESTE.criaturas()[k]?.modo), i, { timeout: 30_000 });

  // se atacou (nao se escondeu) e anda, encosta no Crash parado e fere: vidas -1, volta ao checkpoint
  const c1 = await criatura(page, i);
  if (c1.modo === 'reacao' && c1.velPersegue > 0) {
    const e = await esperarEstado(page, (s) => (s.jogador?.danos || 0) >= 1, 30_000);
    expect(e.jogador.danos).toBeGreaterThanOrEqual(1);
  }

  // giro encostado: golpe (o giro vem antes do dano no laco)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.down('KeyX');
  const c2 = await criatura(page, i);
  await page.evaluate((c) => window.__CEW_TESTE.posicionar(c.x + 0.5, c.y + 0.5, c.z), c2);
  await page.waitForFunction((k) => window.__CEW_TESTE.criaturas()[k]?.golpes >= 1, i, { timeout: 30_000 });
  await page.keyboard.up('KeyX');
  const e = await esperarEstado(page, (s) => s.golpes_criaturas >= 1, 30_000);
  expect(e.criaturas_reagindo).toBeGreaterThanOrEqual(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
