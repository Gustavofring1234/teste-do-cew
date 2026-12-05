// Chefe da bossarea ("mechabandicoot miniboss", Cortex em cima da prancha) - nucleo sem motor, testavel em Node.
//
// EVIDENCIA (scripts 10/1 do bossarea.rm2, objetos act_CORTEX_TRAINING_MINIBOSS 594, CORTEX_BOMB 598, CORTEX_CHARGED_SHOT 600):
//  - contador 1 do chefe = fase/golpes: comeca em 1 (SetCounter 8>>3) e cada golpe (script DAMAGED, slot 2) soma 1; MINIBOSS_START
//    escolhe PHASE_1/2/3 (estados 7/8/9) por cond92 p=1 l=1/2/3 e, com 4 (cond92 l=4), vai ao estado de derrota (19, cutscene
//    E3/CLOTHES_CS). Logo: 3 fases e o 4o golpe vence.
//  - cada fase roda ondas de ataque: ATTACKWAVE_BOMBS (LAUNCH_BOMB: preparo cond5 0,25 s, depois lanca; fim da onda quando o
//    contador 3 passa de 4,5 -> 5 bombas, e de 7,5 -> 8 bombas na 2a sequencia), ATTACKWAVE_CHARGE (LAUNCH_PROJECTILE: 1,25 s de
//    carga e o tiro; o tiro tem o script CORTEX_CHARGED_SHOT_SPUN_INTO: girar nele o devolve), ATTACKWAVE_STRAFE (laser: cria um
//    objeto a cada 0,08 s ate o contador passar de 25, 0,063 s ate 50). PHASE_1: strafe e carga; PHASE_2/3: bombas, strafe, carga.
//  - arena (rotas da instancia 5 da camada 0): centro (-2,6; -16,92; -3,33) no pedaco, 8 pontos de piso a 5,9 m do centro e 28
//    pontos de voo do chefe em circulo de 13,6 m a 5,2 m acima do piso; o chefe so se move entre esses pontos (TELEPORT apos o golpe).
//  - SPUN (slot 6) do chefe e DAMAGED (slot 2): o golpe vem do tiro devolvido; apos o golpe o chefe teleporta (TELEPORT).
// PROVISORIO (codigo nativo/mensagens entre objetos nao lidos): velocidades e tempos de voo, raios de dano, intervalos entre
// ataques, o desenho do laser (o original usa os objetos MINIBOSS_LASER/CROSSHAIR), a ordem exata das ondas e a parte do
// Mecha-Bandicoot (objeto 626: serra, foguetes, pulo) - o modelo/animacoes dele ja aparecem (jogo.js), as regras nao.

export const CHEFE = {
  golpesParaVencer: 4,       // cond92 p=1 l=4
  contadorInicial: 1,        // SetCounter 8 (>>3)
  bombasOnda1: 5,            // contador 3 > 4,5
  bombasOnda2: 8,            // contador 3 > 7,5
  preparoBomba_s: 0.25,      // LAUNCH_BOMB cond5 0,25
  cargaTiro_s: 1.25,         // LAUNCH_PROJECTILE cond5 1,25
  intervaloLaser_s: 0.08,    // ATTACKWAVE_STRAFE cond5 0,08
  passosLaser: 25,           // contador 3 > 25
  // --- PROVISORIO
  intro_s: 2.5,
  voo_bomba_s: 1.3, explode_bomba_s: 0.45, raio_bomba_m: 2.2, intervalo_bomba_s: 0.9,
  vel_tiro_m_s: 11, vel_tiro_devolvido_m_s: 20, raio_tiro_m: 1.0, alcance_giro_m: 2.4,
  alcance_giro_bomba_m: 1.6,
  laser_atraso_s: 0.6, laser_dura_s: 0.5, laser_raio_m: 1.1, vel_mira_m_s: 6.5,
  pausa_s: [1.6, 1.2, 0.9],  // entre ataques, por fase
  teleporta_s: 2.5,
  vel_anel_m_s: 5,
  gatilho_raio_m: 15,
  derrota_s: 5,
};

