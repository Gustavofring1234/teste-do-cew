import { test, expect } from '@playwright/test';
import { observar, abrir, estado } from './cew_helpers.js';

// Chefe da bossarea (nucleo/chefe.js): ?inicio=bossarea comeca no corredor da arena. Entrar na arena inicia a luta; as ondas
// seguem a fase (PHASE_1: strafe, carga, bombas); girar no tiro carregado o devolve e o golpe sobe a fase; o 4o golpe vence.
// O centro da arena vem do proprio jogo (estado.chefe.centro): a origem do mundo depende da fase raiz (huba por padrao, beach com
// ?fase=beach), entao nada de coordenadas fixas. A maquina de teste roda a ~1 quadro/s: cada page.evaluate custa ~1 quadro, entao
// os lacos rodam dentro de um unico evaluate (a simulacao do chefe avanca em passos fixos de 1/30 s pelo gancho chefeAvancar).
const abrirLento = async (page, url) => { await page.goto(url); await page.waitForFunction(() => window.__CEW_PRONTO === true, null, { timeout: 180_000 }); await abrir(page, url); };
const chefe = (page) => page.evaluate(() => window.__CEW_TESTE.chefe());
// leva o Crash a 6 m do centro e avanca a simulacao ate a luta comecar (estado sai de 'espera')
const comecarLuta = (page, aku = true) => page.evaluate((aku) => {
  const T = window.__CEW_TESTE, [x, y, z] = T.chefe().centro;
  for (let k = 0; k < 60 && T.chefe().estado === 'espera'; k++) { T.posicionar(x, y + 0.5, z + 6); if (aku) T.darAku(3); T.chefeAvancar(0.2); }
  return T.chefe();
}, aku);

