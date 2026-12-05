// Nucleo do jogador (skill 10): regras SEM motor grafico, testaveis em Node (tests/nucleo_node.mjs).
// Constantes em web/dados/configuracoes.json, cada uma com evidencia no codigo original ou marcada provisoria:
//   gravidade -35 m/s2 (FUN_00151758), queda abaixo de y=-120 (FUN_00151758, evento 0xb),
//   ocioso apos 0,35 s parado (FUN_00151758), zona morta do analogico 0,25 (FUN_002b2558).
// O mundo entra por duas funcoes injetadas (o motor responde com raios contra a malha da fase):
//   mundo.chao(x, yTopo, z) -> altura do chao abaixo de yTopo, ou null se nao houver;
//   mundo.parede(x, y, z, dx, dz, distancia) -> true se houver parede no caminho.

export const ESTADOS = Object.freeze(['parado', 'andando', 'ocioso', 'pulando', 'caindo', 'girando', 'golpe_forte', 'deslizando', 'morrendo']);

// Morte do Crash (Atualizacoes 18/19). O script COM_CRASH_DEFAULT_DEATH (secao 10/1 da fase, id 4895) tem 4 ramos escolhidos
// por bits do estado do personagem (obj+0x84 -> +0x30, condicoes 593/594/596/610/611/625/626/638 lidas em 0x12cxxx-0x12dxxx):
//   - ramo "padrao" (estados 2->3->6->7->8->10): anim 653/654 (slots 81/82), timers 0,5 s + 2,82 s + 1,2 s, movimento tipo 42
//     (floats -20 e 40) e depois cmd 517 (fim: recoloca no checkpoint); a anim 1206 (slot 83, 3 s) e o ramo do estado 16;
//   - ramo "generico" (sub-script COM_GENERIC_CHARACTER_DEFAULT_DEATH, id 25): anims por bits (611: bit 1 -> slot 5; 625: bit 25 ->
//     slot 4; 638: bits 3|22 -> slot 3; senao slot 2 ou 1 = anim 14, 1,28 s);
//   - ramo do bit 7 (cond 610, estado 11): cria objetos (cmd 8/1/94) e silencia (slots 6, 7 e 3 sem animacao).
// COM_CRASH_FALLING_DEATH (id 21): sem animacao nem timer. A correspondencia causa -> ramo e PROVISORIA: o que seta cada bit do
// estado nao foi lido. Cenas aqui: fases [{fase, dur, slot}] (slot = indice da lista de animacoes do objeto, null = sem animacao).
export const MORTE = Object.freeze({
  queda: [{ fase: 'subida', dur: 0.8 }],                                                               // FALLING_DEATH (0,8 s: PROVISORIO)
  anjo: [{ fase: 'queda', dur: 0.5, slot: 82 }, { fase: 'anjo', dur: 2.82, slot: 83 }, { fase: 'subida', dur: 1.2 }],   // afogar, superficies mortais
  generico: [{ fase: 'generico', dur: 1.28, slot: 1 }, { fase: 'subida', dur: 0.5 }],                 // criatura (sub-script 25, anim 14)
  explosao: [{ fase: 'lancado', dur: 1.36, slot: 82 }, { fase: 'subida', dur: 1.2 }],                // TNT/nitro: lancado (movimento tipo 42)
});
export const CENA_DA_CAUSA = Object.freeze({ queda: 'queda', afogar: 'anjo', superficie: 'anjo', criatura: 'generico', explosao: 'explosao' });
export const duracaoMorte = (causa) => MORTE[CENA_DA_CAUSA[causa] || 'anjo'].reduce((a, f) => a + f.dur, 0);
// fase atual: { fase, t (dentro da fase), indice, slot }
export function faseMorte(m) {
  const fases = MORTE[CENA_DA_CAUSA[m.causa] || 'anjo'];
  let t = m.t;
  for (let i = 0; i < fases.length; i++) {
    if (t < fases[i].dur || i === fases.length - 1) return { fase: fases[i].fase, t, indice: i, slot: fases[i].slot ?? null };
    t -= fases[i].dur;
  }
}

