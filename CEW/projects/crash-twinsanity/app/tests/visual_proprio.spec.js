import { test, expect } from '@playwright/test';
import { observar, abrir } from './cew_helpers.js';

// Visual proprio (adaptadores/visual_proprio.js): liga ao vivo -> shadow map PCF, sol + hemisferica, materiais em
// MeshLambertMaterial; desliga -> tudo volta ao original (MeshBasicMaterial, sem luzes, sem shadow map, sombras stencil visiveis).
// Alem das flags, confere o RESULTADO: pixels na regiao do Crash mudam com a luz e escurecem com a sombra real (o chao
// chegou a ficar inteiro escuro com as flags todas certas: normal invertida nas faces de verso + ambiente estourado).

const media = (a) => a.reduce((s, v) => s + v, 0) / a.length;

test('visual proprio liga e desliga ao vivo (huba)', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html');
  await page.evaluate(() => window.__CEW_TESTE.avancar(1));
  const r0 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r0.ligado).toBe(false);
  expect(r0.shadowMap).toBe(false);
  expect(r0.luzes.filter((n) => n.startsWith('visual_proprio'))).toEqual([]);
  expect(r0.lambert).toBe(0);
  expect(r0.basic).toBeGreaterThan(20);
  const pxOrig = await page.evaluate(() => window.__CEW_VISUAL.amostrar({ w: 160, h: 120 }));
  // malha "carregada depois": copia solta de uma malha do cenario, so entra na cena com o visual ja ligado
  await page.evaluate(() => {
    let base = null;
    window.__CEW_VISUAL.cena.traverse((o) => { if (!base && o.isMesh && !o.isSkinnedMesh && o.material.isMeshBasicMaterial && o.geometry.attributes.normal && o.material.map) base = o; });
    const m = base.clone(); m.material = base.material.clone(); m.name = 'malha_teste_depois'; window.__malhaTeste = m;
  });

  await page.evaluate(() => window.__CEW_VISUAL.definir({ ligado: true, sombra: 2, pos: true }));
  const r1 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r1.ligado).toBe(true);
  expect(r1.shadowMap).toBe(true);
  expect(r1.luzes).toEqual(expect.arrayContaining(['visual_proprio_sol', 'visual_proprio_hemi']));
  expect(r1.luzesCenaApagadas).toBeGreaterThanOrEqual(1);   // hemisferica do jogo.js nao soma com a nossa
  expect(r1.lambert).toBeGreaterThan(1000);
  expect(r1.trocados).toBe(r1.lambert);
  expect(r1.projetam).toBeGreaterThan(1000);
  expect(r1.skins).toBeGreaterThan(10);                      // Crash (+ criaturas): projetam e recebem sombra, com luz
  expect(r1.skinsLuz).toBe(r1.skins);
  expect(r1.crash).toBeGreaterThan(10);                      // as skins do Crash projetam sombra
  expect(r1.crashProjeta).toBeGreaterThan(r1.crash * 0.8);
  expect(r1.sombrasOriginaisEscondidas).toBe(true);
  expect(r1.pos).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cew_visual_proprio')).ligado)).toBe(true);

  // objeto que aparece depois de ligar tambem vira Lambert e projeta/recebe sombra (varredura por tempo, nao por quadro)
  await page.evaluate(() => window.__CEW_VISUAL.cena.add(window.__malhaTeste));
  await page.waitForFunction(() => window.__malhaTeste.material.isMeshLambertMaterial, null, { timeout: 60_000 });
  expect(await page.evaluate(() => [window.__malhaTeste.castShadow, window.__malhaTeste.receiveShadow])).toEqual([true, true]);
  await page.evaluate(() => window.__CEW_VISUAL.cena.remove(window.__malhaTeste));

  // pixels: com luz e sombra a regiao do Crash muda em relacao ao original e nao fica escura
  const pxSombra = await page.evaluate(() => window.__CEW_VISUAL.amostrar({ w: 160, h: 120 }));
  expect(pxSombra.lum.length).toBe(pxOrig.lum.length);
  const difOrig = media(pxSombra.lum.map((v, i) => Math.abs(v - pxOrig.lum[i])));
  expect(difOrig).toBeGreaterThan(6);
  await page.waitForFunction(() => window.__CEW_VISUAL.resumo().mapa === 1024, null, { timeout: 60_000 });

  // qualidade desligada: sem shadow map, sombras originais voltam, luz por pixel continua; e a sombra real escurecia pixels
  await page.evaluate(() => window.__CEW_VISUAL.definir({ sombra: 0 }));
  const r2 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r2.shadowMap).toBe(false);
  expect(r2.sombrasOriginaisEscondidas).toBe(false);
  expect(r2.lambert).toBeGreaterThan(1000);
  await page.evaluate(() => window.__CEW_VISUAL.definir({ esconderOrig: true }));   // sem as stencil, para isolar a sombra real
  const pxSemSombra = await page.evaluate(() => window.__CEW_VISUAL.amostrar({ w: 160, h: 120 }));
  const escurecidos = pxSombra.lum.filter((v, i) => v < pxSemSombra.lum[i] - 20).length;
  expect(escurecidos, `pixels escurecidos pela sombra: ${escurecidos}`).toBeGreaterThan(300);
  // fora da sombra a cena fica com brilho perto do original (o bug a deixava a ~25%: chao de costas para a luz)
  expect(media(pxSemSombra.lum)).toBeGreaterThan(media(pxOrig.lum) * 0.6);

  // desliga: volta ao original (inclusive a luz da cena e os pixels)
  await page.evaluate(() => window.__CEW_VISUAL.definir({ ligado: false }));
  const r3 = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r3.ligado).toBe(false);
  expect(r3.shadowMap).toBe(false);
  expect(r3.luzes.filter((n) => n.startsWith('visual_proprio'))).toEqual([]);
  expect(r3.luzesCenaApagadas).toBe(0);
  expect(r3.lambert).toBe(0);
  expect(r3.basic).toBeGreaterThanOrEqual(r0.basic);
  expect(r3.projetam).toBe(0);
  expect(r3.pos).toBe(false);
  expect(r3.filtro).toBe(r0.filtro);
  const pxVolta = await page.evaluate(() => window.__CEW_VISUAL.amostrar({ w: 160, h: 120 }));
  expect(media(pxVolta.lum.map((v, i) => Math.abs(v - pxOrig.lum[i])))).toBeLessThan(3);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});

