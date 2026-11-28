import { test, expect } from '@playwright/test';
import { observar, abrir, estado, concluir } from '../cew_helpers.js';

// Marco "desempenho": Interacoes respondem em menos de 100 ms no desktop e no celular.
// PENDENTE: troque test.fixme por test quando o jogo/app implementar este marco.
// Exemplo (adapte ao que o app expoe em window.__CEW_ESTADO):
//   const antes = await estado(page);
//   await page.keyboard.down('ArrowRight'); await page.waitForTimeout(400); await page.keyboard.up('ArrowRight');
//   const depois = await estado(page);
//   expect(depois.jogador.x).toBeGreaterThan(antes.jogador.x);
test.fixme('marco desempenho', async ({ page }) => {
  const obs = observar(page);
  await abrir(page, '/');
  const e = await estado(page);
  concluir(obs, 'marco-desempenho');
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
  expect(e).toBeTruthy();
});