// Comeca a morte (causa: 'queda', 'afogar', 'superficie', 'criatura', 'explosao'): conta a morte e trava o corpo;
// passoJogador conclui no checkpoint.
export function matarJogador(j, causa) {
  if (j.morrendo) return false;
  j.morrendo = { causa, cena: CENA_DA_CAUSA[causa] || 'anjo', t: 0, dur: duracaoMorte(causa) };
  j.mortes = (j.mortes || 0) + 1;
  j.causaMorte = causa;
  j.mortesPorCausa = { ...(j.mortesPorCausa || {}), [causa]: ((j.mortesPorCausa || {})[causa] || 0) + 1 };
  if (causa === 'queda') j.quedas++;
  else if (causa === 'criatura' || causa === 'explosao') j.danos = (j.danos || 0) + 1;
  Object.assign(j, { vx: 0, vy: 0, vz: 0, giro: 0, mergulho: null, deslize: 0, recupera: 0, golpeForte: 0, estado: 'morrendo' });
  return true;
}

function renascer(j) {
  Object.assign(j, { x: j.checkpoint.x, y: j.checkpoint.y, z: j.checkpoint.z, guinada: j.checkpoint.guinada,
    vx: 0, vy: 0, vz: 0, noChao: false, giro: 0, tipoPulo: null, morrendo: null, invulneravel: 1.5, mergulho: null, deslize: 0, recupera: 0, golpeForte: 0 });
}

export function criarJogador(spawn, cfg) {
  return {
    x: spawn.x, y: spawn.y, z: spawn.z,
    vx: 0, vy: 0, vz: 0,
    guinada: spawn.guinada || 0,          // radianos, 0 = olhando para +z
    noChao: false,
    estado: 'parado',
    tempoParado: 0,
    giro: 0,                              // segundos restantes do giro
    pulos: 0, giros: 0, quedas: 0,
    checkpoint: { x: spawn.x, y: spawn.y, z: spawn.z, guinada: spawn.guinada || 0 },
    cfg,
  };
}

// Direcao de entrada (analogico ou teclas) ja no plano do mundo: {x, z} com |d| <= 1.
// Aplica a zona morta do original (FUN_002b2558: 32 de 128, reescalando o resto para 0..1).
export function aplicarZonaMorta(dx, dz, zonaMorta) {
  const m = Math.hypot(dx, dz);
  if (m <= zonaMorta) return { x: 0, z: 0 };
  const k = Math.min(1, (m - zonaMorta) / (1 - zonaMorta)) / m;
  return { x: dx * k, z: dz * k };
}

function aproximar(atual, alvo, passoMax) {
  const d = alvo - atual;
  return Math.abs(d) <= passoMax ? alvo : atual + Math.sign(d) * passoMax;
}

// Golpe forte (joelhada / "super knee drop") e deslize (Atualizacao 30). Scripts do Crash (rm2 10/1): COM_CRASH_SUPER_KNEE_DROP_HANG
// (slot 27; anim por 0,2 s e fica no ar: estado 2 com timer 0,1 s), COM_CRASH_SUPER_KNEE_DROP (slot 28: cai), _LAND (slot 42; recupera:
// espera a anim acabar), COM_CRASH_BODYSLAM (slot 68) e COM_GENERIC_CHARACTER_RUN_TO_KNEE_SLIDE (slot 51) / KNEE_SLIDE_TO_CROUCH (53).
// O toque no alvo e o do slot do OBJETO atingido: 7 = golpe forte (reforcada, galinha POP, minhoca SLAMMED) e 9 = deslize/chute
// (reforcada, galinha POP). Velocidade da queda, alcance do impacto, duracao e velocidade do deslize: PROVISORIOS (sao parametros
// da instancia act_CRASH / codigo nativo nao lidos).
export const GOLPES = Object.freeze({ paira_s: 0.2, queda_m_s: 26, alcance_m: 1.6, janela_s: 0.3, recupera_s: 0.25,
  deslize_s: 0.7, deslize_m_s: 9, deslize_min_m_s: 4, altura_min_m: 0.6 });

