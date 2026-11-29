import { test, expect } from '@playwright/test';
import { observar, abrir, estado, concluir, esperarEstado } from '../cew_helpers.js';

// Marco "acao_principal": X/Espaco pula (sobe e volta ao chao) e o giro (quadrado / tecla X) acontece.
// Animacao pelo script do original: pulo parado -> anim 4, aterrissagem -> anim 6 (ou 60 correndo), giro (COM_CRASH_SPIN) -> anim 168.
// Sem tempo fixo: espera pelos estados (no Chromium sem GPU os quadros sao lentos).
test('marco acao_principal', async ({ page }) => {
  test.setTimeout(120_000);
  const obs = observar(page);
  await abrir(page, '/jogo.html');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } });
  const y0 = (await estado(page)).jogador.y;

  await page.keyboard.down('Space');
  await esperarEstado(page, (e) => e.jogador && e.jogador.pulos >= 1, 30_000);
  await page.keyboard.up('Space');
  const alto = await esperarEstado(page, new Function('e', `return e.jogador && e.jogador.y > ${y0} + 0.8`), 30_000);
  expect(alto.jogador.noChao).toBe(false);
  const volta = await esperarEstado(page, (e) => e.jogador && e.jogador.noChao, 30_000);
  expect(volta.jogador.pulos).toBe(1);
  expect(volta.animacao.historico.join(' ')).toMatch(/_JUMP:anim_[45]\b/);
  await esperarEstado(page, (e) => (e.animacao?.historico || []).some((h) => /_LAND:anim_(6|60)$/.test(h)), 30_000);

  await page.keyboard.down('KeyX');
  await esperarEstado(page, (e) => e.jogador && e.jogador.estado === 'girando', 30_000);
  await page.keyboard.up('KeyX');
  const g = await esperarEstado(page, (e) => e.jogador && e.jogador.estado !== 'girando' && e.jogador.giros >= 1, 30_000);
  expect(g.jogador.giros).toBe(1);
  expect(g.animacao.historico).toContain('COM_CRASH_SPIN:anim_168');
  concluir(obs, 'marco-acao_principal');
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
});
