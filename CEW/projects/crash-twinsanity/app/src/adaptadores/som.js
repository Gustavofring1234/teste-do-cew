// Audio do jogo (Web Audio): so toca depois do primeiro gesto da pessoa (clique/tecla); pausar() suspende o contexto.
// Os OGGs vem de dados/sons/<pedaco>.json (conversores/tt/twinsanity_sons.py). Sem estado do jogo: so recebe "toque este arquivo".
export function criarSom() {
  let ctx = null, mestre = null, pausado = false;
  const buffers = new Map();
  let busMusica = null, volMusica = 1, faixaAtual = null;
  const st = { tocados: 0, descartados: 0, erros: 0, ultimos: [], musica: null };
  const iniciar = () => {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      mestre = ctx.createGain();
      mestre.gain.value = 0.6;
      mestre.connect(ctx.destination);
    }
    if (!pausado) ctx.resume?.();
  };
  const liberar = () => { try { iniciar(); aplicarMusica(); } catch { st.erros++; } window.removeEventListener('pointerdown', liberar); window.removeEventListener('keydown', liberar); };
  window.addEventListener('pointerdown', liberar);
  window.addEventListener('keydown', liberar);
  // sobe a faixa pedida em st.alvo (se mudou): fade-out da atual, fade-in da nova
  const aplicarMusica = () => {
    const alvo = st.alvo;
    if (!ctx || !alvo || st.musica === alvo.url) return;
    st.musica = alvo.url;
    if (!busMusica) { busMusica = ctx.createGain(); busMusica.gain.value = volMusica; busMusica.connect(mestre); }
    const velha = faixaAtual;
    carregar(alvo.url).then((b) => {
      if (st.musica !== alvo.url) return;   // ja pediram outra enquanto decodificava
      const f = ctx.createBufferSource(); f.buffer = b; f.loop = true;
      const g = ctx.createGain(); const t = ctx.currentTime;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(alvo.volume, t + alvo.fade);
      f.connect(g); g.connect(busMusica); f.start();
      faixaAtual = { f, g };
      if (velha) { velha.g.gain.cancelScheduledValues(t); velha.g.gain.setValueAtTime(velha.g.gain.value, t); velha.g.gain.linearRampToValueAtTime(0, t + alvo.fade); velha.f.stop(t + alvo.fade + 0.05); }
    }).catch(() => { st.erros++; });
  };
  const carregar = async (url) => {
    if (!buffers.has(url)) buffers.set(url, fetch(url).then((r) => r.arrayBuffer()).then((d) => ctx.decodeAudioData(d)));
    return buffers.get(url);
  };
  const fonte = (buf, { volume, variacao, loop, destino = mestre }) => {
    const f = ctx.createBufferSource();
    f.buffer = buf;
    f.loop = !!loop;
    if (variacao) f.playbackRate.value = 1 + (Math.random() * 2 - 1) * variacao * 0.2;   // PROVISORIO: variacao = +-20% x valor
    const g = ctx.createGain();
    g.gain.value = volume;
    f.connect(g); g.connect(destino);
    f.start();
    return f;
  };
  return {
    // tocar('assets/sons/beach_21.ogg', { volume, variacao }): conta o pedido se o audio ja foi liberado
    tocar(url, { volume = 1, variacao = 0 } = {}) {
      if (!ctx || volume <= 0) { if (volume > 0) st.descartados++; return; }
      st.tocados++;
      st.ultimos.push(url.replace(/^.*\//, '')); if (st.ultimos.length > 20) st.ultimos.shift();
      carregar(url).then((b) => fonte(b, { volume, variacao })).catch(() => { st.erros++; });
    },
    // musica de fundo em laco (uma por vez): troca suave (a anterior some em `fade` s enquanto a nova entra). Pedida antes do
    // 1o gesto (sem audio), fica guardada e comeca ao liberar. volumeMusica(v) = controle do jogador (0..1), separado dos efeitos.
    musica(url, { volume = 0.35, fade = 1.5 } = {}) {
      st.alvo = { url, volume, fade };
      if (ctx) aplicarMusica();
    },
    volumeMusica(v) { volMusica = v; if (busMusica) busMusica.gain.value = v; },
    pausar(sim) {
      if (sim === pausado) return;
      pausado = sim;
      if (ctx) (sim ? ctx.suspend() : ctx.resume())?.catch?.(() => {});
    },
    resumo: () => ({ tocados: st.tocados, descartados: st.descartados, erros: st.erros, ultimos: [...st.ultimos], musica: st.musica, ativo: ctx?.state === 'running' }),
  };
}
