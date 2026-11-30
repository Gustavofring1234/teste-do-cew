// Colisao contra a malha da fase com grade espacial (celulas no plano XZ): responde as perguntas do nucleo
// (mundo.chao / mundo.parede) testando so os triangulos das celulas por onde o raio passa.
// Recebe triangulos ja em coordenadas do mundo: Float32Array [ax,ay,az, bx,by,bz, cx,cy,cz, ...].

export function criarColisao(tri, { celula = 2 } = {}) {
  const n = tri.length / 9;
  const normais = new Float32Array(n * 3);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    for (let k = 0; k < 3; k++) {
      const x = tri[o + k * 3], z = tri[o + k * 3 + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const e1x = tri[o + 3] - tri[o], e1y = tri[o + 4] - tri[o + 1], e1z = tri[o + 5] - tri[o + 2];
    const e2x = tri[o + 6] - tri[o], e2y = tri[o + 7] - tri[o + 1], e2z = tri[o + 8] - tri[o + 2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1;
    normais[i * 3] = nx / l; normais[i * 3 + 1] = ny / l; normais[i * 3 + 2] = nz / l;
  }
  const cols = Math.max(1, Math.ceil((maxX - minX) / celula) + 1);
  const lins = Math.max(1, Math.ceil((maxZ - minZ) / celula) + 1);
  const grade = Array.from({ length: cols * lins }, () => []);
  const ci = (x) => Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / celula)));
  const cj = (z) => Math.min(lins - 1, Math.max(0, Math.floor((z - minZ) / celula)));
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const x0 = Math.min(tri[o], tri[o + 3], tri[o + 6]), x1 = Math.max(tri[o], tri[o + 3], tri[o + 6]);
    const z0 = Math.min(tri[o + 2], tri[o + 5], tri[o + 8]), z1 = Math.max(tri[o + 2], tri[o + 5], tri[o + 8]);
    for (let a = ci(x0); a <= ci(x1); a++) for (let b = cj(z0); b <= cj(z1); b++) grade[b * cols + a].push(i);
  }
  const fora = (x, z) => x < minX - celula || x > maxX + celula || z < minZ - celula || z > maxZ + celula;

  // altura do triangulo i no ponto (x, z), ou null se (x, z) estiver fora dele (projecao no plano XZ)
  function alturaEm(i, x, z) {
    const o = i * 9;
    const ax = tri[o], az = tri[o + 2], bx = tri[o + 3], bz = tri[o + 5], cx = tri[o + 6], cz = tri[o + 8];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) return null;      // triangulo vertical: nao e chao
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    const w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) return null;
    return u * tri[o + 1] + v * tri[o + 4] + w * tri[o + 7];
  }

  // Moller-Trumbore: distancia ao longo do raio (o + t*d), ou -1
  function raioTri(i, ox, oy, oz, dx, dy, dz) {
    const o = i * 9;
    const e1x = tri[o + 3] - tri[o], e1y = tri[o + 4] - tri[o + 1], e1z = tri[o + 5] - tri[o + 2];
    const e2x = tri[o + 6] - tri[o], e2y = tri[o + 7] - tri[o + 1], e2z = tri[o + 8] - tri[o + 2];
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) return -1;
    const inv = 1 / det;
    const tx = ox - tri[o], ty = oy - tri[o + 1], tz = oz - tri[o + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) return -1;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < 0 || u + v > 1) return -1;
    return (e2x * qx + e2y * qy + e2z * qz) * inv;
  }

  return {
    triangulos: n,
    // chao mais alto abaixo de yTopo em (x, z)
    chao(x, yTopo, z) {
      if (fora(x, z)) return null;
      let melhor = null;
      for (const i of grade[cj(z) * cols + ci(x)]) {
        if (Math.abs(normais[i * 3 + 1]) < 0.35) continue;  // quase vertical: parede, nao chao (a ordem dos vertices varia)
        const h = alturaEm(i, x, z);
        if (h !== null && h <= yTopo + 1e-4 && (melhor === null || h > melhor)) melhor = h;
      }
      return melhor;
    },
    // primeiro triangulo (qualquer inclinacao) atingido pelo raio (o + t*d, |d| = 1) ate maxDist: distancia ou null (camera)
    raio(ox, oy, oz, dx, dy, dz, maxDist) {
      const vistos = new Set();
      let melhor = null;
      const passos = Math.max(1, Math.ceil(maxDist / (celula * 0.5)));
      for (let k = 0; k <= passos; k++) {
        const px = ox + dx * maxDist * (k / passos), pz = oz + dz * maxDist * (k / passos);
        if (fora(px, pz)) continue;
        for (const i of grade[cj(pz) * cols + ci(px)]) {
          if (vistos.has(i)) continue;
          vistos.add(i);
          const t = raioTri(i, ox, oy, oz, dx, dy, dz);
          if (t >= 0 && t <= maxDist && (melhor === null || t < melhor)) melhor = t;
        }
      }
      return melhor;
    },
    // parede (superficie quase vertical) no segmento horizontal de (x,y,z) ate dist na direcao (dx, dz)
    parede(x, y, z, dx, dz, dist) {
      const vistos = new Set();
      const passos = Math.max(1, Math.ceil(dist / (celula * 0.5)));
      for (let s = 0; s <= passos; s++) {
        const px = x + dx * dist * (s / passos), pz = z + dz * dist * (s / passos);
        if (fora(px, pz)) continue;
        for (const i of grade[cj(pz) * cols + ci(px)]) {
          if (vistos.has(i)) continue;
          vistos.add(i);
          if (Math.abs(normais[i * 3 + 1]) >= 0.6) continue;
          const t = raioTri(i, x, y, z, dx, 0, dz);
          if (t >= 0 && t <= dist) return true;
        }
      }
      return false;
    },
  };
}
