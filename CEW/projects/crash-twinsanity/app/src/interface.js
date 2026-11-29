// Interface do jogo (HUD, titulo, pausa, controles) - sem motor 3D. Imagens do proprio jogo pelo manifesto:
// Startup/Icons.psm (00 = rosto do Crash, 05 = Wumpa), Language/Loading/Loading2.psm (fundo do titulo),
// Language/Titles/American/Hub01.psm (cartao "N. Sanity Island"). Menus: setas/WS escolhem, Enter/Espaco/Z confirmam,
// Esc volta; mouse e toque tambem.

const $ = (id) => document.getElementById(id);

const NOMES_ACOES = { cima: 'Andar para frente', baixo: 'Andar para tras', esquerda: 'Esquerda', direita: 'Direita',
  pular: 'Pular (2x: pulo duplo)', acao: 'Girar', pausa: 'Pausa / menu' };

function urlDe(manifesto, origemFinal, trecho = '') {
  const a = manifesto.bruto.assets.find((x) => x.origem?.caminho?.endsWith(origemFinal) && x.caminho_web.includes(trecho));
  return a ? manifesto.url(a) : null;
}

function nomeTecla(codigo) {
  return codigo.replace(/^Key/, '').replace(/^Arrow/, 'Seta ').replace('Space', 'Espaço').replace('Escape', 'Esc');
}

export function criarInterface({ manifesto, controles }) {
  // imagens
  for (const img of document.querySelectorAll('img[data-icone]')) {
    const u = urlDe(manifesto, 'Startup/Icons.psm', `imagem_${img.dataset.icone}`);
    if (u) img.src = u;
  }
  const fundo = urlDe(manifesto, 'Language/Loading/Loading2.psm');
  if (fundo) $('telaTitulo').style.backgroundImage = `url("${fundo}")`;
  const hub = urlDe(manifesto, 'Language/Titles/American/Hub01.psm');
  if (hub) { $('tituloLogo').src = hub; $('cartaoImg').src = hub; }

  // tabela de controles (web/dados/controles.json)
  const tabela = $('tabelaControles');
  for (const [acao, m] of Object.entries(controles?.acoes || {})) {
    const tr = document.createElement('tr');
    const teclas = (m.teclas || []).map(nomeTecla).join(' / ');
    tr.innerHTML = `<td>${NOMES_ACOES[acao] || acao}</td><td>${teclas}</td><td>${m.original ? `PS2: ${m.original}` : ''}</td>`;
    tabela.appendChild(tr);
  }

  // HUD
  const ultimo = {};
  const pulo = (id) => { const el = $(id); el.classList.remove('pulo'); void el.offsetWidth; el.classList.add('pulo'); setTimeout(() => el.classList.remove('pulo'), 140); };
  function hud(v) {
    for (const [chave, el, bloco] of [['frutas', 'frutas', 'hudFrutas'], ['caixas', 'caixas', 'hudCaixas'], ['caixasTotal', 'caixasTotal', null], ['vidas', 'vidas', 'hudVidas']]) {
      if (v[chave] === undefined || v[chave] === ultimo[chave]) continue;
      $(el).textContent = String(v[chave]);
      if (bloco && ultimo[chave] !== undefined && v[chave] > ultimo[chave]) pulo(bloco);
      ultimo[chave] = v[chave];
    }
  }

  function cartao(ms = 2600) {
    const c = $('cartao');
    c.classList.add('visivel');
    setTimeout(() => c.classList.remove('visivel'), ms);
  }

  // telas com menu
  let telaAtual = null, anterior = null, aoEscolher = null;
  const botoes = (tela) => [...$(tela).querySelectorAll('.menu button')];
  let sel = 0;
  const marcar = () => botoes(telaAtual).forEach((b, i) => b.classList.toggle('sel', i === sel));
  function abrir(tela, callback) {
    if (telaAtual) $(telaAtual).classList.remove('visivel');
    anterior = telaAtual === 'telaControles' ? anterior : telaAtual;
    telaAtual = tela;
    if (callback) aoEscolher = callback;
    if (tela) { $(tela).classList.add('visivel'); sel = 0; marcar(); }
  }
  function fechar() { if (telaAtual) $(telaAtual).classList.remove('visivel'); telaAtual = null; }
  const escolher = (op) => {
    if (op === 'controles') { abrir('telaControles'); return; }
    if (op === 'voltar') { abrir(anterior); return; }
    aoEscolher?.(op);
  };
  for (const b of document.querySelectorAll('.menu button')) {
    b.addEventListener('click', () => escolher(b.dataset.op));
    b.addEventListener('mouseenter', () => { if (!telaAtual) return; sel = botoes(telaAtual).indexOf(b); marcar(); });
  }
  window.addEventListener('keydown', (ev) => {
    if (!telaAtual) return;
    const n = botoes(telaAtual).length;
    if (['ArrowDown', 'KeyS'].includes(ev.code)) { sel = (sel + 1) % n; marcar(); }
    else if (['ArrowUp', 'KeyW'].includes(ev.code)) { sel = (sel + n - 1) % n; marcar(); }
    else if (['Enter', 'Space', 'KeyZ', 'NumpadEnter'].includes(ev.code)) escolher(botoes(telaAtual)[sel].dataset.op);
    else if (ev.code === 'Escape' && telaAtual === 'telaControles') escolher('voltar');
    else return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);

  return {
    hud, cartao, abrir, fechar,
    get tela() { return telaAtual; },
    esconderAviso(ms = 7000) { setTimeout(() => $('aviso').classList.add('some'), ms); },
  };
}