test('visual proprio na praia: padroes antigos descartados e sombra visivel', async ({ page }) => {
  test.setTimeout(300_000);
  const obs = observar(page);
  // configuracao salva por uma versao anterior (sem "versao"): so o liga/desliga e aproveitado
  await page.addInitScript(() => localStorage.setItem('cew_visual_proprio', JSON.stringify({ ligado: true, solInt: 0.2, hemiInt: 0.1 })));
  await abrir(page, '/jogo.html?fase=beach');
  const r = await page.evaluate(() => window.__CEW_VISUAL.resumo());
  expect(r.ligado).toBe(true);
  expect(r.cfg.solInt).toBeGreaterThan(2);
  expect(r.cfg.versao).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => window.__CEW_VISUAL.definir({ esconderOrig: true }));
  const com = await page.evaluate(() => window.__CEW_VISUAL.amostrar({ w: 200, h: 140 }));
  await page.evaluate(() => window.__CEW_VISUAL.definir({ sombra: 0 }));
  const sem = await page.evaluate(() => window.__CEW_VISUAL.amostrar({ w: 200, h: 140 }));
  const escurecidos = com.lum.filter((v, i) => v < sem.lum[i] - 20).length;
  expect(escurecidos, `pixels escurecidos pela sombra: ${escurecidos}`).toBeGreaterThan(300);
  expect(media(sem.lum)).toBeGreaterThan(70);   // iluminado, nao escuro
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