// ordem das ondas por fase (PHASE_1: strafe e carga; PHASE_2/3: bombas, strafe, carga)
export const ONDAS = [['strafe', 'carga', 'bombas'], ['bombas', 'strafe', 'carga'], ['bombas', 'strafe', 'carga']];

export function criarChefe({ centro, anel, piso, rand = Math.random }) {
  return {
    estado: 'espera', t: 0, golpes: 0, fase: 0,       // fase 0..2 = PHASE_1..3 (contador 1 - 1)
    centro, anel, piso, rand,
    pos: { x: anel[0].x, y: anel[0].y, z: anel[0].z }, iAnel: 0, alvoAnel: 0,
    onda: 0, ataque: null, bombas: [], tiro: null, zonas: [], mira: null, imune: 0,
    contadores: { bombasLancadas: 0 },
    eventos: [],
  };
}

const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function anelMaisLonge(c, p) {
  let m = 0, d = -1;
  c.anel.forEach((q, i) => { const k = dist2d(q, p); if (k > d) { d = k; m = i; } });
  return m;
}
function anelMaisPerto(c, p) {
  let m = 0, d = Infinity;
  c.anel.forEach((q, i) => { const k = dist2d(q, p); if (k < d) { d = k; m = i; } });
  return m;
}

function novoAtaque(c, nome) {
  c.ataque = { nome, t: 0, n: 0, lancadas: 0, estagio: 0, alvo: null };
  c.eventos.push({ tipo: 'ataque', nome });
}

// o Crash morreu: a luta recomeca do zero (volta a esperar o Crash entrar na arena; PROVISORIO: o original nao foi lido)
export function reiniciarChefe(c) {
  c.estado = 'espera'; c.t = 0; c.golpes = 0; c.fase = 0; c.onda = 0; c.ataque = null; c.bombas.length = 0; c.zonas.length = 0;
  c.tiro = null; c.mira = null; c.imune = 0; c.teleportou = false; c.iAnel = 0; c.alvoAnel = 0;
  c.pos = { x: c.anel[0].x, y: c.anel[0].y, z: c.anel[0].z };
  c.reinicios = (c.reinicios || 0) + 1;
  c.eventos.push({ tipo: 'reiniciada' });
}

// um golpe no chefe (o tiro devolvido o atinge): fase +1, teleporta; o 4o golpe vence
export function golpeNoChefe(c) {
  if (c.estado === 'derrotado' || c.imune > 0) return false;
  c.golpes++;
  c.eventos.push({ tipo: 'golpe', golpes: c.golpes });
  c.tiro = null; c.bombas.length = 0; c.zonas.length = 0; c.mira = null; c.ataque = null;
  if (c.golpes >= CHEFE.golpesParaVencer) { c.estado = 'derrotado'; c.t = 0; c.eventos.push({ tipo: 'derrotado' }); return true; }
  c.fase = Math.min(2, c.golpes);   // contador 1 = 1 + golpes -> PHASE_(1 + golpes)
  c.estado = 'dano'; c.t = 0; c.imune = CHEFE.teleporta_s;
  return true;
}

