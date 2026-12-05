// Mecanismos do percurso praia -> pier -> hub (huba..hubd, highpath) (Atualizacao 30). SEM motor grafico, testaveis em Node
// (tests/hub_node.mjs). Todos sao modelos de gameplay PROVISORIOS: os scripts (rm2 10/1) usam comandos nativos nao lidos (12 =
// movimento por quadros-chave, 65/54 = mensagens, 40/41 = movimento ate o no da rota) e as animacoes dos modelos rigidos nao existem;
// o que vem dos DADOS esta marcado "evidencia". Cada mecanismo e um objeto simples { tipo, ... } atualizado por passoMecanismos.
//
//   plataforma  (TRAINING_PATH_PLATFORM2, highpath, COM_GENERIC_PLATFORM_RISE no slot 5 = pular em cima): sobe quando o Crash pisa.
//               evidencia: modelo = coluna de 3,7 x 3,7 m e 14,4 m ABAIXO da origem (topo = origem); floats da instancia
//               [1, 0,3, 0, 20, 20, -16]: a subida de 20 m e PROVISORIA (interpretacao dos floats), velocidade 4 m/s tambem.
//   pendulo     (TRAINING_SWINGING_LOG, hubb/highpath): tora de 5,5 x 2 m presa por cordas (modelo de y = -8,3 a 0, pivo na origem);
//               balanca; encostar fere (slot 3 = COM_TRAINING_SWINGING_LOG_IMPACT, toca os sons 40/637). Amplitude 50 graus e periodo
//               4 s PROVISORIOS (o script usa o cmd 12, quadros-chave nativos). Eixo = X local (perpendicular a tora).
//   tora_queda  (TRAINING_FALLING_LOG, hubb): tronco de 16,5 m em pe; COM_TRAINING_FALLING_LOG_DAMAGED (slot 2 = HIT_RADIUS, cond 611)
//               cai quando uma explosao (nitro ligado ao detonador / TNT) acontece perto (evidencia: o nitro ligado ao detonador esta a
//               2,6 m da tora 4; um TNT a 2,3 m da tora 5). Cai para o lado oposto a explosao (PROVISORIO) e fica deitada como ponte.
//   piranha     (PIRANHAPLANT, highpath/hubb): planta fixa; morde quem chega perto (raio 1,4 m) e cospe uma bola (PIRANHAPLANT_SPITBALL)
//               a 5,5-14 m (evidencia: cond 517 = 30 / 200 / 450 de distancia^2 nos estados do script); giro/golpe forte/deslize a matam.

export const RAIO_PIRANHA = { morde_m: 1.4, cospe_min_m: 5.5, cospe_max_m: 14 };
export const PLATAFORMA = { subida_m: 20, vel_m_s: 4 };
export const PENDULO = { amplitude_graus: 50, periodo_s: 4, tora: { meiaX: 2.8, meiaZ: 1.0, y0: -8.3, y1: -6.3 }, raio_jogador_m: 0.4 };
export const TORA = { altura_m: 16.45, meia_largura_m: 2.0, topo_deitada_m: 1.2, alcance_explosao_m: 4.5, g_ang: 2.2 };
export const BOLA = { vel_m_s: 8, raio_m: 0.6, intervalo_s: 3, vida_s: 4 };

const rad = (g) => (g * Math.PI) / 180;

export function criarPlataforma({ x, y, z, meiaX = 1.83, meiaZ = 1.83, subida = PLATAFORMA.subida_m, vel = PLATAFORMA.vel_m_s }) {
  return { tipo: 'plataforma', x, y0: y, y, z, meiaX, meiaZ, subida, vel, estado: 'parada', dy: 0 };
}
export function criarPendulo({ x, y, z, guinada = 0, fase = 0 }) {
  return { tipo: 'pendulo', x, y, z, guinada, t: fase, ang: 0, batidas: 0, recente: 0 };
}
export function criarToraQueda({ x, y, z, altura = TORA.altura_m }) {
  return { tipo: 'tora_queda', x, y, z, altura, estado: 'em_pe', ang: 0, w: 0, dx: 0, dz: 0 };
}
export function criarPiranha({ x, y, z }) {
  return { tipo: 'piranha', x, y, z, morta: false, ataca: 0, bola: 0, mordidas: 0, tiros: 0 };
}

