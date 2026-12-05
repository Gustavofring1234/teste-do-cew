// Mecanismos do percurso hub (Atualizacao 30): detonador -> nitro -> tora que cai, plataforma que sobe, golpe forte,
// coletaveis. Abre os pedacos pelo ?inicio=<pedaco> (o mapa e montado inteiro: os testes teleportam para o objeto).
import { test, expect } from '@playwright/test';
import { observar, abrir, estado } from './cew_helpers.js';

const T = (page, fn, arg) => page.evaluate(fn, arg);
const caixas = (page) => T(page, () => window.__CEW_TESTE.caixas());
const mecs = (page) => T(page, () => window.__CEW_TESTE.mecanismos());
// Tempo de JOGO pelo gancho avancar (a ~0,5-1 fps o laco anda so 5 passos de 1/60 s por quadro): avanca de `passo` em `passo`
// ate cond() (string de funcao sem argumentos, roda no navegador) ou `max` s de jogo. Tudo num so evaluate.
const avancarAte = (page, cond, max = 10, passo = 0.1) => T(page, ({ cond, max, passo }) => {
  const f = new Function(`return (${cond})()`);
  for (let t = 0; t < max && !f(); t += passo) window.__CEW_TESTE.avancar(passo);
  return f();
}, { cond: cond.toString(), max, passo });

async function abrirEm(page, inicio) {
  const obs = observar(page);
  await abrir(page, `/jogo.html?fase=beach&direto=1&inicio=${inicio}`);
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  return obs;
}