// j = {x, y, z, giro (>0 girando), morrendo}; ev: lista de eventos para o jogo (ferir, som, particulas)
export function passoChefe(c, j, dt) {
  c.eventos.length = 0;
  c.t += dt;
  if (c.imune > 0) c.imune = Math.max(0, c.imune - dt);
  const girando = j.giro > 0;
  const crash = { x: j.x, y: j.y, z: j.z };
  // --- movimento no anel (voa ate o ponto alvo pelo circulo) e olha o Crash
  const moverAnel = () => {
    const alvo = c.anel[c.alvoAnel];
    const dx = alvo.x - c.pos.x, dz = alvo.z - c.pos.z, dy = alvo.y - c.pos.y, d = Math.hypot(dx, dz, dy);
    if (d < 0.05) { c.iAnel = c.alvoAnel; return; }
    const p = Math.min(d, CHEFE.vel_anel_m_s * dt);
    c.pos.x += dx / d * p; c.pos.z += dz / d * p; c.pos.y += dy / d * p;
  };
  c.olhar = Math.atan2(crash.x - c.pos.x, crash.z - c.pos.z);

  if (c.estado === 'espera') {
    if (j.morrendo) return c.eventos;
    if (dist2d(c.centro, crash) < CHEFE.gatilho_raio_m && Math.abs(crash.y - c.piso) < 4 && !j.morrendo) { c.estado = 'intro'; c.t = 0; c.eventos.push({ tipo: 'inicio' }); }
    return c.eventos;
  }
  if (j.morrendo && c.estado !== 'derrotado') { reiniciarChefe(c); return c.eventos; }   // o Crash morreu: a luta recomeca
  if (c.estado === 'intro') {   // JUMP_ON_HOVERBOARD
    moverAnel();
    if (c.t >= CHEFE.intro_s) { c.estado = 'pausa'; c.t = 0; }
    return c.eventos;
  }
  if (c.estado === 'derrotado') {
    c.pos.y += 0 ; return c.eventos;
  }
  if (c.estado === 'dano') {   // TELEPORT: some, reaparece no ponto mais longe do Crash
    if (c.t < 0.5) return c.eventos;
    if (!c.teleportou) { c.alvoAnel = anelMaisLonge(c, crash); const q = c.anel[c.alvoAnel]; c.pos = { x: q.x, y: q.y, z: q.z }; c.iAnel = c.alvoAnel; c.teleportou = true; c.eventos.push({ tipo: 'teleporta' }); }
    if (c.t >= CHEFE.teleporta_s) { c.teleportou = false; c.estado = 'pausa'; c.t = 0; c.onda = 0; }
    return c.eventos;
  }

  if (c.estado === 'pausa') {
    // desliza pelo anel durante a pausa, para a posicao mais perto do Crash (nao muito)
    if (c.t < 0.1) c.alvoAnel = (c.iAnel + 3 + Math.floor(c.rand() * 3)) % c.anel.length;
    moverAnel();
    if (!j.morrendo && c.t >= CHEFE.pausa_s[c.fase]) {
      const lista = ONDAS[c.fase];
      novoAtaque(c, lista[c.onda % lista.length]); c.onda++;
      c.estado = 'ataque'; c.t = 0;
    }
  } else if (c.estado === 'ataque') {
    atacar(c, j, crash, dt, girando);
  }
  // --- projeteis
  atualizarProjeteis(c, j, crash, dt, girando);
  return c.eventos;
}

