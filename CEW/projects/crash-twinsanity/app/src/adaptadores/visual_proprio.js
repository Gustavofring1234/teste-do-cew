// Visual PROPRIO (nao e do jogo original): camada opcional por cima do visual original (que continua o padrao).
//  - luz: sol (DirectionalLight: intensidade/cor/azimute/elevacao) + hemisferica, e iluminacao por pixel (os materiais do
//    cenario e das skins viram MeshLambertMaterial mantendo textura, cor de vertice, recorte e mistura);
//  - sombra: shadow map real (PCF, suave no three r187) projetado por Crash, criaturas, caixas e cenario; qualidade e alcance; as sombras
//    originais (stencil por comandos de criacao) podem ser escondidas;
//  - pos: correcao de cor + vinheta (CSS, sem custo de GPU extra).
// Liga/desliga ao vivo (menu "Visual proprio" + ?visual=proprio|original), salvo em localStorage. Ao desligar, os materiais,
// luzes e flags guardados voltam exatamente ao original.
import * as THREE from 'three';

const CHAVE = 'cew_visual_proprio';
// v2: o three r187 divide a luz difusa por pi (luzes fisicas) e a hemisferica da cena (2,0) somava com a nossa: o ambiente
// estourava e a sombra so tirava uma fracao pequena da luz (quase invisivel). Agora a hemisferica da cena e zerada enquanto o
// visual proprio esta ligado e o sol vem em relacao a camera (solRel), para a sombra do Crash cair a vista.
const VERSAO = 2;
const PADRAO = { versao: VERSAO, ligado: false, pixel: true, solInt: 3.4, solCor: '#ffe6bc', solAz: 35, solEl: 50, solRel: true, hemiInt: 2.4, hemiCor: '#fff0d8', hemiChao: '#8a7050',
  sombra: 2, alcance: 30, esconderOrig: true, pos: true };
const MAPA = [0, 512, 1024, 2048];          // desligado / baixa / media / alta
const NOMES_Q = ['desligado', 'baixa', 'media', 'alta'];