// ponto do mundo -> sistema local do pendulo (pivo na origem, guinada em Y, balanco em X)
function noPendulo(p, jx, jy, jz) {
  const dx = jx - p.x, dy = jy - p.y, dz = jz - p.z, c = Math.cos(p.guinada), s = Math.sin(p.guinada);
  // R_y(guinada)^-1: gira o vetor por -guinada
  const lx = c * dx - s * dz, lz = s * dx + c * dz;
  // R_x(ang)^-1
  const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
  return { x: lx, y: ca * dy + sa * lz, z: -sa * dy + ca * lz };
}
export function peDaTora(p) { return { x: p.x + p.dx * p.altura * Math.sin(p.ang), z: p.z + p.dz * p.altura * Math.sin(p.ang), y: p.y + p.altura * Math.cos(p.ang) }; }

// Um passo. j = jogador do nucleo; ev = { explosoes: [{x,y,z}] } deste quadro. Retorna { ferir, carregou, eventos: [...] }.
export function passoMecanismos(lista, j, dt, ev = {}) {
  const out = { ferir: false, carregou: 0, eventos: [] };
  for (const m of lista) {
    if (m.tipo === 'plataforma') {
      const noTopo = m.suporta?.(j) ?? (Math.abs(j.x - m.x) < m.meiaX && Math.abs(j.z - m.z) < m.meiaZ && Math.abs(j.y - m.y) < 0.35 && j.noChao);
      if (m.estado === 'parada' && noTopo) { m.estado = 'subindo'; out.eventos.push({ tipo: 'plataforma_sobe', m }); }
      if (m.estado === 'subindo') {
        const passo = Math.min(m.vel * dt, m.subida - m.dy);
        m.dy += passo; m.y = m.y0 + m.dy;
        if (noTopo) { j.y += passo; out.carregou += passo; }
        if (m.dy >= m.subida - 1e-6) { m.dy = m.subida; m.y = m.y0 + m.subida; m.estado = 'em_cima'; out.eventos.push({ tipo: 'plataforma_chegou', m }); }
      }
    } else if (m.tipo === 'pendulo') {
      m.t += dt;
      m.ang = rad(PENDULO.amplitude_graus) * Math.sin((2 * Math.PI * m.t) / PENDULO.periodo_s);
      if (m.recente > 0) m.recente -= dt;
      const p = noPendulo(m, j.x, j.y + 0.5, j.z), k = PENDULO.tora, r = PENDULO.raio_jogador_m;
      if (!j.morrendo && p.x > -k.meiaX - r && p.x < k.meiaX + r && p.y > k.y0 - r && p.y < k.y1 + r && p.z > -k.meiaZ - r && p.z < k.meiaZ + r && m.recente <= 0) {
        m.recente = 1.5; m.batidas++; out.ferir = true; out.eventos.push({ tipo: 'pendulo_bate', m });
      }
    } else if (m.tipo === 'tora_queda') {
      if (m.estado === 'em_pe') {
        for (const e of ev.explosoes || []) {
          const d = Math.hypot(e.x - m.x, e.z - m.z);
          if (d < TORA.alcance_explosao_m && Math.abs(e.y - m.y) < 4) {
            const l = d || 1;
            m.dx = (m.x - e.x) / l; m.dz = (m.z - e.z) / l;           // cai para longe da explosao
            if (!d) { m.dx = 1; m.dz = 0; }
            m.estado = 'caindo'; m.w = 0.2; out.eventos.push({ tipo: 'tora_cai', m });
            break;
          }
        }
      } else if (m.estado === 'caindo') {
        m.w += TORA.g_ang * dt * (1 + 2 * Math.sin(m.ang));   // acelera como um corpo que tomba
        m.ang = Math.min(Math.PI / 2, m.ang + m.w * dt);
        if (m.ang >= Math.PI / 2) { m.estado = 'caida'; out.eventos.push({ tipo: 'tora_caiu', m }); }
      }
    } else if (m.tipo === 'piranha') {
      if (m.morta) continue;
      const d = Math.hypot(j.x - m.x, j.z - m.z), dy = j.y - m.y;
      m.dist = d;
      // morte: giro, golpe forte (na queda/impacto) ou deslize encostando
      const golpeia = (j.giro > 0 && d < 1.8) || (j.golpeForte > 0 && d < 2) || (j.mergulho?.fase === 'cai' && d < 1.2) || (j.deslize > 0 && d < 1.3);
      if (golpeia && Math.abs(dy) < 2) { m.morta = true; out.eventos.push({ tipo: 'piranha_morre', m }); continue; }
      if (m.ataca > 0) m.ataca -= dt;
      if (!j.morrendo && d < RAIO_PIRANHA.morde_m && Math.abs(dy) < 1.5 && m.ataca <= 0) {
        m.ataca = 1.2; m.mordidas++; out.ferir = true; out.eventos.push({ tipo: 'piranha_morde', m });
      }
      m.bola -= dt;
      if (d > RAIO_PIRANHA.cospe_min_m && d < RAIO_PIRANHA.cospe_max_m && m.bola <= 0 && !j.morrendo) {
        m.bola = BOLA.intervalo_s; m.tiros++;
        const l = d || 1;
        out.eventos.push({ tipo: 'piranha_cospe', m, bola: { x: m.x, y: m.y + 0.8, z: m.z, vx: (j.x - m.x) / l * BOLA.vel_m_s, vz: (j.z - m.z) / l * BOLA.vel_m_s, vy: (j.y + 0.8 - (m.y + 0.8)) / l * BOLA.vel_m_s, t: 0 } });
      }
    }
  }
  return out;
}