function atacar(c, j, crash, dt, girando) {
  const a = c.ataque;
  a.t += dt;
  if (a.nome === 'bombas') {
    // LAUNCH_BOMB: preparo 0,25 s e lanca; onda de 5 bombas (fase 1) ou 8 (fases 2 e 3)
    const total = c.fase === 0 ? CHEFE.bombasOnda1 : CHEFE.bombasOnda2;
    const quando = a.lancadas * CHEFE.intervalo_bomba_s + CHEFE.preparoBomba_s;
    if (a.lancadas < total && a.t >= quando) {
      // mira no Crash com antecipacao curta (segue o movimento)
      const dx = (j.vx || 0) * CHEFE.voo_bomba_s * 0.6, dz = (j.vz || 0) * CHEFE.voo_bomba_s * 0.6;
      const alvo = { x: crash.x + dx + (c.rand() - 0.5) * 1.2, y: c.piso, z: crash.z + dz + (c.rand() - 0.5) * 1.2 };
      c.bombas.push({ x: c.pos.x, y: c.pos.y, z: c.pos.z, ox: c.pos.x, oy: c.pos.y, oz: c.pos.z, alvo, t: 0, estado: 'voo', explodiu: false });
      a.lancadas++; c.contadores.bombasLancadas++;
      c.eventos.push({ tipo: 'bomba_lancada' });
    }
    if (a.lancadas >= total && c.bombas.every((b) => b.estado === 'fim')) fimAtaque(c);
  } else if (a.nome === 'carga') {
    // LAUNCH_PROJECTILE: 1,25 s de carga e o tiro (so um por onda, como a sequencia CHARGE: criar -> esperar -> fim)
    if (a.estagio === 0 && a.t >= CHEFE.cargaTiro_s) {
      const dx = crash.x - c.pos.x, dz = crash.z - c.pos.z, d = Math.hypot(dx, dz) || 1;
      c.tiro = { x: c.pos.x, y: c.pos.y, z: c.pos.z, vx: dx / d * CHEFE.vel_tiro_m_s, vz: dz / d * CHEFE.vel_tiro_m_s, vy: (crash.y + 0.9 - c.pos.y) / (d / CHEFE.vel_tiro_m_s), devolvido: false, t: 0 };
      a.estagio = 1; c.eventos.push({ tipo: 'tiro_lancado' });
    }
    if (a.estagio === 1 && !c.tiro) fimAtaque(c);
  } else if (a.nome === 'strafe') {
    // mira (CROSSHAIR) persegue o Crash e a cada 0,08 s deixa uma zona de laser (armada apos laser_atraso_s)
    if (!c.mira) c.mira = { x: crash.x, z: crash.z, t: 0, passos: 0, prox: 0 };
    const m = c.mira; m.t += dt;
    const dx = crash.x - m.x, dz = crash.z - m.z, d = Math.hypot(dx, dz) || 1, p = Math.min(d, CHEFE.vel_mira_m_s * dt);
    m.x += dx / d * p; m.z += dz / d * p;
    // limita a mira ao raio da arena
    const rx = m.x - c.centro.x, rz = m.z - c.centro.z, rr = Math.hypot(rx, rz);
    if (rr > 10) { m.x = c.centro.x + rx / rr * 10; m.z = c.centro.z + rz / rr * 10; }
    if (m.t >= m.prox && m.passos < CHEFE.passosLaser * (c.fase + 1) / (c.fase === 0 ? 1.5 : 1)) {
      c.zonas.push({ x: m.x, z: m.z, t: 0, ferido: false });
      m.passos++; m.prox += CHEFE.intervaloLaser_s * 3;
      c.eventos.push({ tipo: 'laser_zona' });
    }
    if (m.passos >= CHEFE.passosLaser * (c.fase + 1) / (c.fase === 0 ? 1.5 : 1) && c.zonas.every((z) => z.t > CHEFE.laser_atraso_s + CHEFE.laser_dura_s)) { c.mira = null; fimAtaque(c); }
  }
}
function fimAtaque(c) { c.ataque = null; c.estado = 'pausa'; c.t = 0; c.eventos.push({ tipo: 'fim_ataque' }); }

