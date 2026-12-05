// Particulas dos scripts (DoParticle = cmd 10) sem motor grafico: testavel em Node (tests/nucleo_node.mjs).
// Dados: web/dados/particulas.json (conversores/tt/twinsanity_particulas.py, secao 8 do Default.rm2). args[0] & 0xFF do
// comando = indice do sistema (0 CRATE_BREAK, 1 TNT_BREAK, 2 NITRO_BREAK, 3 CRASH_SPIN1, 5 WUMPA_PICKUP, 127 gen_IMPACT1,
// 210/211 ENEMY_POP1/2...). PROVISORIO: so quantidade, vida, 2 cores e velocidade sao lidos; forma do emissor, textura,
// tamanho e gravidade nao foram decodificados (esfera de velocidades, ponto quadrado, gravidade -9,8 so nos "pedacos").

export const indiceDoComando = (args) => (args?.[0] ?? 0) & 0xFF;

// indices dos DoParticle dos scripts do objeto cujo nome casa com `regra` (script e sub-scripts)
export function particulasDoScript(obj, regra) {
  const ids = [];
  for (const s of obj?.scripts || []) {
    for (const x of [s, ...(s.subscripts || [])]) {
      if (!(regra instanceof RegExp ? regra.test(x.nome || '') : x.nome === regra)) continue;
      for (const e of x.maquina?.estados || []) for (const c of e.c) for (const m of c.m) if (m[0] === 10 && !ids.includes(m[1] & 0xFF)) ids.push(m[1] & 0xFF);
    }
  }
  return ids;
}

// cria as particulas de um sistema na posicao p: [{x,y,z,vx,vy,vz,vida,t,cor0,cor1}]
export function emitir(sis, p, rnd = Math.random, limite = 48) {
  if (!sis) return [];
  const n = Math.max(4, Math.min(limite, sis.quantidade || 8));
  const vida = Math.max(0.3, Math.min(2.5, (sis.vida_quadros || 60) / 60));
  const v = sis.velocidade || [3, 3, 3];
  const esc = Math.max(1, Math.min(8, (Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2])) / 3)) * 0.5;
  const pedacos = /BREAK|POP|EXPLODE/.test(sis.nome || '');
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, u = rnd() * 2 - 1, r = Math.sqrt(1 - u * u), s = esc * (0.4 + 0.6 * rnd());
    out.push({ x: p.x, y: p.y + 0.5, z: p.z, vx: Math.cos(a) * r * s, vy: Math.abs(u) * s + (pedacos ? 2 : 0.5), vz: Math.sin(a) * r * s,
      g: pedacos ? -9.8 : -1, vida: vida * (0.6 + 0.4 * rnd()), t: 0, cor0: sis.cor_inicio, cor1: sis.cor_fim, nome: sis.nome });
  }
  return out;
}

// avanca as particulas; remove as que acabaram. Cor atual = interpolacao inicio -> fim (RGB 0-255 -> 0-1; o PS2 usa 128 = 1,0)
export function passoParticulas(lista, dt) {
  for (let i = lista.length - 1; i >= 0; i--) {
    const q = lista[i];
    q.t += dt;
    if (q.t >= q.vida) { lista.splice(i, 1); continue; }
    q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
  }
  return lista;
}

export function corDe(q) {
  const k = q.t / q.vida, a = q.cor0 || [255, 255, 255, 1], b = q.cor1 || a;
  const c = (i) => Math.min(1, ((a[i] + (b[i] - a[i]) * k) / 255) * 1.0);
  return [c(0), c(1), c(2), Math.max(0, Math.min(1, (a[3] + (b[3] - a[3]) * k) * (1 - k * k)))];
}
