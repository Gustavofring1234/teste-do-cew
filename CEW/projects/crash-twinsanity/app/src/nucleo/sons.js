// Sons dos scripts do original (skill 10, item 4), SEM motor de audio, testavel em Node.
// Fonte: dados/scripts/<pedaco>.json (campo "sons" de cada script/sub-script = DoSound, comando 11; "sons_slots" do objeto =
// 5a lista do objeto 10/0) e dados/sons/<pedaco>.json (id global -> OGG, secao 10/6 do rm2). Ver conversores/tt/twinsanity_scripts.py.

// objeto = { sons_slots: [id global por slot, -1 = vazio], scripts: [...] } -> { nomeDoScript: [{ ids, grupo, variacao?, volume? }] }
export function indexarSons(objeto) {
  const idx = {};
  const slots = objeto?.sons_slots || [];
  for (const s of objeto?.scripts || []) {
    for (const x of [s, ...(s.subscripts || [])]) {
      if (!x.sons || idx[x.nome]) continue;
      const eventos = x.sons
        .map((e) => ({ ids: e.slots.map((k) => slots[k]).filter((v) => v != null && v >= 0), grupo: e.grupo, variacao: e.variacao, volume: e.volume }))
        .filter((e) => e.ids.length);
      if (eventos.length) idx[x.nome] = eventos;
    }
  }
  return idx;
}

// Escolhe o que tocar para o script `nome` (ou o 1o nome que casa com a expressao): so o 1o evento, porque os demais sao
// caminhos alternativos do mesmo script (ex.: COM_BASIC_CRATE_BREAK tem DoSound nos estados 0 e 2); `todos` = um por evento
// (contagem do TNT). Cada evento sorteia um dos seus ids (FUN_0018c018). Retorna [{ id, volume, variacao }].
export function escolherSons(idx, nome, { rnd = Math.random, todos = false } = {}) {
  const chave = nome instanceof RegExp ? Object.keys(idx).find((k) => nome.test(k)) : nome;
  const eventos = idx?.[chave];
  if (!eventos) return [];
  return (todos ? eventos : eventos.slice(0, 1)).map((e) => ({ id: e.ids[Math.floor(rnd() * e.ids.length)], volume: e.volume ?? 1, variacao: e.variacao ?? 0 }));
}

// Atenuacao simples por distancia ao Crash (PROVISORIO: o original usa o raio do DoSound, args[5] com a flag 0x20000).
export function volumePorDistancia(d, alcance = 25) {
  return d >= alcance ? 0 : 1 - d / alcance;
}
