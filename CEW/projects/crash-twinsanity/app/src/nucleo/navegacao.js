// Grafo de navegacao das criaturas (Atualizacao 30) para o alvo 252 (e 254/250/1) quando a instancia NAO tem rota ligada.
// Evidencia: os movimentos dos scripts miram "o proximo ponto da rota" (alvos 250/252/254/1) e a condicao 21 / 52 / 14 / 8 le a
// "navegacao" (obj+0x124: no de destino, indice do no, bit de bloqueado); os nos do original sao as `posicoes` (rm2 subsecao 3) da
// camada. PROVISORIO: o algoritmo (codigo nativo nao lido) - aqui os nos sao as posicoes do pedaco, ligadas quando ha chao continuo
// e sem parede entre elas (ate 30 m); a criatura sorteia um no alcancavel perto de onde nasceu e anda ate ele pelo menor caminho.
export function construirGrafo(nos, mundo, { alcance = 30, passo = 1, degrau = 0.6 } = {}) {
  const viz = nos.map(() => []);
  const livre = (a, b) => {
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d > alcance || Math.abs(b.y - a.y) > 6) return false;
    let yAnt = a.y;
    for (let s = passo; s < d; s += passo) {
      const x = a.x + dx * s / d, z = a.z + dz * s / d;
      const h = mundo.chao(x, yAnt + degrau + 0.5, z);
      if (h === null || Math.abs(h - yAnt) > degrau + 0.2) return false;
      yAnt = h;
    }
    return !(d > 0 && (mundo.parede(a.x, a.y + 0.6, a.z, dx / d, dz / d, d) || mundo.parede(a.x, a.y + 1.0, a.z, dx / d, dz / d, d)));
  };
  for (let i = 0; i < nos.length; i++) for (let k = i + 1; k < nos.length; k++) if (livre(nos[i], nos[k]) && livre(nos[k], nos[i])) { viz[i].push(k); viz[k].push(i); }
  return { nos, viz };
}

export function noMaisPerto(g, p, raio = Infinity) {
  let m = -1, md = raio;
  g.nos.forEach((n, i) => { const d = Math.hypot(n.x - p.x, n.z - p.z) + Math.abs(n.y - p.y) * 2; if (d < md) { md = d; m = i; } });
  return m;
}

// menor caminho (Dijkstra por distancia) de i a k: lista de indices incluindo os dois; [] se nao ha
export function caminho(g, i, k) {
  if (i < 0 || k < 0) return [];
  const dist = new Map([[i, 0]]), pai = new Map(), aberto = [[0, i]];
  while (aberto.length) {
    aberto.sort((a, b) => a[0] - b[0]);
    const [d, u] = aberto.shift();
    if (u === k) { const r = [k]; while (r[0] !== i) r.unshift(pai.get(r[0])); return r; }
    if (d > dist.get(u)) continue;
    for (const v of g.viz[u]) {
      const nd = d + Math.hypot(g.nos[u].x - g.nos[v].x, g.nos[u].z - g.nos[v].z);
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); pai.set(v, u); aberto.push([nd, v]); }
    }
  }
  return [];
}

// passeio: sorteia (rnd) um no alcancavel entre `min` e `max` m de `casa` e devolve os pontos do caminho desde o no mais perto de `de`
export function passeio(g, de, casa, rnd = Math.random, { min = 3, max = 40 } = {}) {
  const i = noMaisPerto(g, de, 12);
  if (i < 0) return [];
  const cand = [];
  g.nos.forEach((n, k) => { const d = Math.hypot(n.x - casa.x, n.z - casa.z); if (k !== i && d >= min && d <= max) cand.push(k); });
  while (cand.length) {
    const k = cand.splice(Math.floor(rnd() * cand.length), 1)[0];
    const c = caminho(g, i, k);
    if (c.length > 1) return c.map((n) => g.nos[n]);
  }
  return [];
}