function passoGolpes(j, entrada, dt, dir) {
  const k = GOLPES;
  if (j.golpeForte > 0) j.golpeForte = Math.max(0, j.golpeForte - dt);
  if (j.recupera > 0) j.recupera = Math.max(0, j.recupera - dt);
  if (j.deslize > 0) j.deslize = Math.max(0, j.deslize - dt);
  // golpe forte: agachar no ar (acima de altura_min do chao, nao dentro do giro)
  if (entrada.agachar && !j.noChao && !j.mergulho && j.alturaChao > k.altura_min_m && !(j.giro > 0)) {
    j.mergulho = { t: 0, fase: 'paira' };
    j.golpesFortes = (j.golpesFortes || 0) + 1;
    j.vy = 0; j.tipoPulo = null;
  }
  if (j.mergulho) {
    j.mergulho.t += dt;
    if (j.mergulho.fase === 'paira' && j.mergulho.t >= k.paira_s) { j.mergulho.fase = 'cai'; j.vy = -k.queda_m_s; }
    else if (j.mergulho.fase === 'cai') j.vy = -k.queda_m_s;
    else j.vy = 0;
    return;
  }
  // deslize: agachar correndo no chao
  if (entrada.agachar && j.noChao && !(j.deslize > 0) && !(j.recupera > 0) && Math.hypot(j.vx, j.vz) >= k.deslize_min_m_s) {
    j.deslize = k.deslize_s; j.deslizes = (j.deslizes || 0) + 1;
    j.guinada = Math.atan2(j.vx, j.vz);
  }
}

function pousarGolpeForte(j) {
  j.mergulho = null;
  j.golpeForte = GOLPES.janela_s;           // janela em que o impacto vale como toque "golpe forte" (slot 7) num raio
  j.recupera = GOLPES.recupera_s;
  j.impactos = (j.impactos || 0) + 1;
  j.impacto = { x: j.x, y: j.y, z: j.z, n: j.impactos };
}

// Toque que o Crash aplica a algo na posicao (x, y, z) (alvo de ~raio m), pela prioridade do original: golpe forte (slot 7, em
// queda ou na janela do impacto), deslize (9), giro (6), pulo em cima (5). null se nao ha toque. Usado por caixas e criaturas.
export function toqueDoJogador(j, x, y, z, { raioGiro = 1.3 } = {}) {
  const dh = Math.hypot(j.x - x, j.z - z), acima = j.y - y;
  if (j.mergulho?.fase === 'cai' && dh < 0.9 && acima > -0.3 && acima < 2.2) return 'golpe_forte';
  if (j.golpeForte > 0 && dh < GOLPES.alcance_m && Math.abs(acima) < 1.6) return 'golpe_forte';
  if (j.deslize > 0 && dh < 1.0 && Math.abs(acima) < 1.2) return 'deslizar';
  if (j.giro > 0 && dh < raioGiro && Math.abs(acima) < 2) return 'giro';
  if (!j.noChao && j.vy < 0 && !j.mergulho && dh < 0.9 && acima > 0.2 && acima < 1.6) return 'pulo';
  return null;
}

