import { test, expect } from '@playwright/test';
import { observar, abrir, estado, concluir, segurarTecla, VIEWPORT_CELULAR } from '../cew_helpers.js';

// Marco "desempenho": interacoes respondem em menos de 100 ms (desktop e celular) e o jogo mantem um tempo de quadro razoavel.
// Medicao real na praia: tempo entre quadros (requestAnimationFrame, mediana e p95), latencia entrada -> reacao do Crash e
// contadores do renderer. Os limites sao folgados de proposito: o Chromium dos testes roda sem GPU (WebGL por software).
async function medirQuadros(page, ms = 3000) {
  return page.evaluate((dur) => new Promise((resolve) => {
    const dts = []; let ult = performance.now(); const ini = ult;
    const f = (t) => { dts.push(t - ult); ult = t; if (t - ini < dur) requestAnimationFrame(f); else {
      dts.shift(); dts.sort((a, b) => a - b);
      const q = (p) => dts[Math.min(dts.length - 1, Math.floor(dts.length * p))];
      resolve({ quadros: dts.length, mediana: q(0.5), p95: q(0.95), maximo: dts[dts.length - 1], fps: 1000 / (dts.reduce((a, b) => a + b, 0) / dts.length) });
    } };
    requestAnimationFrame(f);
  }), ms);
}

// latencia: tecla pressionada -> o Crash sai do lugar (polling a cada quadro dentro da pagina)
async function latenciaDeEntrada(page) {
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  return page.evaluate(() => new Promise((resolve) => {
    const x0 = window.__CEW_ESTADO.jogador.x, z0 = window.__CEW_ESTADO.jogador.z;
    const t0 = performance.now();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', key: 'ArrowUp', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', key: 'ArrowUp', bubbles: true }));
    const ver = () => {
      const e = window.__CEW_ESTADO.jogador;
      if (Math.hypot(e.x - x0, e.z - z0) > 0.02) { const dt = performance.now() - t0; window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp', key: 'ArrowUp' })); document.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp', key: 'ArrowUp' })); resolve(dt); }
      else if (performance.now() - t0 > 3000) resolve(Infinity);
      else requestAnimationFrame(ver);
    };
    requestAnimationFrame(ver);
  }));
}

for (const [nome, vp] of [['desktop', { width: 1280, height: 720 }], ['celular', VIEWPORT_CELULAR]]) {
  test(`marco desempenho (${nome}): tempo de quadro, latencia de entrada e contadores do renderer`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(vp);
    const obs = observar(page);
    await abrir(page, '/jogo.html');
    await page.waitForTimeout(1500);
    const q = await medirQuadros(page, 3000);
    const info = await page.evaluate(() => window.__CEW_TESTE.renderInfo());
    const lat = await latenciaDeEntrada(page);
    const gpu = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl'); const x = g?.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'desconhecida'; });
    const software = /swiftshader|llvmpipe|software|softpipe/i.test(gpu);
    console.log(`desempenho ${nome} (${gpu}):`, JSON.stringify({ ...q, latencia_ms: Math.round(lat), render: info }));
    concluir(obs, `marco-desempenho-${nome}`);
    expect(obs.erros, obs.erros.join('\n')).toEqual([]);
    expect(q.quadros).toBeGreaterThan(0);                // o laco nao travou
    expect(lat).toBeLessThan(100 + (software ? 2 * q.mediana : 0));   // a latencia e vista a cada quadro: sem GPU soma-se o tempo de desenho
    expect(info.chamadas).toBeLessThan(2500);            // teto de draw calls (gargalo obvio = milhares)
    // sem GPU (WebGL por software, como nesta maquina de teste) o fps nao diz nada sobre o jogo: so mede com GPU de verdade
    if (!software) {
      expect(q.mediana).toBeLessThan(40);                // >= 25 fps
      expect(q.maximo).toBeLessThan(500);                // sem engasgo longo (alocacao/GC por quadro)
    }
    expect(info.programas).toBeLessThan(80);
  });
}
