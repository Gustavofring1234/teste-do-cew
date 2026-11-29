import { test, expect } from '@playwright/test';
import { observar, abrir, estado, concluir } from '../cew_helpers.js';

// Marco "abre": a fase jogavel (Earth/Hub/beach) abre, carrega a fase e o Crash, sem erros no console.
// A fase e montada com varios pedacos (.sm2) encaixados pela secao 5: a praia e os vizinhos.
test('marco abre', async ({ page }) => {
  const obs = observar(page);
  await abrir(page, '/jogo.html');
  const e = await estado(page);
  concluir(obs, 'marco-abre');
  expect(obs.erros, obs.erros.join('\n')).toEqual([]);
  expect(e.assets_carregados).toBe(true);
  expect(e.tela).toBe('jogo');
  expect(e.fase).toBe('beach');
  expect(e.jogador, 'o jogador nao foi criado').toBeTruthy();
  expect(e.jogador.noChao, 'o Crash nao assentou no chao da fase').toBe(true);
  expect(e.modelo_jogador, 'o modelo do Crash nao carregou').toBe('skin');
  expect(e.mapa?.pecas, 'a montagem da fase nao carregou os pedacos vizinhos').toEqual(expect.arrayContaining(['beach', 'huba', 'hubc', 'bossarea', 'alwayson']));
  expect(e.mapa.pecas, 'o barco (transicao) nao deve entrar na montagem estatica').not.toContain('hubboat1');
  expect(e.criaturas_animadas, 'nenhuma criatura animada pelo script inicial (dados/scripts)').toBeGreaterThan(0);
  expect(obs.assets.size, 'nenhum asset do manifesto foi requisitado').toBeGreaterThan(0);
});