// Um passo de logica (dt em segundos). entrada = { x, z, pular (apertou), girar (apertou) }.
export function passoJogador(j, entrada, dt, mundo) {
  const c = j.cfg;
  if (j.morrendo) {                       // sem controle: so a linha do tempo da morte e depois o checkpoint
    j.morrendo.t += dt;
    j.estado = 'morrendo';
    if (j.morrendo.t >= j.morrendo.dur) { renascer(j); j.estado = 'parado'; }
    return j;
  }
  const dir = aplicarZonaMorta(entrada.x || 0, entrada.z || 0, c.zona_morta_analogico_fracao);
  const temDirecao = dir.x !== 0 || dir.z !== 0;

  // giro (acao principal): dura duracao_giro_s; pode comecar no chao ou no ar
  if (entrada.girar && j.giro <= 0) { j.giro = c.duracao_giro_s; j.giros++; }
  if (j.giro > 0) j.giro = Math.max(0, j.giro - dt);
  if (j.invulneravel > 0) j.invulneravel = Math.max(0, j.invulneravel - dt);
  // invencibilidade das 3 mascaras: ao acabar volta a 2 mascaras (PROVISORIO, como nos Crash anteriores)
  if (j.invencivel > 0) { j.invencivel = Math.max(0, j.invencivel - dt); if (j.invencivel === 0) j.aku = Math.min(j.aku || 0, 2); }

  // golpe forte e deslize (Atualizacao 30): ver GOLPES abaixo
  { const hb = mundo.chao(j.x, j.y + 0.1, j.z); j.alturaChao = hb === null ? 99 : j.y - hb; }
  passoGolpes(j, entrada, dt, dir);

  // pulo (FUN_001489d0, parametros da instancia act_CRASH): do chao = tipo 2 (13 m/s, g 37,6 ate o topo e 57,9
  // depois); apertar de novo no ar = pulo duplo, tipo 4 (16 m/s, g 64 / 73), uma vez por salto
  if (entrada.pular && !j.mergulho && !(j.deslize > 0 && !j.noChao) && (j.noChao || (j.tipoPulo === 'simples' && c.velocidade_pulo_duplo_m_s))) {
    j.deslize = 0;
    const duplo = !j.noChao;
    j.vy = duplo ? c.velocidade_pulo_duplo_m_s : c.velocidade_pulo_m_s;
    j.tipoPulo = duplo ? 'duplo' : 'simples';
    j.noChao = false;
    j.pulos++;
    if (duplo) j.pulosDuplos = (j.pulosDuplos || 0) + 1;
  }

  // horizontal: acelera ate velocidade_andar na direcao da entrada (mais devagar no ar)
  const acel = (j.noChao ? c.aceleracao_chao_m_s2 : c.aceleracao_ar_m_s2) * dt;
  // analogico pouco inclinado (< 0,6) caminha (velocidade medida na animacao WALK do original); senao corre
  const mag = Math.hypot(dir.x, dir.z);
  let vel = mag > 0 && mag < 0.6 && c.velocidade_caminhar_m_s ? c.velocidade_caminhar_m_s : c.velocidade_andar_m_s;
  // no ar, o pulo do original guarda a velocidade horizontal propria (parametro 15/19 = 8 m/s)
  if (!j.noChao && j.tipoPulo && c.velocidade_ar_m_s) vel = Math.max(Math.min(vel, c.velocidade_ar_m_s), Math.hypot(j.vx, j.vz));
  j.caminhando = j.noChao && mag > 0 && mag < 0.6 && !!c.velocidade_caminhar_m_s;
  if (j.mergulho) { j.vx = 0; j.vz = 0; }                                   // golpe forte: so desce
  else if (j.deslize > 0) { j.vx = Math.sin(j.guinada) * GOLPES.deslize_m_s; j.vz = Math.cos(j.guinada) * GOLPES.deslize_m_s; }   // deslize: direcao travada
  else if (j.recupera > 0) { j.vx = 0; j.vz = 0; }
  else {
    j.vx = aproximar(j.vx, mag > 0 ? dir.x / mag * vel : 0, acel);
    j.vz = aproximar(j.vz, mag > 0 ? dir.z / mag * vel : 0, acel);
    if (temDirecao) j.guinada = Math.atan2(dir.x, dir.z);
  }

  // vertical: durante o pulo, gravidade do tipo de pulo (subida ate o topo, descida depois: FUN_00148648/FUN_001488a8);
  // fora do pulo (caiu de uma borda), a do componente de fisica (-35, FUN_00151758). Limitada a queda maxima.
  if (!j.noChao) {
    let g = c.gravidade_m_s2;
    if (j.mergulho) g = 0;
    else if (j.tipoPulo === 'quique' && j.gQuique) g = j.gQuique;
    else if (j.tipoPulo === 'simples' && c.gravidade_pulo_subida_m_s2) g = j.vy > 0 ? c.gravidade_pulo_subida_m_s2 : c.gravidade_pulo_descida_m_s2;
    else if (j.tipoPulo === 'duplo' && c.gravidade_pulo_duplo_subida_m_s2) g = j.vy > 0 ? c.gravidade_pulo_duplo_subida_m_s2 : c.gravidade_pulo_duplo_descida_m_s2;
    j.vy = j.mergulho ? j.vy : Math.max(j.vy + g * dt, -c.velocidade_queda_max_m_s);
  }

  // movimento horizontal com parede. Com mundo.empurrar (cilindro do jogador contra os triangulos de parede proximos, faces,
  // arestas e quinas): subpassos de no maximo metade do raio (a 9 m/s e 60 Hz o passo e 0,15 m; quique/queda podem ser
  // maiores) e, em cada um, empurrao para fora das paredes + corte da velocidade contra a normal (desliza). Sem ele: o raio
  // unico antigo (mundo.parede), tenta o passo inteiro e depois cada eixo.
  const meio = j.y + c.altura_jogador_m * 0.5;
  const dx = j.vx * dt, dz = j.vz * dt;
  if (mundo.empurrar) {
    const r = c.raio_jogador_m, dist = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(dist / (r * 0.5)));
    for (let k = 0; k < n; k++) {
      const e = mundo.empurrar(j.x + dx / n, j.y, j.z + dz / n, r, c.altura_jogador_m, c.altura_degrau_m);
      j.x = e.x; j.z = e.z;
      if (e.colidiu) {
        const vn = j.vx * e.nx + j.vz * e.nz;
        if (vn < 0) { j.vx -= vn * e.nx; j.vz -= vn * e.nz; }
        j.colisoes = (j.colisoes || 0) + 1;
      }
    }
  } else {
    const mover = (mx, mz) => {
      const dist = Math.hypot(mx, mz);
      if (dist === 0) return true;
      if (mundo.parede && mundo.parede(j.x, meio, j.z, mx / dist, mz / dist, dist + c.raio_jogador_m)) return false;
      j.x += mx; j.z += mz;
      return true;
    };
    if (!mover(dx, dz)) {
      if (!mover(dx, 0)) j.vx = 0;
      if (!mover(0, dz)) j.vz = 0;
    }
  }

  // vertical com chao: procura o chao a partir de um degrau acima dos pes
  j.y += j.vy * dt;
  const h = mundo.chao(j.x, j.y + c.altura_degrau_m + Math.max(0, -j.vy * dt), j.z);
  if (h !== null && j.vy <= 0 && j.y <= h + (j.noChao ? c.altura_degrau_m : 0)) {
    const caiu = !j.noChao;
    j.y = h; j.vy = 0; j.noChao = true; j.tipoPulo = null;
    if (caiu && j.mergulho) pousarGolpeForte(j);
  } else if (j.noChao && (h === null || j.y - h > c.altura_degrau_m)) {
    j.noChao = false;                     // saiu da borda: comeca a cair
  }

  // queda para fora da fase (FUN_00151758: y < -120 dispara o evento 0xb) -> volta ao checkpoint
  if (j.y < c.queda_morte_y_m) matarJogador(j, 'queda');
  // superficie mortal (bit 9 dos flags + dano 100 na tabela do Default.rm2): tocar = morte. mundo.perigo(x, y, z) -> causa ('afogar' | 'superficie') ou null
  else if (mundo.perigo && mundo.perigo(j.x, j.y, j.z)) matarJogador(j, mundo.perigo(j.x, j.y, j.z));

  // estado (o ocioso vem do original: parado por mais de 0,35 s)
  const andandoRapido = Math.hypot(j.vx, j.vz) > 0.2;
  j.tempoParado = (!andandoRapido && !temDirecao && j.noChao) ? j.tempoParado + dt : 0;
  if (j.morrendo) j.estado = 'morrendo';
  else if (j.mergulho) j.estado = 'golpe_forte';
  else if (j.deslize > 0) j.estado = 'deslizando';
  else if (j.giro > 0) j.estado = 'girando';
  else if (!j.noChao) j.estado = j.vy > 0 ? 'pulando' : 'caindo';
  else if (andandoRapido) j.estado = 'andando';
  else j.estado = j.tempoParado > c.tempo_ocioso_s ? 'ocioso' : 'parado';
  return j;
}

