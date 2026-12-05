import { test, expect } from '@playwright/test';
import { observar, estado, esperarEstado } from './cew_helpers.js';

// abrir() com prazo maior (o carregamento passa de 30 s com a maquina ocupada)
async function abrir(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => window.__CEW_PRONTO === true, null, { timeout: 150_000 });
  if (await page.evaluate(() => window.__CEW_ESTADO?.tela) === 'titulo') {
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__CEW_ESTADO?.tela === 'jogo', null, { timeout: 60_000 });
  }
}

// Musica de fundo (nucleo/musica.js; vinculos em conversores/tt/twinsanity_musica.py): faixa = inteiro 0 da instancia act_DJ do
// pedaco (praia/pier/hub = 27 de CRASH6/MUSIC.MH); chefe da bossarea = 30 (comando 88 arg0 240 = 30 << 3); invencibilidade do
// Aku Aku = 77 (PROVISORIO, sem vinculo achado). A faixa pedida aparece em __CEW_ESTADO.musica (independe do audio estar liberado).
const M = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__CEW_ESTADO.musica)));

test('musica: logica pura (pedaco do ponto, prioridade invencivel > chefe > pedaco)', async ({ page }) => {
  await page.goto('/jogo.html');
  const r = await page.evaluate(async () => {
    const { pedacoDoPonto, faixaDesejada, MUSICA } = await import('/src/nucleo/musica.js');
    const caixas = [{ nome: 'grande', min: [0, 0, 0], max: [100, 100, 100] }, { nome: 'pequena', min: [10, 10, 10], max: [20, 20, 20] }];
    const dados = { faixas: { 27: {}, 30: {}, [MUSICA.invencivel]: {} }, pedacos: { grande: { faixa: 27 } }, cues: { [MUSICA.cueChefe]: [30] } };
    return {
      menor: pedacoDoPonto(caixas, { x: 15, y: 15, z: 15 }), fora: pedacoDoPonto(caixas, { x: 500, y: 0, z: 0 }), grande: pedacoDoPonto(caixas, { x: 50, y: 50, z: 50 }),
      pedaco: faixaDesejada(dados, { pedaco: 'grande' }), chefe: faixaDesejada(dados, { pedaco: 'grande', chefe: true }),
      inv: faixaDesejada(dados, { pedaco: 'grande', chefe: true, invencivel: true }), mantem: faixaDesejada(dados, { pedaco: 'pequena', atual: 27 }), nada: faixaDesejada(dados, {}),
    };
  });
  expect(r.menor).toBe('pequena'); expect(r.fora).toBeNull(); expect(r.grande).toBe('grande');
  expect(r.pedaco).toEqual({ faixa: 27, motivo: 'pedaco' }); expect(r.chefe).toEqual({ faixa: 30, motivo: 'chefe' });
  expect(r.inv).toEqual({ faixa: 77, motivo: 'invencivel' }); expect(r.mantem).toEqual({ faixa: 27, motivo: 'mantem' }); expect(r.nada.faixa).toBeNull();
});

test('musica: faixa do hub na praia, 77 invencivel (volta a 27), volume e mudo', async ({ page }) => {
  test.setTimeout(420_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  const e = await esperarEstado(page, (s) => s.musica?.faixa === 27, 60_000);
  expect(e.musica.motivo).toBe('pedaco');
  expect(['beach', 'pier', 'huba', 'hubb', 'hubc', 'hubd', 'highpath', 'bossarea', 'totemex', 'docent']).toContain(e.musica.pedaco);
  // o audio foi liberado pelo clique: o OGG da faixa e baixado e a musica fica registrada no som
  await esperarEstado(page, (s) => /^assets\/audio\/027_musica/.test(s.som?.musica || ''), 15_000);
  expect([...obs.assets].some((a) => /^assets\/audio\/027_musica-.*\.ogg$/.test(a))).toBe(true);
  // invencibilidade (Aku Aku, 3 mascaras): faixa provisoria 77; ao acabar (20 s) volta a faixa do pedaco
  await page.evaluate(() => window.__CEW_TESTE.darAku(3));
  await esperarEstado(page, (s) => s.musica?.faixa === 77 && s.musica.motivo === 'invencivel', 30_000);
  await page.evaluate(() => window.__CEW_TESTE.encurtarInvencivel(0.5));
  await esperarEstado(page, (s) => s.musica?.faixa === 27 && s.musica.motivo === 'pedaco', 150_000);
  expect((await M(page)).historico.slice(-3)).toEqual([27, 77, 27]);
  // volume: - baixa 10%, M muda (0) e volta
  await page.keyboard.press('Minus');
  expect((await M(page)).volume).toBeCloseTo(0.9, 2);
  await page.keyboard.press('KeyM');
  expect((await M(page)).volume).toBe(0);
  await page.keyboard.press('KeyM');
  await page.keyboard.press('Equal');
  expect((await M(page)).volume).toBeCloseTo(1, 2);
  expect((await estado(page)).som.erros).toBe(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('musica: a luta contra o chefe da bossarea troca para a faixa 30', async ({ page }) => {
  test.setTimeout(420_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach&inicio=bossarea');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  await esperarEstado(page, (s) => s.musica?.faixa === 27, 60_000);
  await page.evaluate(() => window.__CEW_TESTE.posicionar(38.4, 25.7, 74.8));   // arena (centro do piso + 6 m) com Aku Aku
  await page.evaluate(() => window.__CEW_TESTE.darAku(3));
  await esperarEstado(page, (s) => s.chefe && s.chefe.estado !== 'espera', 20_000);
  // com a mascara (20 s) a faixa e a provisoria 77; passada a invencibilidade, a luta em andamento fica com a faixa 30
  await esperarEstado(page, (s) => s.musica?.faixa === 77, 30_000);
  await page.evaluate(() => window.__CEW_TESTE.encurtarInvencivel(0.5));
  const luta = await esperarEstado(page, (s) => s.musica?.faixa === 30 && s.musica.motivo === 'chefe', 150_000);
  expect(luta.chefe.estado).not.toBe('espera');
  const m = await page.evaluate(async () => {
    const { faixaDesejada } = await import('/src/nucleo/musica.js');
    const dados = await (await fetch('/dados/musica.json')).json();
    return faixaDesejada(dados, { pedaco: 'bossarea', chefe: true });
  });
  expect(m).toEqual({ faixa: 30, motivo: 'chefe' });
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
