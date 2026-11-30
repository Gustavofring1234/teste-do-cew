// Regras das caixas (skill 10), SEM motor grafico, testaveis em Node (tests/nucleo_node.mjs).
// Fonte: scripts do original (dados/scripts/*.json, rm2 10/1). Cada caixa tem slots de script por tipo de toque:
//   slot 6 = giro, 5 = pular em cima, 4 = bater por baixo, 2 = golpe forte (provavel bundada: a reforcada so quebra nele
//   e no 7; o detonador so "gira" no 6). Comandos usados:
//   - 523 = quique do Crash: gravidade 50 e altura (floats com tag 4 nos bits baixos): basica 2,5 m (COM_BASIC_CRATE_LANDED_ON),
//     mola de madeira/ferro 5 m (WOODEN/IRON_SPRING_CRATE_LANDED_ON), TNT 1,6 m (COM_TNT_CRATE_LANDED_ON);
//   - 512 = cria objetos (FUN_0010d3e8): objeto 1 (REDWUMPA) x quantidade sorteada entre os dois nibbles de um byte:
//     basica 0x51 -> 1..5; surpresa 0xa5 -> 5..10 (COM_SURPRISE_CRATE_BREAK);
//   - 8 = dar item (vida: COM_EXTRA_LIFE_CRATE_BREAK; mascara: COM_AKUAKU_CRATE_BREAK);
//   - TNT: COM_TNT_CRATE_COUNTDOWN espera 1 + 0,5 + 0,5 + 4 x 0,25 = 3,0 s (anims 8/9/10 = 3, 2, 1) e explode;
//   - Nitro: todos os slots de toque -> COM_NITRO_CRATE_EXPLODE.
// PROVISORIO (sem evidencia ainda): raio da explosao 2,5 m, caixas como volumes de 1 m, alcance do giro 1,3 m,
// explosao quebra as caixas vizinhas, giro no TNT explode na hora (o slot do TNT nao esta na praia).

export const TIPOS_CAIXA = Object.freeze({
  basica:      { giro: true,  pulo: true,  quique_m: 2.5, frutas: [1, 5], conta: true },
  surpresa:    { giro: true,  pulo: true,  quique_m: 2.5, frutas: [5, 10], conta: true },
  vida:        { giro: true,  pulo: true,  quique_m: 2.5, vida: 1, conta: true },
  aku:         { giro: true,  pulo: true,  quique_m: 2.5, aku: 1, conta: true },
  mola:        { giro: true,  pulo: false, quique_m: 5.0, conta: true },        // mola de madeira: pular quica sem quebrar
  mola_ferro:  { giro: false, pulo: false, quique_m: 5.0, conta: false },
  ferro:       { giro: false, pulo: false, conta: false },
  reforcada:   { giro: false, pulo: false, conta: false },                      // so com golpe forte (nao implementado)
  tnt:         { giro: 'explode', pulo: 'contagem', quique_m: 1.6, contagem_s: 3.0, conta: true },
  nitro:       { toque: 'explode', conta: true },
  // checkpoint (COM_CHECKPOINT_CRATE_OPEN nos slots 1-10: qualquer toque abre; sem quique nem frutas): salva o checkpoint
  checkpoint:  { giro: true, pulo: true, checkpoint: true, conta: true },
});

export const GRAVIDADE_QUIQUE = 50;      // cmd 523, 1o argumento (0x42480004 -> 50,0)
export const RAIO_EXPLOSAO_M = 2.5;      // PROVISORIO
// TNT: um DoSound (bipe) em cada um dos 7 estados de COM_TNT_CRATE_COUNTDOWN (0,1,7,2,6,5,8; condicao Next com limiar 0,5).
// Instantes dos bipes PROVISORIOS: espacamento 1 + 0,5 + 0,5 + 4 x 0,25 = 3,0 s (Atualizacao 16) -> bipes em 0, 1, 1,5, 2, 2,25, 2,5, 2,75.
export const BIPES_TNT_S = Object.freeze([0, 1, 1.5, 2, 2.25, 2.5, 2.75]);

