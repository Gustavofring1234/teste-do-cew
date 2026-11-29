// Nucleo do jogador (skill 10): regras SEM motor grafico, testaveis em Node (tests/nucleo_node.mjs).
// Constantes em web/dados/configuracoes.json, cada uma com evidencia no codigo original ou marcada provisoria:
//   gravidade -35 m/s2 (FUN_00151758), queda abaixo de y=-120 (FUN_00151758, evento 0xb),
//   ocioso apos 0,35 s parado (FUN_00151758), zona morta do analogico 0,25 (FUN_002b2558).
// O mundo entra por duas funcoes injetadas (o motor responde com raios contra a malha da fase):
//   mundo.chao(x, yTopo, z) -> altura do chao abaixo de yTopo, ou null se nao houver;
//   mundo.parede(x, y, z, dx, dz, distancia) -> true se houver parede no caminho.

export const ESTADOS = Object.freeze(['parado', 'andando', 'ocioso', 'pulando', 'caindo', 'girando']);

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

// Um passo de logica (dt em segundos). entrada = { x, z, pular (apertou), girar (apertou) }.
export function passoJogador(j, entrada, dt, mundo) {
  const c = j.cfg;
  const dir = aplicarZonaMorta(entrada.x || 0, entrada.z || 0, c.zona_morta_analogico_fracao);
  const temDirecao = dir.x !== 0 || dir.z !== 0;

  // giro (acao principal): dura duracao_giro_s; pode comecar no chao ou no ar
  if (entrada.girar && j.giro <= 0) { j.giro = c.duracao_giro_s; j.giros++; }
  if (j.giro > 0) j.giro = Math.max(0, j.giro - dt);
  if (j.invulneravel > 0) j.invulneravel = Math.max(0, j.invulneravel - dt);

  // pulo (FUN_001489d0, parametros da instancia act_CRASH): do chao = tipo 2 (13 m/s, g 37,6 ate o topo e 57,9
  // depois); apertar de novo no ar = pulo duplo, tipo 4 (16 m/s, g 64 / 73), uma vez por salto
  if (entrada.pular && (j.noChao || (j.tipoPulo === 'simples' && c.velocidade_pulo_duplo_m_s))) {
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
  j.vx = aproximar(j.vx, mag > 0 ? dir.x / mag * vel : 0, acel);
  j.vz = aproximar(j.vz, mag > 0 ? dir.z / mag * vel : 0, acel);
  if (temDirecao) j.guinada = Math.atan2(dir.x, dir.z);

  // vertical: durante o pulo, gravidade do tipo de pulo (subida ate o topo, descida depois: FUN_00148648/FUN_001488a8);
  // fora do pulo (caiu de uma borda), a do componente de fisica (-35, FUN_00151758). Limitada a queda maxima.
  if (!j.noChao) {
    let g = c.gravidade_m_s2;
    if (j.tipoPulo === 'quique' && j.gQuique) g = j.gQuique;
    else if (j.tipoPulo === 'simples' && c.gravidade_pulo_subida_m_s2) g = j.vy > 0 ? c.gravidade_pulo_subida_m_s2 : c.gravidade_pulo_descida_m_s2;
    else if (j.tipoPulo === 'duplo' && c.gravidade_pulo_duplo_subida_m_s2) g = j.vy > 0 ? c.gravidade_pulo_duplo_subida_m_s2 : c.gravidade_pulo_duplo_descida_m_s2;
    j.vy = Math.max(j.vy + g * dt, -c.velocidade_queda_max_m_s);
  }

  // movimento horizontal com parede: tenta o passo inteiro, depois cada eixo (desliza na parede)
  const meio = j.y + c.altura_jogador_m * 0.5;
  const mover = (dx, dz) => {
    const dist = Math.hypot(dx, dz);
    if (dist === 0) return true;
    if (mundo.parede && mundo.parede(j.x, meio, j.z, dx / dist, dz / dist, dist + c.raio_jogador_m)) return false;
    j.x += dx; j.z += dz;
    return true;
  };
  const dx = j.vx * dt, dz = j.vz * dt;
  if (!mover(dx, dz)) {
    if (!mover(dx, 0)) j.vx = 0;
    if (!mover(0, dz)) j.vz = 0;
  }

  // vertical com chao: procura o chao a partir de um degrau acima dos pes
  j.y += j.vy * dt;
  const h = mundo.chao(j.x, j.y + c.altura_degrau_m + Math.max(0, -j.vy * dt), j.z);
  if (h !== null && j.vy <= 0 && j.y <= h + (j.noChao ? c.altura_degrau_m : 0)) {
    j.y = h; j.vy = 0; j.noChao = true; j.tipoPulo = null;
  } else if (j.noChao && (h === null || j.y - h > c.altura_degrau_m)) {
    j.noChao = false;                     // saiu da borda: comeca a cair
  }

  // queda para fora da fase (FUN_00151758: y < -120 dispara o evento 0xb) -> volta ao checkpoint
  if (j.y < c.queda_morte_y_m) {
    Object.assign(j, { x: j.checkpoint.x, y: j.checkpoint.y, z: j.checkpoint.z, guinada: j.checkpoint.guinada,
      vx: 0, vy: 0, vz: 0, noChao: false, giro: 0, tipoPulo: null });
    j.quedas++;
  }

  // estado (o ocioso vem do original: parado por mais de 0,35 s)
  const andandoRapido = Math.hypot(j.vx, j.vz) > 0.2;
  j.tempoParado = (!andandoRapido && !temDirecao && j.noChao) ? j.tempoParado + dt : 0;
  if (j.giro > 0) j.estado = 'girando';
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
export function ferirJogador(j) {
  if ((j.invulneravel || 0) > 0) return false;
  if ((j.aku || 0) > 0) { j.aku--; j.invulneravel = 1.5; return false; }
  Object.assign(j, { x: j.checkpoint.x, y: j.checkpoint.y, z: j.checkpoint.z, guinada: j.checkpoint.guinada,
    vx: 0, vy: 0, vz: 0, noChao: false, giro: 0, tipoPulo: null });
  j.danos = (j.danos || 0) + 1;
  j.invulneravel = 1.5;
  return true;
}

// Resumo para window.__CEW_ESTADO (o que os testes de marco observam).
export function resumoJogador(j) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return { x: r(j.x), y: r(j.y), z: r(j.z), vy: r(j.vy), guinada: r(j.guinada), noChao: j.noChao, estado: j.estado,
    pulos: j.pulos, pulosDuplos: j.pulosDuplos || 0, danos: j.danos || 0, aku: j.aku || 0, quiques: j.quiques || 0, tipoPulo: j.tipoPulo || null, giros: j.giros, quedas: j.quedas };
}
