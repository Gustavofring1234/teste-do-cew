// Musica de fundo (skill 10, 2026-12-04), SEM motor de audio, testavel em Node. Vinculos (ver conversores/tt/twinsanity_musica.py):
//  - pedaco do mapa -> faixa: instancia act_DJ do .rm2 do pedaco, inteiro 0 = INDICE da faixa em CRASH6/MUSIC.MH (praia/pier/hub = 27);
//  - chefe da bossarea -> faixa 30: comando 88 (fluxo de audio) de COM_CORTEX_TRAINING_MINIBOSS_START, arg0 = 240 = (30 << 3);
//  - invencibilidade do Aku Aku: SEM vinculo achado nos scripts (nem em comando 88) -> PROVISORIO, faixa curta 77 (28,7 s, laco).
export const MUSICA = {
  invencivel: 77,            // PROVISORIO
  cueChefe: 'COM_CORTEX_TRAINING_MINIBOSS_START',
  volume: 0.35,              // volume da musica (0..1) antes do controle do jogador
  fade_s: 1.6,               // troca suave entre faixas (PROVISORIO)
};

// caixas = [{ nome, min:[x,y,z], max:[x,y,z] }] (mundo); devolve o nome do pedaco que contem o ponto (o de menor volume se se sobrepoem) ou null
export function pedacoDoPonto(caixas, p, folga = 0) {
  let achado = null, vol = Infinity;
  for (const c of caixas) {
    if (p.x < c.min[0] - folga || p.x > c.max[0] + folga || p.y < c.min[1] - folga || p.y > c.max[1] + folga || p.z < c.min[2] - folga || p.z > c.max[2] + folga) continue;
    const v = (c.max[0] - c.min[0]) * (c.max[1] - c.min[1]) * (c.max[2] - c.min[2]);
    if (v < vol) { vol = v; achado = c.nome; }
  }
  return achado;
}

// ctx = { pedaco, chefe (luta em andamento), invencivel, atual (faixa tocando) } -> { faixa, motivo } (faixa null = nenhuma)
// prioridade: invencivel > chefe > pedaco; pedaco sem DJ (ou fora de todos) mantem a faixa atual
export function faixaDesejada(dados, ctx) {
  if (ctx.invencivel && dados.faixas?.[MUSICA.invencivel]) return { faixa: MUSICA.invencivel, motivo: 'invencivel' };
  const cue = dados.cues?.[MUSICA.cueChefe]?.[0];
  if (ctx.chefe && cue != null) return { faixa: cue, motivo: 'chefe' };
  const dj = ctx.pedaco ? dados.pedacos?.[ctx.pedaco] : null;
  if (dj) return { faixa: dj.faixa, motivo: 'pedaco' };
  return { faixa: ctx.atual ?? null, motivo: ctx.atual != null ? 'mantem' : 'nenhuma' };
}
