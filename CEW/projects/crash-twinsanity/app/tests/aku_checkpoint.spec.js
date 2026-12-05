import { test, expect } from '@playwright/test';
import { observar, abrir, estado, esperarEstado, semCaixaEmCima } from './cew_helpers.js';

const caixas = (page) => page.evaluate(() => window.__CEW_TESTE.caixas());
const girarAoLado = async (page, i) => {
  const lados = [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]];
  for (let k = 0; k < 24 && !(await caixas(page))[i].quebrada; k++) {
    const c = (await caixas(page))[i], [ox, oz] = lados[k % 4];
    // tempo de JOGO pelo gancho avancar (a ~0,5-1 fps o laco anda so 5 passos por quadro: esperas de relogio nao bastam)
    await page.evaluate(({ c, ox, oz }) => { const T = window.__CEW_TESTE; T.posicionar(c.x + ox, c.y + 0.05, c.z + oz); T.avancar(0.35); T.avancar(0.5, null, { girar: true }); }, { c, ox, oz });
  }
  expect((await caixas(page))[i].quebrada).toBe(true);
};

// Aku Aku (Atualizacao 28): quebrar a caixa AKUAKU da a mascara (modelo do objeto AKUMASK), que flutua seguindo o Crash e
// absorve um dano.
test('Aku Aku: caixa da a mascara, que segue o Crash e absorve um dano', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  const cx = await caixas(page);
  const i = cx.findIndex((c) => c.tipo === 'aku' && semCaixaEmCima(cx)(c));
  expect(i, 'sem caixa de Aku Aku').toBeGreaterThanOrEqual(0);
  await girarAoLado(page, i);
  await page.waitForFunction(() => window.__CEW_TESTE.aku().visivel && window.__CEW_TESTE.aku().nivel >= 1, null, { timeout: 15_000 });
  // segue o Crash: leva-o para longe e a mascara chega perto dele
  const j0 = (await estado(page)).jogador;
  await page.evaluate((p) => window.__CEW_TESTE.posicionar(p.x + 6, p.y + 0.5, p.z), j0);
  await page.waitForFunction(() => { const a = window.__CEW_TESTE.aku(), j = window.__CEW_ESTADO.jogador; return Math.hypot(a.x - j.x, a.z - j.z) < 1.2 && a.y > j.y + 0.5; }, null, { timeout: 15_000 });
  // dano: a mascara absorve (sem morte) e some
  const nivel = (await page.evaluate(() => window.__CEW_TESTE.aku())).nivel;
  await page.evaluate(() => window.__CEW_TESTE.ferir('criatura'));
  const a = await page.evaluate(() => window.__CEW_TESTE.aku());
  expect(a.nivel).toBe(nivel - 1);
  expect((await estado(page)).jogador.morrendo).toBeNull();
  await page.waitForFunction(() => window.__CEW_TESTE.aku().absorvidos >= 1, null, { timeout: 5_000 });
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

// Caixa de checkpoint (Atualizacao 29): abrir salva o checkpoint e toca a cena (COM_CHECKPOINT_CRATE_OPEN); ao reaparecer as
// caixas quebradas depois dela voltam.
test('checkpoint: abrir a caixa salva o checkpoint; ao reaparecer voltam as caixas quebradas depois', async ({ page }) => {
  test.setTimeout(150_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  const cx = await caixas(page);
  const k = cx.findIndex((c) => c.tipo === 'checkpoint');
  expect(k, 'sem caixa de checkpoint').toBeGreaterThanOrEqual(0);
  await girarAoLado(page, k);
  const e = await esperarEstado(page, (s) => s.checkpoint?.salvos >= 1, 10_000);
  expect(e.checkpoint.cena).toBe('COM_CHECKPOINT_CRATE_OPEN');
  const ck = await page.evaluate(() => window.__CEW_TESTE.checkpoint());
  expect(Math.hypot(ck.x - cx[k].x, ck.z - cx[k].z)).toBeLessThan(0.5);
  expect(await page.evaluate(() => document.body.innerText)).toContain('CHECKPOINT');
  // quebra uma basica depois do checkpoint, morre, reaparece no checkpoint e a basica voltou
  const b = cx.findIndex((c, i) => i !== k && c.tipo === 'basica' && semCaixaEmCima(cx)(c));
  await girarAoLado(page, b);
  await page.evaluate(() => window.__CEW_TESTE.ferir('criatura'));
  await esperarEstado(page, (s) => s.jogador?.morrendo, 10_000);
  // a cena da morte dura alguns segundos de JOGO: avanca ate reaparecer (aoReaparecer restaura as caixas no mesmo passo)
  await page.evaluate(() => window.__CEW_TESTE.avancar(15, '(e) => !e.jogador.morrendo'));
  await esperarEstado(page, (s) => !s.jogador?.morrendo, 10_000);
  await page.waitForFunction((i) => !window.__CEW_TESTE.caixas()[i].quebrada, b, { timeout: 10_000 });
  expect((await caixas(page))[k].quebrada).toBe(true);   // a do checkpoint continua aberta
  const j = (await estado(page)).jogador;
  expect(Math.hypot(j.x - cx[k].x, j.z - cx[k].z)).toBeLessThan(2);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
