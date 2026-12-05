import { test, expect } from '@playwright/test';
import { observar, abrir, estado } from './cew_helpers.js';

// Colisao do Crash (Atualizacao 24): cilindro contra os triangulos de parede (solidos flags&0x40 e barreiras tipo 27) com
// subpassos. Num ponto real da praia: acha uma parede perto do Crash, corre contra ela a 9 m/s (e na diagonal) e confere que
// ele nao passa para o outro lado e para a ~raio dela.
test('Crash correndo contra uma parede real da praia nao atravessa', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html?fase=beach');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  const alvo = await page.evaluate(() => window.__CEW_TESTE.acharParede());
  expect(alvo, 'nenhuma parede perto do Crash').not.toBeNull();
  for (const ang of [0, 35, -35]) {
    const r = await page.evaluate(async ({ a, ang }) => {
      const T = window.__CEW_TESTE;
      T.posicionar(a.x, a.y + 0.05, a.z);
      T.avancar(0.3);   // tempo de JOGO (a ~0,5-1 fps um setTimeout de 2,5 s andava so ~0,1 s de jogo e nem chegava na parede)
      const rad = ang * Math.PI / 180;
      const dx = a.dx * Math.cos(rad) - a.dz * Math.sin(rad), dz = a.dx * Math.sin(rad) + a.dz * Math.cos(rad);
      T.entrada({ x: dx, z: dz });
      // anda 2,5 s de jogo passo a passo e confere cada trecho percorrido (na diagonal ele desliza pela parede e pode contornar
      // uma quina: a reta partida->fim cruzaria a parede sem que o Crash a tenha atravessado)
      let cruzou = null, p = { ...window.__CEW_ESTADO.jogador };
      for (let i = 0; i < 150; i++) {
        T.avancar(1 / 60);
        const q = window.__CEW_ESTADO.jogador, l = Math.hypot(q.x - p.x, q.z - p.z);
        if (!cruzou && l > 1e-3 && Math.abs(q.y - p.y) < 0.3 && T.parede(p.x, p.y + 0.55, p.z, (q.x - p.x) / l, (q.z - p.z) / l, l)) cruzou = { de: p, para: { ...q } };
        p = { ...q };
      }
      T.entrada(null);
      const s = window.__CEW_ESTADO.jogador;
      return { x: s.x, y: s.y, z: s.z, cruzou };
    }, { a: alvo, ang });
    // lado da parede: projecao na direcao original (a parede esta a alvo.dist do ponto de partida)
    const avancou = (r.x - alvo.x) * alvo.dx + (r.z - alvo.z) * alvo.dz;
    if (ang === 0) expect(avancou, `passou da parede (${JSON.stringify(r)})`).toBeLessThan(alvo.dist + 0.05);
    // nenhum trecho de um passo cruzou parede (ficou do lado de ca, deslizando)
    expect(r.cruzou, `angulo ${ang}: atravessou (${JSON.stringify(r)})`).toBeNull();
  }
  const e = await estado(page);
  expect(e.jogador.colisoes || 0).toBeGreaterThan(0);
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
