// Coletaveis do percurso (Atualizacao 30), sem motor grafico. Scripts (rm2 10/1, slot 3 = tocado pelo Crash; os slots 4-9 repetem):
//   GEM_*  (COM_GEM_PICKUP: cmd 537 [indice da cor] = conta a gema; DoSound slot 1 id 266, DoParticle, DestroyMe) - 6 cores
//   CRYSTAL (COM_CRYSTAL_PICKUP: cmd 535 = conta o cristal; som slot 1 id 273)
//   EXTRALIFE* (COM_EXTRA_LIFE_PICKUP: cmd 585 [1] = +1 vida; som slot 1 id 266; EXTRALIFECORTEX / EXTRALIFENINA tambem)
//   HEALTH (COM_HEALTH_PICKUP: so DoParticle + DoSound id 0x3b; o efeito de "saude" e codigo nativo -> PROVISORIO: so conta)
//   REDWUMPA* / MOBILEWUMPA: frutas (ja tratadas em jogo.js)
export const COR_GEMA = Object.freeze({ GEM_RED: 0, GEM_GREEN: 1, GEM_BLUE: 2, GEM_PURPLE: 3, GEM_YELLOW: 4, GEM_CLEAR: 5 });

export function tipoDoColetavel(nome = '') {
  const n = nome.replace(/^.*\|/, '').replace(/^(old_)?act_/, '').toUpperCase().replace(/\d+$/, '');
  if (/WUMPA/.test(n)) return { tipo: 'fruta' };
  if (/^GEM_/.test(n)) return { tipo: 'gema', cor: COR_GEMA[n] ?? 0 };
  if (/^POWER_CRYSTAL/.test(n)) return null;   // mecanismo da fase (hubd), nao e coletavel
  if (/^CRYSTAL/.test(n)) return { tipo: 'cristal' };
  if (/^EXTRALIFE/.test(n) && !/CRATE/.test(n)) return { tipo: 'vida' };
  if (/^HEALTH/.test(n)) return { tipo: 'saude' };
  return null;
}

// aplica o efeito no placar { frutas, vidas, gemas: [6], cristais, saude }; retorna o regex do script de som/particula
export function coletar(placar, c) {
  switch (c.tipo) {
    case 'gema': (placar.gemas ??= [0, 0, 0, 0, 0, 0])[c.cor]++; return /_GEM_PICKUP$|COM_GEM_PICKUP/;
    case 'cristal': placar.cristais = (placar.cristais || 0) + 1; return /COM_CRYSTAL_PICKUP/;
    case 'vida': placar.vidas++; return /COM_EXTRA_LIFE_PICKUP/;
    case 'saude': placar.saude = (placar.saude || 0) + 1; return /COM_HEALTH_PICKUP/;
    default: return null;
  }
}