// bolas cuspidas: avancam; fogem se giradas; ferem se encostam. bolas: array mutavel.
export function passoBolas(bolas, j, dt) {
  const out = { ferir: false, rebatidas: 0 };
  for (let i = bolas.length - 1; i >= 0; i--) {
    const b = bolas[i];
    b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    const d = Math.hypot(j.x - b.x, j.z - b.z), alt = Math.abs(j.y + 0.6 - b.y);
    if (!j.morrendo && d < BOLA.raio_m + 0.4 && alt < 1.1) {
      if (j.giro > 0) { out.rebatidas++; bolas.splice(i, 1); continue; }
      out.ferir = true; bolas.splice(i, 1); continue;
    }
    if (b.t > BOLA.vida_s) bolas.splice(i, 1);
  }
  return out;
}

// Mundo com os mecanismos solidos: topo da plataforma e da tora deitada viram chao. Encadeia sobre `mundo` (que pode ser o das caixas).
export function mundoComMecanismos(mundo, lista) {
  const dentroTora = (m, x, z) => {
    // tora deitada: faixa da base (m.x, m.z) ao pe, de meia largura TORA.meia_largura_m
    const fx = m.dx * (m.altura ?? TORA.altura_m), fz = m.dz * (m.altura ?? TORA.altura_m), L = Math.hypot(fx, fz) || 1;
    const ux = fx / L, uz = fz / L, px = x - m.x, pz = z - m.z;
    const a = px * ux + pz * uz, b = Math.abs(-px * uz + pz * ux);
    return a > -TORA.meia_largura_m && a < L + TORA.meia_largura_m && b < TORA.meia_largura_m;
  };
  return {
    ...mundo,
    chao(x, yTopo, z) {
      let h = mundo.chao(x, yTopo, z);
      for (const m of lista) {
        let topo = null;
        if (m.tipo === 'plataforma' && Math.abs(x - m.x) < m.meiaX && Math.abs(z - m.z) < m.meiaZ) topo = m.y;
        else if (m.tipo === 'tora_queda' && m.estado === 'caida' && dentroTora(m, x, z)) topo = m.y + TORA.topo_deitada_m;
        if (topo !== null && topo <= yTopo + 1e-4 && (h === null || topo > h)) h = topo;
      }
      return h;
    },
  };
}