export function tipoDaCaixa(nome = '') {
  const n = nome.toUpperCase();
  if (!/CRATE/.test(n)) return null;
  if (/CHECKPOINT/.test(n)) return 'checkpoint';
  if (/LEVELCRATE|AMMO|DETONATOR|SWITCH/.test(n)) return null;   // tratados a parte ou nao implementados
  if (/NITRO/.test(n)) return 'nitro';
  if (/TNT/.test(n)) return 'tnt';
  if (/IRONSPRING/.test(n)) return 'mola_ferro';
  if (/WOODENSPRING/.test(n)) return 'mola';
  if (/IRON/.test(n)) return 'ferro';
  if (/REINFORCED/.test(n)) return 'reforcada';
  if (/EXTRALIFE/.test(n)) return 'vida';
  if (/AKUAKU/.test(n)) return 'aku';
  if (/SURPRISE/.test(n)) return 'surpresa';
  return 'basica';
}

const sortear = ([a, b], rnd) => a + Math.floor(rnd() * (b - a + 1));

// Checkpoint: as caixas quebradas depois do ultimo checkpoint voltam ao reaparecer; as de antes continuam quebradas.
// quebrada guarda a ordem (c.ordem) e o checkpoint guarda a ordem do momento (PROVISORIO: regra dos Crash anteriores).
let ordemQuebra = 0;
export function marcarOrdem(ev) { for (const c of ev.quebrou) c.ordem = ++ordemQuebra; return ordemQuebra; }
export function restaurarDepoisDe(caixas, ordemCheckpoint) {
  const voltaram = [];
  for (const c of caixas) {
    if (!c.quebrada || (c.ordem ?? 0) <= ordemCheckpoint) continue;
    Object.assign(c, { quebrada: false, contagem: null, bipesDados: 0, ordem: undefined });
    voltaram.push(c);
  }
  return voltaram;
}

// caixas: [{ tipo, x, y (base), z, altura, quebrada, contagem }]; j: jogador do nucleo.
// Retorna eventos: { quebrou: [...], pisou: [caixas pisadas], bipes: [caixas TNT que bipam], frutas, vidas, aku, quique: altura|null, explosoes: [{x,y,z}], ferir: bool }
export function passoCaixas(caixas, j, dt, rnd = Math.random) {
  const ev = { quebrou: [], pisou: [], bipes: [], frutas: 0, vidas: 0, aku: 0, quique: null, explosoes: [], ferir: false, checkpoint: null };
  const quebrar = (c) => {
    if (c.quebrada) return;
    c.quebrada = true;
    const t = TIPOS_CAIXA[c.tipo];
    ev.quebrou.push(c);
    if (t.frutas) ev.frutas += sortear(t.frutas, rnd);
    if (t.vida) ev.vidas += t.vida;
    if (t.aku) ev.aku += t.aku;
    if (t.checkpoint) ev.checkpoint = c;
  };
  const explodir = (c) => {
    if (c.quebrada) return;
    c.quebrada = true; c.contagem = null;
    ev.quebrou.push(c);
    ev.explosoes.push({ x: c.x, y: c.y, z: c.z });
  };
  for (const c of caixas) {
    if (c.quebrada) continue;
    const t = TIPOS_CAIXA[c.tipo];
    if (c.contagem != null) {
      c.contagem -= dt;
      if (c.contagem <= 0) { explodir(c); continue; }
      const t0 = TIPOS_CAIXA.tnt.contagem_s - c.contagem;
      c.bipesDados ??= 0;
      while (c.bipesDados < BIPES_TNT_S.length && BIPES_TNT_S[c.bipesDados] <= t0) { c.bipesDados++; ev.bipes.push(c); }
    }
    const dh = Math.hypot(j.x - c.x, j.z - c.z);
    const topo = c.y + c.altura;
    const sobreposto = j.y < topo + 0.1 && j.y + 1.1 > c.y;          // corpo do Crash na altura da caixa
    // pular em cima: caindo, pes perto do topo, por cima da caixa
    if (dh < 0.7 && j.vy <= 0 && !j.noChao && j.y >= topo - 0.35 && j.y <= topo + 0.25) {
      if (t.toque === 'explode') { explodir(c); continue; }
      ev.pisou.push(c);
      if (t.quique_m) { ev.quique = t.quique_m; j.y = topo; }
      if (t.pulo === true) quebrar(c);
      else if (t.pulo === 'contagem' && c.contagem == null) c.contagem = t.contagem_s;
      continue;
    }
    if (!sobreposto) continue;
    if (t.toque === 'explode' && dh < 0.8) { explodir(c); continue; }
    if (j.giro > 0 && dh < 1.3) {
      if (t.giro === true) quebrar(c);
      else if (t.giro === 'explode') explodir(c);
    }
  }
  // explosoes: ferem o Crash no raio e quebram/explodem as caixas vizinhas (em cadeia)
  for (let k = 0; k < ev.explosoes.length; k++) {
    const e = ev.explosoes[k];
    if (Math.hypot(j.x - e.x, j.y - e.y, j.z - e.z) < RAIO_EXPLOSAO_M) ev.ferir = true;
    for (const c of caixas) {
      if (c.quebrada || Math.hypot(c.x - e.x, c.y - e.y, c.z - e.z) > RAIO_EXPLOSAO_M) continue;
      const t = TIPOS_CAIXA[c.tipo];
      if (t.toque === 'explode' || t.giro === 'explode') explodir(c);
      else if (t.giro === true) quebrar(c);
    }
  }
  return ev;
}

