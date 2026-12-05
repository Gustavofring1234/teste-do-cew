import { test, expect } from '@playwright/test';
import { observar, estado } from './cew_helpers.js';

// Cutscenes (adaptadores/cutscenes.js): sob automacao ficam desligadas por padrao, aqui ligadas com ?cenas=1.
const ativa = (page) => page.evaluate(() => window.__CEW_ESTADO?.cena_ativa?.nome ?? null);
const pronto = (page) => page.waitForFunction(() => window.__CEW_PRONTO === true, null, { timeout: 120_000 });

test('fluxo: Jogar toca a abertura (H01_a) em tela cheia, "pular" devolve o jogo', async ({ page }) => {
  test.setTimeout(240_000);
  const obs = observar(page);
  await page.goto('/jogo.html?cenas=1');
  await pronto(page);
  expect(await page.evaluate(() => window.__CEW_CENAS.videos.length)).toBeGreaterThanOrEqual(21);
  await page.keyboard.press('Enter');                       // "Jogar"
  await page.waitForFunction(() => window.__CEW_ESTADO?.cena_ativa?.nome === 'h01_a', null, { timeout: 15_000 });
  await expect(page.locator('#cenaTela')).toBeVisible();
  const box = await page.locator('#cenaTela video').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(1270);           // tela cheia (viewport 1280x720)
  expect(await page.evaluate(() => window.__CEW_JOGO.pausado)).toBe(true);
  // o video realmente anda
  await page.waitForFunction(() => { const v = document.querySelector('#cenaTela video'); return v.readyState >= 2 && v.currentTime > 0.5; }, null, { timeout: 20_000 });
  const dur = await page.evaluate(() => document.querySelector('#cenaTela video').duration);
  expect(dur).toBeGreaterThan(30);
  await page.keyboard.press('Space');                       // pular
  await page.waitForFunction(() => window.__CEW_ESTADO.cena_ativa === null, null, { timeout: 5_000 });
  await expect(page.locator('#cenaTela')).toBeHidden();
  const e = await estado(page);
  expect(e.ultima_cena).toEqual({ nome: 'h01_a', motivo: 'pulado' });
  expect(await page.evaluate(() => window.__CEW_JOGO.pausado)).toBe(false);
  expect(e.tela).toBe('jogo');
  expect(await page.evaluate(() => window.__CEW_CENAS.historico.map((h) => h.fase))).toEqual(['inicio', 'fim']);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('tocar(nome): fim natural, botao pular e o jogo ja pausado continua pausado', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/jogo.html?cenas=1&direto=1');
  await pronto(page);
  const r = page.evaluate(() => window.__CEW_CENAS.tocar('bonus3'));   // 8 s
  await page.waitForFunction(() => window.__CEW_CENAS.tocando() === 'bonus3');
  expect(await page.evaluate(() => window.__CEW_CENAS.tocar('ttident'))).toBe('ocupado');
  expect(await r).toBe('fim');
  expect(await ativa(page)).toBeNull();
  const r2 = page.evaluate(() => window.__CEW_CENAS.tocar('h01_a'));
  await page.waitForFunction(() => window.__CEW_CENAS.tocando() === 'h01_a');
  await page.locator('#cenaPular').click();
  expect(await r2).toBe('pulado');
  expect(await page.evaluate(() => window.__CEW_CENAS.tocar('nao_existe'))).toBe('erro');
});

test('chefe: intro (cartao) ao comecar a luta e, ao vencer, video H01_f e "CONTINUA..."', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/jogo.html?fase=beach&cenas=1&direto=1&inicio=bossarea');
  await pronto(page);
  await page.waitForFunction(() => window.__CEW_TESTE?.chefe(), null, { timeout: 120_000 });
  await page.evaluate(() => { window.__CEW_CENAS.fluxo.atrasoVitoria_s = 0.5; window.__CEW_CENAS.fluxo.introChefe_s = 20; });   // cartao longo: a ~1 quadro/s o teste so le o DOM segundos depois
  // a luta comeca perto da arena: o Crash ja nasce no pedaco; leva-o ao centro se for preciso
  const c = await page.evaluate(() => window.__CEW_TESTE.chefe());
  await page.evaluate((p) => window.__CEW_TESTE.posicionar(p[0], p[1] + 1, p[2]), c.centro);
  await page.waitForFunction(() => window.__CEW_ESTADO.cena_ativa?.nome === 'intro_chefe', null, { timeout: 15_000 });
  await expect(page.locator('#cenaCartao')).toBeVisible();
  await page.waitForFunction(() => window.__CEW_ESTADO.cena_ativa === null, null, { timeout: 60_000 });
  // vitoria: o agente do chefe chama window.__CEW_CENAS.vitoria() (o vigia tambem detecta chefe.derrotado)
  await page.evaluate(() => window.__CEW_CENAS.vitoria());
  // polling por tempo: com o video por cima a espera por rAF nao era reavaliada e perdia a cena inteira (70 s)
  await page.waitForFunction(() => window.__CEW_CENAS.historico.some((h) => h.nome === 'h01_f'), null, { timeout: 60_000, polling: 500 }).catch(async (err) => { throw new Error(err.message + '\n' + await page.evaluate(() => JSON.stringify({ h: window.__CEW_CENAS.historico, ativa: window.__CEW_ESTADO.cena_ativa, ultima: window.__CEW_ESTADO.ultima_cena, chefe: window.__CEW_ESTADO.chefe?.estado }))); });
  // so pula se o H01_f ainda estiver tocando: se o video ja acabou (a ~1 fps o teste chega tarde), a tela "CONTINUA..." ja esta
  // aberta e qualquer tecla nela recarrega a pagina (era isso que escondia #cenaFim)
  if (await page.evaluate(() => window.__CEW_CENAS.tocando() === 'h01_f')) await page.evaluate(() => window.__CEW_CENAS.pular());
  await expect(page.locator('#cenaFim')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#cenaFim')).toContainText('CONTINUA');
  expect(await page.evaluate(() => window.__CEW_CENAS.historico.map((h) => `${h.nome}:${h.fase}`))).toEqual(
    ['intro_chefe:inicio', 'intro_chefe:fim', 'h01_f:inicio', 'h01_f:fim', 'fim_de_trecho:inicio']);
});

test('automacao: sem ?cenas=1 as cutscenes ficam desligadas (nao travam os outros testes)', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/jogo.html');
  await pronto(page);
  expect(await page.evaluate(() => window.__CEW_CENAS.ligadas)).toBe(false);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__CEW_ESTADO?.tela === 'jogo');
  await page.waitForTimeout(500);
  expect(await ativa(page)).toBeNull();
});