export function criarVisualProprio({ renderer, cena, camera, alvo }) {
  const url = new URLSearchParams(location.search).get('visual');
  let cfg = { ...PADRAO };
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE) || '{}');
    if (salvo.versao === VERSAO) Object.assign(cfg, salvo); else if ('ligado' in salvo) cfg.ligado = !!salvo.ligado;   // padroes antigos (escuros) sao descartados
  } catch { /* usa o padrao */ }
  if (url === 'proprio') cfg.ligado = true; else if (url === 'original') cfg.ligado = false;
  const salvar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(cfg)); } catch { /* sem storage */ } };

  const luzesCena = new Map();     // luz da cena -> intensidade original
  const guardado = new Map();      // malha -> { material, cast, receive } do visual original
  const novos = new Set();         // materiais criados aqui (para dispose)
  let sol = null, hemi = null, vinheta = null, ultimaVarredura = 0;
  const original = { sombraTipo: renderer.shadowMap.type, sombraLigada: renderer.shadowMap.enabled, filtro: renderer.domElement.style.filter };

  // As malhas do PS2 vem de tiras com a ordem dos vertices (frente/verso) arbitraria e sao desenhadas DoubleSide: o three
  // inverte a normal nas faces de verso (faceDirection), o que deixava o chao inteiro de costas para o sol e escuro. A normal
  // do modelo e a mesma que o VU usava: aqui ela vale dos dois lados (sem a inversao).
  const FRAG_NORMAL = THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0');
  const semInverterNormal = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', FRAG_NORMAL); };
  const ehCeu = (o) => { for (let p = o; p; p = p.parent) if (p.name === 'ceu') return true; return false; };
  const precisaTrocar = () => cfg.ligado && (cfg.pixel || cfg.sombra > 0);

  function trocar(o) {
    if (guardado.has(o) || !o.isMesh || o.userData.sombraOriginal) return;
    const v = o.material;
    if (!v || Array.isArray(v) || !v.isMeshBasicMaterial || !o.geometry.attributes.normal || ehCeu(o) || v.blending === THREE.AdditiveBlending) return;
    const m = new THREE.MeshLambertMaterial({ map: v.map, vertexColors: v.vertexColors, side: v.side, alphaTest: v.alphaTest, transparent: v.transparent,
      opacity: v.opacity, depthWrite: v.depthWrite, color: v.color, fog: v.fog });
    m.name = v.name;
    m.onBeforeCompile = semInverterNormal; m.customProgramCacheKey = () => 'vp_normal';
    guardado.set(o, { material: v, cast: o.castShadow, receive: o.receiveShadow });
    novos.add(m);
    o.material = m;
    o.castShadow = !v.transparent || v.alphaTest > 0; o.receiveShadow = true;
  }
  function restaurar() {
    for (const [o, g] of guardado) { o.material = g.material; o.castShadow = g.cast; o.receiveShadow = g.receive; }
    guardado.clear();
    for (const m of novos) m.dispose();
    novos.clear();
  }
  const varrer = () => { cena.traverse(trocar); };

  function luzes() {
    if (!sol) {
      sol = new THREE.DirectionalLight(0xffffff, 1); sol.name = 'visual_proprio_sol';
      sol.shadow.bias = -0.0005; sol.shadow.normalBias = 0.04; sol.shadow.radius = 1.5;
      hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 1); hemi.name = 'visual_proprio_hemi';
      cena.add(sol, sol.target, hemi);
      // luzes que ja estavam na cena (hemisferica 2,0 do jogo.js) so afetariam os nossos materiais: apagadas enquanto ligado
      cena.traverse((o) => { if (o.isLight && o !== sol && o !== hemi && !luzesCena.has(o)) { luzesCena.set(o, o.intensity); o.intensity = 0; } });
    }
    sol.color.set(cfg.solCor); sol.intensity = cfg.solInt;
    hemi.color.set(cfg.hemiCor); hemi.groundColor.set(cfg.hemiChao); hemi.intensity = cfg.hemiInt;
  }
  function tirarLuzes() {
    if (sol) { cena.remove(sol, sol.target, hemi); sol.shadow.map?.dispose(); sol = hemi = null; }
    for (const [o, i] of luzesCena) o.intensity = i;
    luzesCena.clear();
  }

  function sombras() {
    const tam = MAPA[cfg.sombra] || 0, ativa = cfg.ligado && tam > 0;
    renderer.shadowMap.enabled = ativa || original.sombraLigada;
    if (ativa) {
      renderer.shadowMap.type = THREE.PCFShadowMap;
      sol.castShadow = true;
      if (sol.shadow.mapSize.x !== tam) { sol.shadow.mapSize.set(tam, tam); sol.shadow.map?.dispose(); sol.shadow.map = null; }
      const a = cfg.alcance, c = sol.shadow.camera;
      Object.assign(c, { left: -a, right: a, top: a, bottom: -a, near: 1, far: a * 4 }); c.updateProjectionMatrix();
    } else {
      renderer.shadowMap.enabled = original.sombraLigada; renderer.shadowMap.type = original.sombraTipo;
      if (sol) { sol.castShadow = false; sol.shadow.map?.dispose(); sol.shadow.map = null; }
    }
    for (const m of novos) m.needsUpdate = true;
    // sombras originais (stencil): escondidas so com a sombra real ligada
    const esconder = ativa && cfg.esconderOrig;
    cena.traverse((o) => { if (o.userData.sombraOriginal) o.material.visible = !esconder; });
    pronto.esconderOrig = esconder;
  }
  const pronto = { esconderOrig: false };

  function pos() {
    if (!vinheta) {
      vinheta = document.createElement('div'); vinheta.id = 'vinhetaProprio';
      vinheta.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2;display:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.45) 100%)';
      document.body.appendChild(vinheta);
    }
    const on = cfg.ligado && cfg.pos;
    vinheta.style.display = on ? 'block' : 'none';
    renderer.domElement.style.filter = on ? 'contrast(1.06) saturate(1.25) brightness(1.04)' : original.filtro;
  }

  function aplicar() {
    if (cfg.ligado) {
      luzes();
      if (precisaTrocar()) varrer(); else restaurar();
    } else { restaurar(); tirarLuzes(); }
    sombras(); pos();
  }
  // direcao do sol (para onde ele esta, a partir do alvo): azimute no mundo, ou relativo a camera (0 = na frente da camera,
  // atras do Crash: a sombra vem na direcao de quem olha)
  const dirSol = new THREE.Vector3(), frente = new THREE.Vector3();
  function calcularDir() {
    let az = cfg.solAz * Math.PI / 180;
    const el = cfg.solEl * Math.PI / 180;
    if (cfg.solRel) { camera.getWorldDirection(frente); az += Math.atan2(frente.x, frente.z); }
    return dirSol.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  }

  const p = new THREE.Vector3();
  function atualizar() {
    if (!cfg.ligado) return;
    // pega malhas criadas depois (pedacos do mapa, criaturas, caixas, efeitos): por tempo, nao por quadro (a 1 fps, 45 quadros = 45 s)
    const agora = performance.now();
    if (precisaTrocar() && agora - ultimaVarredura > 400) { ultimaVarredura = agora; varrer(); }
    if (!sol) return;
    alvo(p);
    sol.target.position.copy(p);
    sol.position.copy(p).addScaledVector(calcularDir(), cfg.alcance * 2);
    sol.target.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- painel de opcoes
  const css = document.createElement('style');
  css.textContent = `#telaVisual{background:rgba(0,10,30,.78);overflow:auto}#telaVisual .painel{display:grid;grid-template-columns:auto 220px;gap:6px 14px;
    align-items:center;background:rgba(0,0,0,.55);padding:14px 20px;border-radius:12px;max-height:72vh;overflow:auto}#telaVisual label{color:#ffd23f;font-weight:700}
    #telaVisual input[type=range]{width:210px}#telaVisual .sec{grid-column:1/3;color:#f3f4f6;border-bottom:1px solid #ffd23f55;margin-top:8px}
    #telaVisual button{pointer-events:auto;cursor:pointer;font:700 18px system-ui;padding:8px 18px;border-radius:10px}`;
  document.head.appendChild(css);
  const tela = document.createElement('div'); tela.className = 'tela'; tela.id = 'telaVisual';
  const campos = [
    ['', 'Geral'], ['ligado', 'Visual proprio (liga/desliga)', 'bool'],
    ['', 'Luz'], ['pixel', 'Iluminacao por pixel (materiais)', 'bool'], ['solInt', 'Sol: intensidade', 'num', 0, 8, 0.1], ['solCor', 'Sol: cor', 'cor'],
    ['solAz', 'Sol: direcao (graus)', 'num', 0, 360, 5], ['solRel', 'Sol relativo a camera', 'bool'], ['solEl', 'Sol: altura (graus)', 'num', 5, 90, 5],
    ['hemiInt', 'Ambiente: intensidade', 'num', 0, 6, 0.1], ['hemiCor', 'Ambiente: cor do ceu', 'cor'],
    ['', 'Sombra'], ['sombra', 'Qualidade (0 desl., 1 baixa, 2 media, 3 alta)', 'num', 0, 3, 1], ['alcance', 'Alcance (m)', 'num', 10, 100, 5],
    ['esconderOrig', 'Esconder sombras originais', 'bool'], ['', 'Pos-processamento'], ['pos', 'Cor + vinheta', 'bool'],
  ];
  const inputs = {};
  const painel = document.createElement('div'); painel.className = 'painel';
  for (const [k, rot, tipo, min, max, passo] of campos) {
    if (!k) { const s = document.createElement('div'); s.className = 'sec'; s.textContent = rot; painel.appendChild(s); continue; }
    const l = document.createElement('label'); l.textContent = rot; const i = document.createElement('input'); inputs[k] = i;
    if (tipo === 'bool') i.type = 'checkbox'; else if (tipo === 'cor') i.type = 'color'; else Object.assign(i, { type: 'range', min, max, step: passo });
    i.addEventListener('input', () => {
      cfg[k] = tipo === 'bool' ? i.checked : tipo === 'cor' ? i.value : +i.value; salvar(); aplicar();
    });
    painel.append(l, i);
  }
  const voltar = document.createElement('button'); voltar.textContent = 'Voltar';
  const reset = document.createElement('button'); reset.textContent = 'Restaurar padroes';
  reset.addEventListener('click', () => { cfg = { ...PADRAO, ligado: cfg.ligado }; salvar(); sincronizar(); aplicar(); });
  const linha = document.createElement('div'); linha.style.cssText = 'display:flex;gap:12px'; linha.append(voltar, reset);
  const titulo = document.createElement('div'); titulo.className = 'titulo'; titulo.textContent = 'VISUAL PROPRIO';
  tela.append(titulo, painel, linha); document.body.appendChild(tela);
  const sincronizar = () => { for (const [k, i] of Object.entries(inputs)) { if (i.type === 'checkbox') i.checked = !!cfg[k]; else i.value = cfg[k]; } };
  let aoVoltar = null;
  const fechar = () => { tela.classList.remove('visivel'); const f = aoVoltar; aoVoltar = null; f?.(); };
  voltar.addEventListener('click', fechar);
  window.addEventListener('keydown', (ev) => {
    if (!tela.classList.contains('visivel')) return;
    if (ev.code === 'Escape') fechar();
    ev.stopImmediatePropagation();
  }, true);
  function abrirPainel(depois) { sincronizar(); aoVoltar = depois; tela.classList.add('visivel'); }

  function resumo() {
    const luzesIds = []; cena.traverse((o) => { if (o.isLight) luzesIds.push(o.name || o.type); });
    let lambert = 0, basic = 0, cast = 0, skins = 0, skinsLuz = 0, crash = 0, crashProjeta = 0;
    alvo(p); const w = new THREE.Vector3();
    cena.traverse((o) => {
      if (!o.isMesh) return; if (o.material.isMeshLambertMaterial) lambert++; else if (o.material.isMeshBasicMaterial) basic++; if (o.castShadow) cast++;
      if (!o.isSkinnedMesh || !o.visible || o.material.blending === THREE.AdditiveBlending) return;   // brilhos aditivos ficam sem luz
      skins++;
      if (o.material.isMeshLambertMaterial && o.receiveShadow && (o.castShadow || o.material.transparent)) skinsLuz++;   // transparente nao projeta
      if (o.getWorldPosition(w).distanceTo(p) < 0.5) { crash++; if (o.castShadow && o.material.isMeshLambertMaterial) crashProjeta++; }   // skins do Crash
    });
    return { ligado: cfg.ligado, shadowMap: renderer.shadowMap.enabled, tipoSombra: renderer.shadowMap.type, qualidade: NOMES_Q[cfg.sombra], mapa: sol?.shadow.map ? sol.shadow.map.width : 0,
      luzes: luzesIds, luzesCenaApagadas: luzesCena.size, skins, skinsLuz, crash, crashProjeta, lambert, basic, projetam: cast, trocados: guardado.size, sombrasOriginaisEscondidas: pronto.esconderOrig, pos: vinheta?.style.display === 'block',
      filtro: renderer.domElement.style.filter, cfg: { ...cfg } };
  }
  // gancho de teste: renderiza um quadro e devolve a luminancia (0-255) de um bloco w x h (pixels do buffer) centrado nos pes do
  // alvo (Crash) projetados na tela, deslocado de (dx, dy) - para medir a sombra de verdade, nao so as flags
  function amostrar({ w = 96, h = 64, dx = 0, dy = 0 } = {}) {
    atualizar();
    renderer.render(cena, camera);
    const g = renderer.getContext(), W = g.drawingBufferWidth, H = g.drawingBufferHeight;
    alvo(p); p.project(camera);
    const cx = Math.round((p.x * 0.5 + 0.5) * W) + dx, cy = Math.round((p.y * 0.5 + 0.5) * H) - dy;   // cy em coordenadas GL (de baixo)
    const x0 = Math.max(0, Math.min(W - w, cx - (w >> 1))), y0 = Math.max(0, Math.min(H - h, cy - (h >> 1)));
    const px = new Uint8Array(w * h * 4); g.readPixels(x0, y0, w, h, g.RGBA, g.UNSIGNED_BYTE, px);
    const lum = new Array(w * h);
    for (let i = 0; i < w * h; i++) lum[i] = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
    return { w, h, x0, y0, lum };
  }
  function definir(parcial) { Object.assign(cfg, parcial); salvar(); sincronizar(); aplicar(); }

  sincronizar(); aplicar();
  return { atualizar, abrirPainel, resumo, definir, amostrar, get cena() { return cena; } /* gancho de teste */, get ligado() { return cfg.ligado; } };
}
