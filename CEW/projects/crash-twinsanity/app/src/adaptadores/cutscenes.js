// Cutscenes e transicoes do trecho "praia -> bossarea (Cortex)" (Atualizacao - cutscenes, RELATORIO_ETAPAS_9_10.md).
// Modulo isolado: toca os videos (WebM convertidos dos PSS) em tela cheia com "pular" e liga o fluxo
//   Jogar -> abertura (H01_a) -> praia ... -> luta com o Cortex (intro) -> vitoria (H01_f) -> "CONTINUA..." (PROVISORIO).
// Liga-se ao jogo so por window.__CEW_ESTADO (tela, chefe) e window.__CEW_JOGO.definirPausa (gancho de 1 linha em jogo.js).
//
// EVIDENCIA do que toca onde (conferida nos quadros dos videos e no SLUS):
//  - O SLUS lista 22 caminhos "FMV\..." (0x2f56c0..) na ordem TTIdent, H01_a, H01_f, B01_a, B01_b, H02_a, H02_b, H02_ka, H03_f,
//    H02_n, B04_a, H04_da, H04_db, Attract, Bonus1-4, Complete, Spyro, Vivendi; "Press (JUMP) to skip movie" = 0x2ed0c8 (tecla pular).
//    H = hub, B = chefe (boss); o numero e o mundo (01 = Terra, 02 = gelo, 03 = escola, 04 = ilha Twinsanity).
//  - H01_a (37 s): abertura (Crash/Coco e o robo do Cortex na praia) -> toca ao "Jogar"; a fase jogavel comeca em huba (jogo.js, ?fase=).
//  - H01_f (64 s): Cortex e Crash lado a lado na areia, os Gemeos Malvados aparecem e fogem pelo portal = fim do miniboss do
//    Cortex (a cena de derrota E3/CLOTHES_CS do script termina com Cortex ao lado do Crash) -> toca ao vencer. PROVISORIO: o gatilho
//    exato (o objeto act_GENERIC_FMV_PLAYER so existe em hubd/airship/labint/schship e nao tem scripts exportados: codigo nativo).
//  - B01_a/B01_b (Gemeos + Totem Tiki; termina na torre do gelo) pertencem ao chefe do Totem (hubd), fora deste trecho.
//  - A luta com o Cortex NAO tem video: a intro e em motor (act_CORTEX_TRAINING_CUTSCENE_ASSISTANT; camadas sub 8 nao ligadas),
//    entao aqui e um cartao com barras de cinema (PROVISORIO). "CONTINUA..." tambem e provisorio (nao ha tela equivalente achada).
//
// API: window.__CEW_CENAS = { tocar(nome), pular(), videos, tocando(), introChefe(), vitoria(), fimDeTrecho(), historico }
//   tocar('h01_a' | 'bonus3' | ...) devolve Promise<'fim' | 'pulado' | 'erro'>. Evento 'cew:cena' (detail: {nome, fase: 'inicio'|'fim', motivo}).
// Desligado por padrao sob automacao (navigator.webdriver) para nao travar os outros testes; ?cenas=1 liga, ?cenas=0 desliga.

const NOMES_VIDEO = ['ttident', 'h01_a', 'h01_f', 'b01_a', 'b01_b', 'h02_a', 'h02_b', 'h02_ka', 'h03_f', 'h02_n', 'b04_a', 'h04_da', 'h04_db',
  'attract', 'bonus1', 'bonus2', 'bonus3', 'bonus4', 'complete', 'spyro', 'vivendi'];

export const FLUXO = {
  abertura: 'h01_a',        // ao "Jogar" (novo jogo)
  vitoria: 'h01_f',         // ao derrotar o Cortex (PROVISORIO)
  atrasoVitoria_s: 4,       // deixa a queda/explosao do chefe aparecer antes do video
  introChefe_s: 3,          // cartao de intro (sem video no original)
};

const $ = (t, estilo = {}, pai = document.body) => { const e = document.createElement(t); Object.assign(e.style, estilo); pai.appendChild(e); return e; };
const chave = (caminho) => caminho.split('/').pop().replace(/\.pss$/i, '').toLowerCase();