// Caixas solidas (Atualizacao 27): o mundo do nucleo com as caixas inteiras como blocos (lado = largura do modelo, ~1 m).
// chao: o topo da caixa e chao (de pe na caixa de ferro, na mola...); empurrar: o cilindro do Crash sai dos lados da caixa.
// O pulo em cima das que quebram/quicam e detectado ANTES do passo do jogador (passoCaixas antes de passoJogador), entao o
// quique acontece antes de o Crash "pousar" no topo.
export function mundoComCaixas(mundo, caixas) {
  const meia = (c) => Math.max(0.3, Math.min(0.6, (c.largura ?? 1) / 2));
  const perto = (x, z, folga) => caixas.filter((c) => !c.quebrada && Math.abs(x - c.x) < meia(c) + folga && Math.abs(z - c.z) < meia(c) + folga);
  return {
    ...mundo,
    parede: (...a) => mundo.parede(...a),
    perigo: (x, y, z) => (mundo.perigo ? mundo.perigo(x, y, z) : null),
    chao(x, yTopo, z) {
      let h = mundo.chao(x, yTopo, z);
      for (const c of perto(x, z, 0)) {
        const topo = c.y + c.altura;
        if (topo <= yTopo + 1e-4 && (h === null || topo > h)) h = topo;
      }
      return h;
    },
    empurrar(x, yPes, z, r, altura, degrau) {
      const e = mundo.empurrar ? mundo.empurrar(x, yPes, z, r, altura, degrau) : { x, z, nx: 0, nz: 0, colidiu: false };
      let { x: px, z: pz } = e, snx = e.colidiu ? e.nx : 0, snz = e.colidiu ? e.nz : 0, colidiu = e.colidiu;
      for (const c of perto(px, pz, r)) {
        const topo = c.y + c.altura;
        if (yPes >= topo - 0.05 || yPes + altura <= c.y) continue;   // em cima ou por baixo
        const m = meia(c);
        const qx = Math.max(c.x - m, Math.min(c.x + m, px)), qz = Math.max(c.z - m, Math.min(c.z + m, pz));
        let dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d < 1e-6) {   // centro dentro da caixa: sai pelo lado mais proximo
          const ex = m - Math.abs(px - c.x), ez = m - Math.abs(pz - c.z);
          if (ex < ez) { dx = Math.sign(px - c.x) || 1; dz = 0; d = -ex; } else { dz = Math.sign(pz - c.z) || 1; dx = 0; d = -ez; }
        } else { dx /= d; dz /= d; }
        px += dx * (r - d + 1e-4); pz += dz * (r - d + 1e-4);
        snx += dx; snz += dz; colidiu = true;
      }
      const l = Math.hypot(snx, snz) || 1;
      return { x: px, z: pz, nx: snx / l, nz: snz / l, colidiu };
    },
  };
}