// Quique em caixa (cmd 523 do original: gravidade propria e altura): sobe ate a altura com essa gravidade.
export function quicarJogador(j, altura, gravidade) {
  j.vy = Math.sqrt(2 * gravidade * altura);
  j.gQuique = -gravidade;
  j.tipoPulo = 'quique';
  j.noChao = false;
  j.quiques = (j.quiques || 0) + 1;
  return j;
}

// Dano (encostou numa criatura que ataca sem estar girando): perde a vida e volta ao checkpoint, como a queda.
// PROVISORIO: o efeito do ataque no original (Aku Aku, invencibilidade, animacao de morte) ainda nao foi lido.
// Mascara Aku Aku (caixa AKUAKU, cmd 8): cada uma absorve um dano e da 1,5 s sem dano (PROVISORIO).
export function ferirJogador(j, causa = 'criatura') {
  if (j.morrendo) return false;
  if ((j.invulneravel || 0) > 0 || (j.invencivel || 0) > 0) return false;
  if ((j.aku || 0) > 0) { j.aku--; j.invulneravel = 1.5; j.akuAbsorvidos = (j.akuAbsorvidos || 0) + 1; return false; }
  matarJogador(j, causa);
  return true;
}

// Aku Aku (caixa AKUAKU: cmd 8 = dar item; ate 3 mascaras). A 3a da invencibilidade temporaria (PROVISORIO: 20 s; a
// duracao e o efeito do original sao codigo nativo - o script COM_AKUMASK_DEFAULT so chama os comandos 645/655).
export const DURACAO_INVENCIVEL_S = 20;
export function darAku(j, n = 1) {
  const antes = j.aku || 0;
  j.aku = Math.min(3, antes + n);
  if (j.aku === 3 && antes < 3) j.invencivel = DURACAO_INVENCIVEL_S;
  j.akuPegos = (j.akuPegos || 0) + (j.aku - antes);
  return j.aku - antes;
}

// Resumo para window.__CEW_ESTADO (o que os testes de marco observam).
export function resumoJogador(j) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return { x: r(j.x), y: r(j.y), z: r(j.z), vy: r(j.vy), guinada: r(j.guinada), noChao: j.noChao, estado: j.estado,
    mortes: j.mortes || 0, mortesPorCausa: j.mortesPorCausa || {}, causaMorte: j.causaMorte || null, morrendo: j.morrendo ? { causa: j.morrendo.causa, cena: j.morrendo.cena, t: r(j.morrendo.t), dur: r(j.morrendo.dur), fase: faseMorte(j.morrendo).fase } : null,
    pulos: j.pulos, pulosDuplos: j.pulosDuplos || 0, danos: j.danos || 0, aku: j.aku || 0, invencivel: Math.round((j.invencivel || 0) * 100) / 100, akuAbsorvidos: j.akuAbsorvidos || 0, quiques: j.quiques || 0, tipoPulo: j.tipoPulo || null, giros: j.giros, quedas: j.quedas, colisoes: j.colisoes || 0 };
}