test('detonador: girar explode so o nitro ligado e a explosao derruba a tora (vira ponte)', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = await abrirEm(page, 'hubb');
  const cx = await caixas(page);
  const det = cx.find((c) => c.tipo === 'detonador' && c.chave.startsWith('hubb:'));
  expect(det, 'detonador do hubb').toBeTruthy();
  const alvo = cx.find((c) => c.chave === det.liga[0]);
  expect(alvo?.tipo).toBe('nitro');
  const outros = cx.filter((c) => c.tipo === 'nitro' && c.chave !== alvo.chave);
  const tora = (await mecs(page)).filter((m) => m.tipo === 'tora_queda');
  expect(tora.length).toBeGreaterThanOrEqual(2);
  expect(tora.every((m) => m.estado === 'em_pe')).toBe(true);
  for (let k = 0; k < 10; k++) {
    await T(page, (d) => { const X = window.__CEW_TESTE; X.posicionar(d.x + 0.9, d.y + 0.05, d.z); X.avancar(0.35); X.avancar(0.5, null, { girar: true }); }, det);
    if ((await caixas(page)).find((c) => c.chave === det.chave).usada) break;
  }
  const depois = await caixas(page);
  expect(depois.find((c) => c.chave === det.chave).usada).toBe(true);
  expect(depois.find((c) => c.chave === alvo.chave).quebrada).toBe(true);
  expect(depois.find((c) => c.chave === outros[0]?.chave)?.quebrada ?? false).toBe(false);
  expect(await avancarAte(page, () => window.__CEW_TESTE.mecanismos().some((m) => m.tipo === 'tora_queda' && m.estado !== 'em_pe'), 5)).toBe(true);
  expect(await avancarAte(page, () => window.__CEW_TESTE.mecanismos().some((m) => m.tipo === 'tora_queda' && m.estado === 'caida'), 10)).toBe(true);
  expect((await T(page, () => window.__CEW_TESTE.eventosMecanismos())).detonacoes).toBe(1);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('plataforma da highpath sobe quando o Crash pisa e leva o Crash junto', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = await abrirEm(page, 'highpath');
  const pl = (await mecs(page)).find((m) => m.tipo === 'plataforma');
  expect(pl, 'plataforma').toBeTruthy();
  await T(page, (p) => window.__CEW_TESTE.posicionar(p.x, p.y + 0.3, p.z), pl);
  expect(await avancarAte(page, () => window.__CEW_TESTE.mecanismos().find((m) => m.tipo === 'plataforma').estado === 'subindo', 10)).toBe(true);
  expect(await avancarAte(page, () => window.__CEW_TESTE.mecanismos().find((m) => m.tipo === 'plataforma').dy > 4, 30, 0.25)).toBe(true);
  await avancarAte(page, () => window.__CEW_ESTADO.jogador.noChao, 2, 1 / 60);
  const j = (await estado(page)).jogador, p2 = (await mecs(page)).find((m) => m.tipo === 'plataforma');
  expect(p2.dy).toBeGreaterThan(4);
  expect(j.y).toBeGreaterThan(pl.y + 3);
  expect(j.noChao).toBe(true);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('golpe forte (Shift no ar) quebra a caixa reforcada; giro nao', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = await abrirEm(page, 'huba');
  const cx = await caixas(page);
  // no huba as reforcadas vem empilhadas (reforcada, reforcada, surpresa): alvo = a reforcada mais alta da sua pilha
  const pilha = (c) => cx.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) < 0.5);
  const i = cx.findIndex((c) => c.tipo === 'reforcada' && !pilha(c).some((o) => o.tipo === 'reforcada' && o.y > c.y + 0.5));
  expect(i, 'caixa reforcada').toBeGreaterThanOrEqual(0);
  const c = cx[i];
  await T(page, (d) => { window.__CEW_TESTE.posicionar(d.x + 0.9, d.y + 0.05, d.z); window.__CEW_TESTE.avancar(0.35); }, c);
  const giros0 = (await estado(page)).jogador.giros;
  await T(page, () => window.__CEW_TESTE.avancar(0.1, null, { girar: true }));
  expect((await estado(page)).jogador.giros).toBeGreaterThan(giros0);
  expect(await avancarAte(page, () => window.__CEW_ESTADO.jogador.estado !== 'girando', 5)).toBe(true);
  expect((await caixas(page))[i].quebrada).toBe(false);   // giro nao quebra a reforcada
  // golpe forte: acima do topo da pilha, agacha no ar; cada golpe quebra a caixa de cima (a surpresa primeiro), repete ate a reforcada
  for (let k = 0; k < 4 && !(await caixas(page))[i].quebrada; k++) {
    const vivas = (await caixas(page)).filter((o) => !o.quebrada && Math.hypot(o.x - c.x, o.z - c.z) < 0.5);
    const topo = Math.max(...vivas.map((o) => o.y + o.altura));
    await T(page, (d) => window.__CEW_TESTE.posicionar(d.x, d.topo + 3, d.z), { ...c, topo });
    const n0 = (await caixas(page)).filter((o) => !o.quebrada).length;
    await page.keyboard.down('ShiftLeft');   // a tecla fica apertada enquanto o jogo avanca (golpe forte = agachar no ar)
    await avancarAte(page, `() => window.__CEW_TESTE.caixas().filter((o) => !o.quebrada).length < ${n0}`, 3, 1 / 60).finally(() => page.keyboard.up('ShiftLeft'));
    expect(await avancarAte(page, () => window.__CEW_ESTADO.jogador.noChao && window.__CEW_ESTADO.jogador.estado !== 'golpe_forte', 5)).toBe(true);
  }
  expect((await caixas(page))[i].quebrada).toBe(true);
  expect((await estado(page)).jogador.estado === 'golpe_forte' || (await estado(page)).hud.frutas > 0).toBe(true);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('coletaveis: gema conta no placar com som do script', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = await abrirEm(page, 'huba');
  const gem = await T(page, () => { const e = window.__CEW_ESTADO; return e.itens_total; });
  expect(gem).toBeGreaterThan(0);
  const g = await T(page, () => window.__CEW_TESTE.coletaveis?.() ?? null);
  expect(g?.gemas?.length, 'gemas na fase').toBeGreaterThan(0);
  await T(page, (p) => { window.__CEW_TESTE.posicionar(p.x, p.y, p.z); window.__CEW_TESTE.avancar(0.1); }, g.gemas[0]);
  await page.waitForFunction(() => (window.__CEW_ESTADO.hud.gemas || []).some((n) => n > 0), null, { timeout: 5000 });
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
