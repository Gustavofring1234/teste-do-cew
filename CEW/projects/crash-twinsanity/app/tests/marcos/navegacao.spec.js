import { test, expect } from '@playwright/test';
import { observar, abrir, estado, concluir, esperarEstado } from '../cew_helpers.js';

// Marco "navegacao": segurar o direcional move o Crash pela fase (entrada injetada, sem gancho de teste).
// Animacao: script do original pelo estado (COM_CRASH_IDLE -> anim 0, COM_CRASH_RUN -> anim 2; dados/scripts/beach.json).
// Segura a tecla ate o estado mostrar o deslocamento (sem tempo fixo: no Chromium sem GPU os quadros sao lentos).
async function segurarAte(page, tecla, predicado, timeout = 30_000) {
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.down(tecla);
  try { return await esperarEstado(page, predicado, timeout); } finally { await page.keyboard.up(tecla); }
}

test('marco navegacao', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html');
  await esperarEstado(page, (e) => e.animacao?.clipe === 'anim_0' && e.animacao.script === 'COM_CRASH_IDLE', 30_000);
  const a = (await estado(page)).jogador;
  const frente = await segurarAte(page, 'ArrowUp', new Function('e', `return e.jogador && Math.hypot(e.jogador.x - ${a.x}, e.jogador.z - ${a.z}) > 1.5 && e.animacao?.clipe === 'anim_2'`));
  expect(frente.animacao.script).toBe('COM_CRASH_RUN');
  expect(frente.jogador.estado).not.toBe('parado');
  const b = frente.jogador;
  await segurarAte(page, 'ArrowLeft', new Function('e', `return e.jogador && Math.hypot(e.jogador.x - ${b.x}, e.jogador.z - ${b.z}) > 1.0`));
  await esperarEstado(page, (e) => e.jogador && e.jogador.noChao && ['parado', 'ocioso'].includes(e.jogador.estado), 30_000);
  concluir(obs, 'marco-navegacao');
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