export function iniciarCenas({ ligarSempre = false } = {}) {
  const params = new URLSearchParams(location.search);
  const modo = params.get('cenas');
  const ligadas = modo === '1' || ligarSempre || (modo !== '0' && !navigator.webdriver);
  const historico = [];
  let urls = null, atual = null, ativo = false;

  const estadoApp = (p) => { window.__CEW_ESTADO = { ...(window.__CEW_ESTADO || {}), ...p }; };
  const jogo = () => window.__CEW_JOGO;

  // ------------------------------------------------------------ DOM
  const tela = $('div', { position: 'fixed', inset: '0', background: '#000', zIndex: '60', display: 'none', alignItems: 'center', justifyContent: 'center' });
  tela.id = 'cenaTela';
  const video = $('video', { width: '100%', height: '100%', objectFit: 'contain', background: '#000' }, tela);
  video.playsInline = true;
  const pular = $('button', { position: 'absolute', right: '22px', bottom: '18px', font: '700 16px system-ui, sans-serif', color: '#fff', background: 'rgba(0,0,0,.55)',
    border: '2px solid rgba(255,255,255,.55)', borderRadius: '10px', padding: '8px 16px', cursor: 'pointer' }, tela);
  pular.textContent = 'Pular (Espaço)';
  pular.id = 'cenaPular';
  const cartao = $('div', { position: 'fixed', inset: '0', zIndex: '55', display: 'none', pointerEvents: 'none' });
  cartao.id = 'cenaCartao';
  const barraA = $('div', { position: 'absolute', left: '0', right: '0', top: '0', height: '12vh', background: '#000' }, cartao);
  const barraB = $('div', { position: 'absolute', left: '0', right: '0', bottom: '0', height: '12vh', background: '#000' }, cartao);
  const legenda = $('div', { position: 'absolute', left: '0', right: '0', bottom: '15vh', textAlign: 'center', font: 'bold 34px sans-serif', color: '#ffe36b',
    textShadow: '0 0 8px #000, 3px 3px 0 #000', letterSpacing: '4px' }, cartao);
  const fim = $('div', { position: 'fixed', inset: '0', zIndex: '70', background: '#000', color: '#fff', display: 'none', flexDirection: 'column', alignItems: 'center',
    justifyContent: 'center', gap: '16px', textAlign: 'center', font: '900 64px "Arial Black", Impact, sans-serif', letterSpacing: '6px' });
  fim.id = 'cenaFim';
  fim.innerHTML = '<div>CONTINUA...</div><div style="font:16px system-ui,sans-serif;letter-spacing:0;color:#aaa">Fim do trecho (praia até o Cortex). PROVISÓRIO: o resto do jogo ainda não foi montado.<br>Aperte qualquer tecla para voltar ao início.</div>';

  // ------------------------------------------------------------ videos do manifesto
  async function carregarUrls() {
    if (urls) return urls;
    const m = await (await fetch('./asset_manifest.json', { cache: 'no-cache' })).json();
    urls = {};
    for (const a of m.assets) if (a.tipo === 'video' && a.origem?.caminho) urls[chave(a.origem.caminho)] = './' + a.caminho_web;
    return urls;
  }

  const pausarJogo = (v) => jogo()?.definirPausa?.(v);
  const avisar = (nome, fase, motivo) => {
    historico.push({ nome, fase, motivo, t: Date.now() });
    window.dispatchEvent(new CustomEvent('cew:cena', { detail: { nome, fase, motivo } }));
  };

  // ------------------------------------------------------------ tocar video
  async function tocar(nome) {
    nome = String(nome).toLowerCase();
    if (ativo) return 'ocupado';
    ativo = true;   // reserva antes do await: sem isso duas cenas (ex.: abertura e vitoria) passavam juntas pela checagem e dividiam o <video>
    let u;
    try { u = (await carregarUrls())[nome]; } catch (err) { ativo = false; throw err; }
    if (!u) { ativo = false; console.warn('cutscene sem video:', nome); return 'erro'; }
    const jaPausado = !!jogo()?.pausado;
    pausarJogo(true);
    estadoApp({ cena_ativa: { nome, tipo: 'video' } });
    avisar(nome, 'inicio');
    tela.style.display = 'flex';
    video.src = u;
    video.muted = false;
    return new Promise((resolve) => {
      let resolvido = false;
      const concluir = (motivo) => {
        if (resolvido) return;
        resolvido = true;
        window.removeEventListener('keydown', tecla, true);
        pular.onclick = null; video.onended = null; video.onerror = null;
        video.pause();
        video.removeAttribute('src'); video.load();
        tela.style.display = 'none';
        ativo = false; atual = null;
        if (!jaPausado) pausarJogo(false);
        estadoApp({ cena_ativa: null, ultima_cena: { nome, motivo } });
        avisar(nome, 'fim', motivo);
        resolve(motivo);
      };
      // tecla de pular do original: "Press (JUMP) to skip movie" (0x2ed0c8); aqui Espaco/Enter/Esc. As teclas nao chegam ao jogo.
      const tecla = (ev) => {
        if (['Space', 'Enter', 'NumpadEnter', 'Escape', 'KeyZ'].includes(ev.code)) concluir('pulado');
        ev.preventDefault(); ev.stopImmediatePropagation();
      };
      window.addEventListener('keydown', tecla, true);
      pular.onclick = () => concluir('pulado');
      video.onended = () => concluir('fim');
      video.onerror = () => concluir('erro');
      atual = { nome, pular: () => concluir('pulado') };
      video.play().catch(() => { video.muted = true; return video.play(); }).catch(() => concluir('erro'));
    });
  }

  // ------------------------------------------------------------ cartao de intro do chefe (sem video no original)
  async function introChefe() {
    if (ativo) return 'ocupado';
    ativo = true;
    const jaPausado = !!jogo()?.pausado;
    pausarJogo(true);
    legenda.textContent = 'CORTEX';
    cartao.style.display = 'block';
    estadoApp({ cena_ativa: { nome: 'intro_chefe', tipo: 'cartao' } });
    avisar('intro_chefe', 'inicio');
    await new Promise((r) => setTimeout(r, FLUXO.introChefe_s * 1000));
    cartao.style.display = 'none';
    ativo = false;
    if (!jaPausado) pausarJogo(false);
    estadoApp({ cena_ativa: null, ultima_cena: { nome: 'intro_chefe', motivo: 'fim' } });
    avisar('intro_chefe', 'fim', 'fim');
    return 'fim';
  }

  function fimDeTrecho() {
    pausarJogo(true);
    fim.style.display = 'flex';
    estadoApp({ cena_ativa: { nome: 'fim_de_trecho', tipo: 'tela' } });
    avisar('fim_de_trecho', 'inicio');
    const sair = () => location.reload();
    setTimeout(() => { window.addEventListener('keydown', sair, { once: true, capture: true }); fim.onclick = sair; }, 800);
  }

  let vitoriaTocada = false;
  async function vitoria() {
    if (vitoriaTocada) return;
    vitoriaTocada = true;
    while (ativo) await new Promise((r) => setTimeout(r, 100));
    await tocar(FLUXO.vitoria);
    fimDeTrecho();
  }

  // ------------------------------------------------------------ fluxo automatico (observa window.__CEW_ESTADO)
  let viuTitulo = false, aberturaFeita = false, introFeita = false, vitoriaAgendada = false;
  const vigia = () => {
    const e = window.__CEW_ESTADO || {};
    if (ativo) return;
    if (e.tela === 'titulo') viuTitulo = true;
    else if (viuTitulo && !aberturaFeita && e.tela === 'jogo') { aberturaFeita = true; tocar(FLUXO.abertura); return; }
    const c = e.chefe;
    if (c && !introFeita && c.estado && c.estado !== 'espera' && c.estado !== 'derrotado') { introFeita = true; introChefe(); return; }
    if (c?.derrotado && !vitoriaTocada && !vitoriaAgendada) { vitoriaAgendada = true; setTimeout(vitoria, FLUXO.atrasoVitoria_s * 1000); }
  };
  const intervalo = ligadas ? setInterval(vigia, 60) : null;

  const api = {
    ligadas, videos: NOMES_VIDEO, historico, fluxo: FLUXO,
    tocar, introChefe, vitoria, fimDeTrecho,
    pular: () => atual?.pular(),
    tocando: () => (atual ? atual.nome : null),
    parar: () => intervalo && clearInterval(intervalo),
  };
  window.__CEW_CENAS = api;
  estadoApp({ cenas: { ligadas, videos: NOMES_VIDEO.length } });
  return api;
}

if (typeof window !== 'undefined' && document.getElementById('cena')) iniciarCenas();