test('chefe: comeca ao entrar na arena, tiro devolvido com o giro da o golpe 1, 4 golpes vencem', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = observar(page);
  await abrirLento(page, '/jogo.html?fase=beach&inicio=bossarea');
  expect((await estado(page)).inicio).toBe('bossarea');
  const c0 = await chefe(page);
  expect(c0.estado).toBe('espera');
  // o piso da arena (objetos 620/627) tem colisao: o Crash nao cai
  const [cx, cy, cz] = c0.centro;
  expect(await page.evaluate(([x, y, z]) => window.__CEW_TESTE.chao(x + 3, y + 2, z), [cx, cy, cz])).toBeGreaterThan(cy - 1);
  expect((await comecarLuta(page)).estado).not.toBe('espera');
  // ate o 1o golpe o Crash (invencivel) fica parado a 6 m do centro e gira quando o tiro chega a menos de 4 m
  // (dentro de um so evaluate nao ha quadros: a posicao do Crash vem do proprio laco, nao de __CEW_ESTADO)
  const girar = (o) => o.tiro && !o.tiro.devolvido && Math.hypot(o.tiro.x - window.__CEW_CRASH_CHEFE.x, o.tiro.y - window.__CEW_CRASH_CHEFE.y - 0.9, o.tiro.z - window.__CEW_CRASH_CHEFE.z) < 4;
  const ultimo = await page.evaluate((src) => {
    const T = window.__CEW_TESTE, [x, y, z] = T.chefe().centro;
    window.__CEW_CRASH_CHEFE = { x, y: y + 0.5, z: z + 6 };
    let e = null;
    for (let k = 0; k < 120 && !(e && e.golpes >= 1); k++) { T.posicionar(x, y + 0.5, z + 6); T.darAku(3); e = T.chefeAvancar(1, src); }
    return e;
  }, girar.toString());
  expect(ultimo.golpes).toBe(1);
  expect(ultimo.fase).toBe(1);
  expect(ultimo.imune).toBeGreaterThan(0);
  // golpes 2 a 4: o mesmo caminho (gancho de teste) - a derrota esconde o chefe e mostra a faixa
  for (let k = 2; k <= 4; k++) {
    const r = await page.evaluate(() => { window.__CEW_TESTE.darAku(3); window.__CEW_TESTE.chefeAvancar(3); const imune = window.__CEW_TESTE.chefe().imune; return { imune, golpe: window.__CEW_TESTE.chefeGolpe(), golpes: window.__CEW_TESTE.chefe().golpes }; });
    expect(r).toEqual({ imune: 0, golpe: true, golpes: k });
  }
  expect((await chefe(page)).derrotado).toBe(true);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('chefe: as bombas ferem o Crash sem Aku Aku e o fazem voltar ao checkpoint da arena', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = observar(page);
  await abrirLento(page, '/jogo.html?fase=beach&inicio=bossarea');
  expect((await comecarLuta(page, false)).estado).not.toBe('espera');
  // parado perto do meio da arena as ondas (laser/bombas/tiro) acabam acertando; a morte reinicia a luta (reinicios sobe)
  const r = await page.evaluate(() => {
    const T = window.__CEW_TESTE, [x, y, z] = T.chefe().centro;
    for (let k = 0; k < 150 && !T.chefe().reinicios; k++) { T.posicionar(x, y + 0.3, z + 4); T.chefeAvancar(1); }
    return T.chefe();
  });
  expect(r.reinicios).toBeGreaterThanOrEqual(1);
  await page.waitForFunction(() => window.__CEW_ESTADO.jogador?.mortes >= 1, null, { timeout: 60_000 });
  expect((await estado(page)).jogador.causaMorte).toBe('explosao');
  await page.waitForFunction(() => window.__CEW_ESTADO.hud?.vidas < 4, null, { timeout: 60_000 });
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('chefe: morrer reinicia a luta (golpes zerados)', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = observar(page);
  await abrirLento(page, '/jogo.html?fase=beach&inicio=bossarea');
  expect((await comecarLuta(page, false)).estado).not.toBe('espera');
  // leva 1 golpe (ajuda de depuracao), depois o Crash morre (sem Aku Aku): a luta volta ao inicio
  const r = await page.evaluate(() => {
    const T = window.__CEW_TESTE;
    T.chefeAvancar(3); T.chefeGolpe();
    const golpesAntes = T.chefe().golpes;
    T.ferir('explosao');
    for (let k = 0; k < 20 && !T.chefe().reinicios; k++) T.chefeAvancar(0.5);
    return { golpesAntes, ...T.chefe() };
  });
  expect(r.golpesAntes).toBe(1);
  expect(r.reinicios).toBeGreaterThanOrEqual(1);
  expect(r.golpes).toBe(0);
  expect(r.fase).toBe(0);
  expect(r.estado).toBe('espera');
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('chefe: com cutscenes ligadas, o inicio da luta mostra a intro e a derrota dispara a vitoria (H01_f) sozinha', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = observar(page);
  await abrirLento(page, '/jogo.html?fase=beach&inicio=bossarea&cenas=1');
  await page.evaluate(() => { window.__CEW_CENAS.fluxo.atrasoVitoria_s = 0.5; window.__CEW_CENAS.fluxo.introChefe_s = 1; });
  expect((await comecarLuta(page)).estado).not.toBe('espera');
  // o vigia das cutscenes ve estado.chefe sair de 'espera' e mostra o cartao de intro
  await page.waitForFunction(() => window.__CEW_CENAS.historico.some((h) => h.nome === 'intro_chefe' && h.fase === 'fim'), null, { timeout: 90_000 });
  // 4 golpes (gancho de teste): o vigia ve chefe.derrotado e chama a vitoria (video H01_f) sem ajuda do teste
  const fim = await page.evaluate(() => {
    const T = window.__CEW_TESTE;
    for (let k = 1; k <= 4; k++) { T.darAku(3); T.chefeAvancar(3); T.chefeGolpe(); }
    return T.chefe();
  });
  expect(fim.derrotado).toBe(true);
  await page.waitForFunction(() => window.__CEW_CENAS.historico.some((h) => h.nome === 'h01_f'), null, { timeout: 90_000, polling: 500 });
  await page.keyboard.press('Escape');
  const diag = () => page.evaluate(() => JSON.stringify({ h: window.__CEW_CENAS.historico, ativa: window.__CEW_ESTADO.cena_ativa, tocando: window.__CEW_CENAS.tocando() }));
  await page.waitForFunction(() => window.__CEW_CENAS.historico.some((h) => h.nome === 'fim_de_trecho'), null, { timeout: 60_000 }).catch(async (err) => { throw new Error(`${err.message}\n${await diag()}`); });
  await expect(page.locator('#cenaFim')).toBeVisible({ timeout: 60_000 });
  // (o "Jogar" da tela de titulo, que abrir() aperta, toca antes a abertura H01_a: fica fora da comparacao)
  expect(await page.evaluate(() => window.__CEW_CENAS.historico.filter((h) => h.nome !== 'h01_a').map((h) => `${h.nome}:${h.fase}`))).toEqual(
    ['intro_chefe:inicio', 'intro_chefe:fim', 'h01_f:inicio', 'h01_f:fim', 'fim_de_trecho:inicio']);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