function atualizarProjeteis(c, j, crash, dt, girando) {
  // bombas: arco ate o alvo; ao cair, explodem apos explode_bomba_s; girar perto desvia a bomba (DAMAGED slot 6) e a explode longe
  for (const b of c.bombas) {
    b.t += dt;
    if (b.estado === 'voo') {
      const k = Math.min(1, b.t / CHEFE.voo_bomba_s);
      b.x = b.ox + (b.alvo.x - b.ox) * k; b.z = b.oz + (b.alvo.z - b.oz) * k;
      b.y = b.oy + (b.alvo.y - b.oy) * k + Math.sin(k * Math.PI) * 4;
      if (girando && Math.hypot(b.x - crash.x, b.y - (crash.y + 0.8), b.z - crash.z) < CHEFE.alcance_giro_bomba_m) { b.estado = 'rebatida'; b.t = 0; b.vx = (b.x - crash.x) * 6; b.vz = (b.z - crash.z) * 6; c.eventos.push({ tipo: 'bomba_rebatida', x: b.x, y: b.y, z: b.z }); }
      else if (k >= 1) { b.estado = 'pousada'; b.t = 0; b.y = c.piso + 0.3; }
    } else if (b.estado === 'rebatida') {
      b.x += b.vx * dt; b.z += b.vz * dt; b.y += 3 * dt;
      if (b.t > 0.5) { b.estado = 'fim'; c.eventos.push({ tipo: 'explosao', x: b.x, y: b.y, z: b.z, inofensiva: true }); }
    } else if (b.estado === 'pousada') {
      if (girando && Math.hypot(b.x - crash.x, b.z - crash.z) < CHEFE.alcance_giro_bomba_m) { b.estado = 'rebatida'; b.t = 0; b.vx = (b.x - crash.x) * 6; b.vz = (b.z - crash.z) * 6; c.eventos.push({ tipo: 'bomba_rebatida', x: b.x, y: b.y, z: b.z }); }
      else if (b.t >= CHEFE.explode_bomba_s) {
        b.estado = 'fim';
        c.eventos.push({ tipo: 'explosao', x: b.x, y: b.y, z: b.z });
        if (!j.morrendo && Math.hypot(b.x - crash.x, b.z - crash.z) < CHEFE.raio_bomba_m && crash.y - c.piso < 1.6) c.eventos.push({ tipo: 'ferir', causa: 'explosao' });
      }
    }
  }
  c.bombas = c.bombas.filter((b) => b.estado !== 'fim');
  // tiro carregado
  const s = c.tiro;
  if (s) {
    s.t += dt;
    if (!s.devolvido) {
      s.x += s.vx * dt; s.y += (s.vy || 0) * dt; s.z += s.vz * dt;
      const dC = Math.hypot(s.x - crash.x, s.y - (crash.y + 0.9), s.z - crash.z);
      if (girando && dC < CHEFE.alcance_giro_m) {   // SPUN_INTO: devolve para o chefe
        s.devolvido = true; s.t = 0; c.eventos.push({ tipo: 'tiro_devolvido' });
      } else if (dC < CHEFE.raio_tiro_m + 0.35) {
        c.tiro = null; c.eventos.push({ tipo: 'explosao', x: s.x, y: s.y, z: s.z });
        if (!j.morrendo) c.eventos.push({ tipo: 'ferir', causa: 'explosao' });
      } else if (s.t > 6 || dist2d(s, c.centro) > 30) { c.tiro = null; }
    } else {
      const dx = c.pos.x - s.x, dy = c.pos.y - s.y, dz = c.pos.z - s.z, d = Math.hypot(dx, dy, dz) || 1, p = CHEFE.vel_tiro_devolvido_m_s * dt;
      s.x += dx / d * p; s.y += dy / d * p; s.z += dz / d * p;
      if (d < 1.6) { c.tiro = null; c.eventos.push({ tipo: 'explosao', x: s.x, y: s.y, z: s.z, inofensiva: true }); golpeNoChefe(c); }
    }
  }
  // zonas de laser
  for (const z of c.zonas) {
    z.t += dt;
    if (!z.ferido && z.t >= CHEFE.laser_atraso_s && z.t <= CHEFE.laser_atraso_s + CHEFE.laser_dura_s && !j.morrendo && Math.hypot(z.x - crash.x, z.z - crash.z) < CHEFE.laser_raio_m && crash.y - c.piso < 1.5) {
      z.ferido = true; c.eventos.push({ tipo: 'ferir', causa: 'explosao' });
    }
  }
  c.zonas = c.zonas.filter((z) => z.t <= CHEFE.laser_atraso_s + CHEFE.laser_dura_s + 0.2);
}

// arena a partir das posicoes (no mundo) das rotas da instancia do chefe: o centro e o ponto 9 (piso, meio da arena); os
// pontos de voo sao os que ficam de 13 a 14,5 m do centro e 4,5 a 6 m acima do piso (28 no bossarea)
export function arenaDasPosicoes(centroPiso, posicoes) {
  const anel = posicoes.filter((p) => { const d = Math.hypot(p.x - centroPiso.x, p.z - centroPiso.z), h = p.y - centroPiso.y; return d >= 13 && d <= 14.5 && h >= 4.2 && h <= 6.2; });
  anel.sort((a, b) => Math.atan2(a.x - centroPiso.x, a.z - centroPiso.z) - Math.atan2(b.x - centroPiso.x, b.z - centroPiso.z));
  return anel;
}
