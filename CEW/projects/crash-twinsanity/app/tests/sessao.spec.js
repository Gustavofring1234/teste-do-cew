import { test, expect } from '@playwright/test';
import { observar, abrir, estado, concluir } from './cew_helpers.js';

// Sessao curta de ponta a ponta: joga por CEW_SESSAO_S segundos (padrao 30) apertando as acoes mais
// comuns e exige: nenhum erro no console, o jogo nao travou (quadros continuam subindo) e, se o jogo
// expoe o jogador, que ele se moveu em algum momento.
const SEGUNDOS = Number(process.env.CEW_SESSAO_S || 30);
const TECLAS = ['ArrowRight', 'ArrowLeft', 'Space', 'ArrowUp', 'KeyX'];
// Taxa minima de quadros: o padrao era 5 fps, mas sem GPU (SwiftShader, maquina com carga) o jogo roda a ~0,5-1 fps e isso nao e
// travamento. "Travou" = ficar mais de CEW_TRAVA_S segundos (padrao 8) sem um quadro novo.
const FPS_MIN = Number(process.env.CEW_FPS_MIN || 0.25);
const TRAVA_S = Number(process.env.CEW_TRAVA_S || 8);

test('sessao curta de ponta a ponta', async ({ page }) => {
  test.setTimeout((SEGUNDOS + 60) * 1000);
  const obs = observar(page);
  await abrir(page, '/');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  const inicio = await estado(page);
  const posicoes = new Set();
  let ultimoQuadro = inicio.quadro || 0;
  let travou = 0, ultimoNovo = Date.now();
  const fim = Date.now() + SEGUNDOS * 1000;
  let i = 0;
  while (Date.now() < fim) {
    const tecla = TECLAS[i++ % TECLAS.length];
    await page.keyboard.down(tecla);
    await page.waitForTimeout(250 + (i % 3) * 150);
    await page.keyboard.up(tecla);
    const e = await estado(page);
    if (e.jogador) posicoes.add(JSON.stringify(e.jogador.posicao ?? [e.jogador.x, e.jogador.y]));
    if ((e.quadro || 0) > ultimoQuadro) ultimoNovo = Date.now();
    else if (Date.now() - ultimoNovo > TRAVA_S * 1000) { travou++; ultimoNovo = Date.now(); }
    ultimoQuadro = Math.max(ultimoQuadro, e.quadro || 0);
  }
  concluir(obs, 'sessao');
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
  expect(travou, 'quadros pararam de subir (jogo travado?)').toBe(0);
  expect(ultimoQuadro - (inicio.quadro || 0)).toBeGreaterThan(SEGUNDOS * FPS_MIN);
  if (inicio.jogador) expect(posicoes.size, 'o jogador nunca se moveu').toBeGreaterThan(1);
});
