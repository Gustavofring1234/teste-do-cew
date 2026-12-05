import { test, expect } from '@playwright/test';
import { observar, abrir, estado, esperarEstado } from './cew_helpers.js';

// Areas que matam (Atualizacao 18): superficies com bit 9 + dano 100 (tipos 3, 4, 5, 23, 26 do Default.rm2). Tocar uma delas
// (aqui o fundo do mar, tipo 23) mata o Crash: perde uma vida, toca a morte do original (queda 654 -> anjo 1206 -> sobe) e
// so entao volta ao checkpoint.
test('tocar superficie mortal mata, toca a morte e volta ao checkpoint', async ({ page }) => {
  test.setTimeout(90_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  const antes = await estado(page);
  expect(antes.colisao_fonte.mortais).toEqual(expect.arrayContaining([23]));
  expect(antes.colisao_fonte.triangulos_mortais).toBeGreaterThan(100);
  const p = await page.evaluate(() => window.__CEW_TESTE.pontoMortal());
  expect(p, 'sem triangulo mortal horizontal').not.toBeNull();
  expect(await page.evaluate((q) => window.__CEW_TESTE.perigo(q.x, q.y, q.z), p)).toBe('afogar');
  expect(await page.evaluate((q) => window.__CEW_TESTE.perigo(q.x, q.y + 3, q.z), p)).toBeNull();
  const vidas0 = antes.hud.vidas;
  // tempo de JOGO pelo gancho avancar (a ~0,5-1 fps o laco anda so 5 passos de 1/60 s por quadro; a cena da morte dura segundos)
  await page.evaluate((q) => { window.__CEW_TESTE.posicionar(q.x, q.y + 0.4, q.z); window.__CEW_TESTE.avancar(5, '(e) => e.jogador.mortes >= 1'); }, p);
  const e = await esperarEstado(page, (s) => (s.jogador?.mortes || 0) >= 1, 15_000);
  expect(e.jogador.causaMorte).toBe('afogar');   // tipo 23 = fundo do mar
  expect(['queda', 'anjo', 'subida']).toContain(e.jogador.morrendo.fase);
  await page.evaluate(() => window.__CEW_TESTE.avancar(10, "(e) => e.jogador.morrendo?.fase === 'anjo'"));
  await esperarEstado(page, (s) => s.jogador?.morrendo?.fase === 'anjo', 15_000);
  await page.evaluate(() => window.__CEW_TESTE.avancar(15, '(e) => !e.jogador.morrendo'));
  await page.waitForFunction((v) => window.__CEW_ESTADO.hud?.vidas === v - 1, vidas0, { timeout: 15_000 });   // o placar desconta a vida no quadro
  const e2 = await esperarEstado(page, (s) => !s.jogador?.morrendo, 20_000);
  expect(e2.hud.vidas).toBe(vidas0 - 1);
  const hist = e2.animacao.historico.join(' ');
  expect(hist).toMatch(/morte_anjo:anim_1206/);
  expect(hist).toMatch(/morte_queda:anim_654/);
  expect(Math.hypot(e2.jogador.x - p.x, e2.jogador.z - p.z)).toBeGreaterThan(1);   // voltou ao checkpoint
  expect(obs.erros).toEqual([]);
});

// Cada causa toca a sua cena (scripts COM_CRASH_DEFAULT_DEATH e sub-script generico): criatura = anim 14, explosao = 654 lancado.
for (const [causa, esperado] of [['criatura', /morte_generico:anim_14/], ['explosao', /morte_lancado:anim_654/]]) {
  test(`morte por ${causa} toca a cena propria`, async ({ page }) => {
    test.setTimeout(60_000);
    const obs = observar(page);
    await abrir(page, '/jogo.html?fase=beach');
    expect(await page.evaluate((c) => window.__CEW_TESTE.ferir(c), causa)).toBe(true);
    await page.evaluate(() => window.__CEW_TESTE.avancar(15, "(e) => e.jogador.morrendo?.fase === 'subida'"));
    const e = await esperarEstado(page, (s) => s.jogador?.morrendo?.fase === 'subida', 15_000);
    expect(e.jogador.causaMorte).toBe(causa);
    expect(e.animacao.historico.join(' ')).toMatch(esperado);
    await page.evaluate(() => window.__CEW_TESTE.avancar(15, '(e) => !e.jogador.morrendo'));
    await esperarEstado(page, (s) => !s.jogador?.morrendo, 15_000);
    expect(obs.erros).toEqual([]);
  });
}

// Depois de reaparecer o Crash nao fica preso na ultima pose da morte: volta ao ocioso (COM_CRASH_IDLE), so ele toca no mixer e anda.
test('apos reaparecer volta ao ocioso e anda (nao fica deitado)', async ({ page }) => {
  test.setTimeout(90_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  expect(await page.evaluate(() => window.__CEW_TESTE.ferir('criatura'))).toBe(true);
  await page.evaluate(() => window.__CEW_TESTE.avancar(15, "(e) => e.jogador.morrendo?.fase === 'subida'"));
  await esperarEstado(page, (s) => s.jogador?.morrendo?.fase === 'subida', 15_000);
  await page.evaluate(() => { window.__CEW_TESTE.avancar(15, '(e) => !e.jogador.morrendo'); window.__CEW_TESTE.avancar(0.3); });
  await esperarEstado(page, (s) => !s.jogador?.morrendo && s.jogador?.mortes === 1, 15_000);
  const e = await esperarEstado(page, (s) => ['COM_CRASH_IDLE', 'COM_CRASH_RUN'].includes(s.animacao?.script), 15_000);
  expect(e.animacao.historico.at(-1)).not.toMatch(/morte/);
  const ativas = await page.evaluate(() => window.__CEW_TESTE.acoesAtivas());
  expect(ativas.length).toBeGreaterThan(0);
  expect(ativas.every((n) => !['anim_14', 'anim_654', 'anim_1206'].includes(n))).toBe(true);
  // entrada liberada: anda
  const x0 = e.jogador.x, z0 = e.jogador.z;
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await page.keyboard.down('KeyW');
  await page.evaluate(() => window.__CEW_TESTE.avancar(1.2));   // a tecla segue apertada enquanto o jogo avanca 1,2 s
  await page.keyboard.up('KeyW');
  const f = await esperarEstado(page, (s) => s.animacao?.script != null);
  expect(Math.hypot(f.jogador.x - x0, f.jogador.z - z0)).toBeGreaterThan(1);
  expect(obs.erros).toEqual([]);
});
