// Busca de caminho andavel sobre a colisao (so para conferir o percurso e guiar os testes; nao e IA do jogo).
// Dijkstra em celulas de `passo` m no plano XZ, com o andar (y) no estado: andar (degrau ate `degrau` m), cair (ate
// `queda` m, sem superficie mortal) e pular vaos (ate `vao` m, ate `sobe` m acima). Sem dependencia do motor.
export function acharRota(mundo, de, para, o = {}) {
  const { passo = 0.7, degrau = 0.45, queda = 12, vao = 3.2, sobe = 1.1, raioFim = 2.5, max = 900000, altura = 1.1, pular = true } = o;
  const chao = (x, y, z) => mundo.chao(x, y, z);
  const bloqueado = (x, y, z, dx, dz, d) => mundo.parede(x, y + 0.6, z, dx, dz, d) || mundo.parede(x, y + 1.0, z, dx, dz, d);
  const mortal = (x, y, z) => !!mundo.perigo?.(x, y, z);
  const chave = (ix, iz, y) => `${ix},${iz},${Math.round(y * 2)}`;
  const ix0 = Math.round(de.x / passo), iz0 = Math.round(de.z / passo);
  const h0 = chao(de.x, de.y + 0.6, de.z) ?? de.y;
  const heap = [[0, ix0, iz0, h0]];
  const dist = new Map([[chave(ix0, iz0, h0), 0]]);
  const pai = new Map();
  const push = (it) => { heap.push(it); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], u = heap.pop(); if (heap.length) { heap[0] = u; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
  const dirs = [];
  for (let a = 0; a < 16; a++) dirs.push([Math.round(Math.cos(a * Math.PI / 8) * 1000) / 1000, Math.round(Math.sin(a * Math.PI / 8) * 1000) / 1000]);
  const lim = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
  let n = 0, fim = null, melhorD = Infinity, melhorK = null;
  while (heap.length && n < max) {
    const [c, ix, iz, y] = pop();
    const k = chave(ix, iz, y);
    if (c > dist.get(k)) continue;
    n++;
    const x = ix * passo, z = iz * passo;
    lim.x[0] = Math.min(lim.x[0], x); lim.x[1] = Math.max(lim.x[1], x); lim.y[0] = Math.min(lim.y[0], y); lim.y[1] = Math.max(lim.y[1], y); lim.z[0] = Math.min(lim.z[0], z); lim.z[1] = Math.max(lim.z[1], z);
    const dd = Math.hypot(x - para.x, z - para.z);
    if (dd < melhorD && Math.abs(y - para.y) < 6) { melhorD = dd; melhorK = k; }
    if (dd <= raioFim && Math.abs(y - para.y) < 3) { fim = k; break; }
    // 8 vizinhos de 1 passo (andar / cair), com passo de `passo` m em direcoes de 45 graus
    for (let a = 0; a < 16; a += 2) {
      const [dx, dz] = dirs[a];
      const nx = Math.round((x + dx * passo) / passo), nz = Math.round((z + dz * passo) / passo);
      const px = nx * passo, pz = nz * passo;
      const len = Math.hypot(px - x, pz - z);
      if (bloqueado(x, y, z, (px - x) / len, (pz - z) / len, len + 0.3)) continue;
      const h = chao(px, y + degrau + 0.05, pz);
      let ny = null, custo = len;
      if (h !== null && h - y <= degrau && y - h <= degrau + 0.2) ny = h;
      else {   // cair: chao abaixo (ate `queda`), sem andar por cima de superficie mortal
        const hq = chao(px, y - 0.1, pz);
        if (hq !== null && y - hq <= queda && y - hq > degrau && !mortal(px, hq, pz)) { ny = hq; custo = len + 2 + (y - hq) * 0.3; }
      }
      if (ny === null || mortal(px, ny, pz)) continue;
      const nk = chave(nx, nz, ny), nc = c + custo;
      if (nc < (dist.get(nk) ?? Infinity)) { dist.set(nk, nc); pai.set(nk, [k, x, y, z]); push([nc, nx, nz, ny]); }
    }
    // pulo por vaos: 16 direcoes, de 1,5 m ate `vao`
    if (pular) for (let a = 0; a < 16; a++) {
      const [dx, dz] = dirs[a];
      for (let d = 1.4; d <= vao + 1e-6; d += 0.5) {
        const nx = Math.round((x + dx * d) / passo), nz = Math.round((z + dz * d) / passo);
        const px = nx * passo, pz = nz * passo;
        const len = Math.hypot(px - x, pz - z);
        if (mundo.parede(x, y + 1.2, z, (px - x) / len, (pz - z) / len, len)) break;
        const h = chao(px, y + sobe, pz);
        if (h === null || mortal(px, h, pz) || y - h > queda) continue;
        if (h - y > sobe) continue;
        if (Math.abs(h - y) <= degrau && len < 1.5) continue;   // andar ja cobre
        const nk = chave(nx, nz, h), nc = c + len * 2 + 3;
        if (nc < (dist.get(nk) ?? Infinity)) { dist.set(nk, nc); pai.set(nk, [k, x, y, z, true]); push([nc, nx, nz, h]); }
      }
    }
  }
  const alvoK = fim ?? null;
  const caminho = (kf) => {
    const pts = [];
    let k = kf;
    while (k && pai.has(k)) { const [pk, x, y, z, pulo] = pai.get(k); const [ix, iz, y2] = k.split(',').map(Number); pts.push({ x: ix * passo, y: y2 / 2, z: iz * passo, pulo: !!pulo }); k = pk; }
    pts.push({ x: de.x, y: h0, z: de.z, pulo: false });
    return pts.reverse();
  };
  return { limites: lim, achou: alvoK !== null, expandidos: n, distancia_final: melhorD, caminho: alvoK ? caminho(alvoK) : (melhorK ? caminho(melhorK) : []) };
}
