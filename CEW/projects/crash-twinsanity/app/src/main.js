// Visualizador de assets do Crash Twinsanity convertidos pelo CEW (Three.js).
// Nao reconstroi o jogo: so navega pelos modelos, texturas, telas, audio e videos do asset_manifest.json,
// carregando cada coisa sob demanda (sao milhares de assets).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { carregarManifesto, estado, pronto, Audio } from './manifesto.js';
import { CORES as CORES_CATEGORIA, registrarCena } from './cena.js';

const $ = (id) => document.getElementById(id);
const CATEGORIAS = [
  { id: 'mapas', nome: 'Mapas com objetos (cenas do CEW)', formatos: [], cenas: true },
  { id: 'fases', nome: 'Fases e objetos (.rm2)', formatos: ['tt.twinsanity.rm2'] },
  { id: 'cenario', nome: 'Cenario (.sm2)', formatos: ['tt.twinsanity.sm2'] },
  { id: 'telas', nome: 'Telas, extras e titulos (.psm)', formatos: ['tt.twinsanity.psm'] },
  { id: 'audio', nome: 'Musica e falas', formatos: ['sony.ps2.ads'] },
  { id: 'video', nome: 'Videos (FMV)', formatos: ['sony.ps2.pss'] },
];
const POR_PAGINA = 120;

// ---------------------------------------------------------------- agrupamento
function chaveGrupo(cat, a) {
  const c = (a.origem && a.origem.caminho) || a.caminho_web;
  const partes = c.split('/');
  if (cat.id === 'fases' || cat.id === 'cenario') {
    const i = partes.findIndex((p) => /\.(rm2|sm2)$/i.test(p));
    return i >= 0 ? partes.slice(Math.max(0, i - 2), i + 1).join('/') : c;
  }
  if (cat.id === 'telas') {
    const i = partes.findIndex((p) => /\.psm$/i.test(p));
    return i > 0 ? partes.slice(Math.max(0, i - 2), i).join('/') : 'outros';
  }
  if (cat.id === 'audio') {
    if (/MUSIC\.MH/i.test(c)) return 'Musica (MUSIC.MB)';
    if (/AMERICAN\.MH/i.test(c)) return 'Falas em ingles (AMERICAN.MB)';
    return 'Outros sons';
  }
  return 'FMV';
}

const ehCenaCew = (a) => a.tipo === 'mapa' && a.caminho_web.startsWith('dados/cenas/');
const ehCenarioGlb = (a) => a.tipo === 'mapa' && a.caminho_web.endsWith('.glb');

function agrupar(m) {
  const saida = new Map(CATEGORIAS.map((c) => [c.id, new Map()]));
  for (const a of m.bruto.assets) {
    if (ehCenaCew(a)) {  // cena normalizada pelo CEW (skill 08): entra em "Mapas" e tambem no grupo da fase
      const g = saida.get('mapas');
      const k = chaveGrupo(CATEGORIAS[1], a);
      g.set(k, [a]);
    }
    const cat = CATEGORIAS.find((c) => c.formatos.includes(a.origem && a.origem.formato));
    if (!cat) continue;
    const g = saida.get(cat.id);
    const k = chaveGrupo(cat, a);
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(a);
  }
  return saida;
}

// ---------------------------------------------------------------- cena 3D
const elCena = $('cena');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
elCena.appendChild(renderer.domElement);
const cena = new THREE.Scene();
cena.background = new THREE.Color(0x1b1e24);
const camera = new THREE.PerspectiveCamera(45, 1, 0.001, 1000);
const controles = new OrbitControls(camera, renderer.domElement);
controles.enableDamping = true;
cena.add(new THREE.HemisphereLight(0xffffff, 0x404040, 2.2));
const sol = new THREE.DirectionalLight(0xffffff, 1.2);
sol.position.set(3, 5, 2);
cena.add(sol);
const gltf = new GLTFLoader();
let atual = null;
let mixer = null;  // animacoes do modelo aberto (skins com esqueleto do OGI e clipes da secao 10/2)
const relogio = new THREE.Clock();

// O PS2 desenhava com a luz ja "assada" nas cores dos vertices (0x80 = 1,0): material sem iluminacao,
// textura x cor do vertice, e o mais fiel.
function semLuz(raiz) {
  raiz.traverse((o) => {
    if (!o.isMesh) return;
    const velho = o.material;
    o.material = new THREE.MeshBasicMaterial({
      map: velho.map || null, vertexColors: !!o.geometry.attributes.color, side: THREE.DoubleSide,
      alphaTest: velho.alphaTest || (velho.transparent ? 0.5 : 0),
    });
    velho.dispose();
  });
}
let GRUPOS = null;  // Map categoria -> Map grupo -> assets (usado para achar o .rm2 par do .sm2)

function redimensionar() {
  const r = elCena.getBoundingClientRect();
  if (!r.width || !r.height) return;
  renderer.setSize(r.width, r.height, false);
  renderer.domElement.style.width = r.width + 'px';
  renderer.domElement.style.height = r.height + 'px';
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
}
new ResizeObserver(redimensionar).observe(elCena);

function enquadrar(obj) {
  const caixa = new THREE.Box3().setFromObject(obj);
  const tam = caixa.getSize(new THREE.Vector3());
  const centro = caixa.getCenter(new THREE.Vector3());
  const raio = Math.max(tam.x, tam.y, tam.z) * 0.5 || 1;
  const dist = raio / Math.sin((camera.fov * Math.PI) / 360);
  camera.near = dist / 1000;
  camera.far = dist * 100;
  camera.position.copy(centro).add(new THREE.Vector3(0.6, 0.35, 1).normalize().multiplyScalar(dist));
  camera.updateProjectionMatrix();
  controles.target.copy(centro);
  controles.update();
  return { tam, raio };
}

function liberar(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const mt of mats) {
      for (const v of Object.values(mt)) if (v && v.isTexture) v.dispose();
      mt.dispose();
    }
  });
}

function seletorAnimacoes(clipes) {
  $('animacoes')?.remove();
  mixer = null;
  if (!clipes.length) return;
  mixer = new THREE.AnimationMixer(atual);
  const sel = document.createElement('select');
  sel.id = 'animacoes';
  sel.title = 'animacoes do objeto (secao 10/2 do .rm2)';
  sel.add(new Option(`pose de ligacao (${clipes.length} animacoes)`, ''));
  for (const c of clipes) {
    const x = c.userData || {};
    sel.add(new Option(`${c.name} — slot ${x.slot ?? '?'}, ${x.quadros ?? '?'} quadros a ${x.fps ?? '?'} fps`, c.name));
  }
  sel.onchange = () => {
    mixer.stopAllAction();
    const c = clipes.find((k) => k.name === sel.value);
    if (c) mixer.clipAction(c).play();
    estado({ animacao: sel.value || null });
  };
  $('cena').appendChild(sel);
}

async function mostrarModelo(m, a) {
  const g = await gltf.loadAsync(m.url(a));
  if (atual) { cena.remove(atual); liberar(atual); }
  atual = g.scene;
  seletorAnimacoes(g.animations);
  semLuz(atual);
  cena.add(atual);
  const { tam } = enquadrar(atual);
  const md = a.metadados || {};
  $('info').textContent = `${a.caminho_web.split('/').pop()} — ${md.vertices ?? '?'} vertices, ${md.triangulos ?? '?'} triangulos — ` +
    `${tam.x.toFixed(2)} x ${tam.y.toFixed(2)} x ${tam.z.toFixed(2)}` +
    (g.animations.length ? ` — esqueleto com ${md.extras?.juntas ?? '?'} juntas` : '');
  estado({ modelo: a.id, animacoes: g.animations.length });
}

// Cena do CEW: geometria (cena.glb do .sm2) + cada objeto da fase no lugar, colorido pela categoria
// (regras em mapeamento_entidades.json). O vinculo objeto -> modelo 3D ainda nao foi decodificado: marcadores.
const ROTULO = {
  item: 'caixas e coletaveis', inimigo: 'inimigos e perigos', jogador: 'jogador', spawn: 'checkpoints', npc: 'personagens/fauna',
  plataforma: 'plataformas', porta: 'portas', gatilho: 'logica/interruptores', som: 'sons', veiculo: 'veiculos',
  vegetacao: 'vegetacao', decoracao: 'decoracao', efeito: 'efeitos', outro: 'outros',
};
const OCULTAS_PADRAO = new Set(['gatilho', 'som']);
const raycaster = new THREE.Raycaster();
let marcadores = [];

function legenda(grupos) {
  const el = $('legenda');
  el.replaceChildren();
  for (const [cat, g] of [...grupos.entries()].sort((a, b) => b[1].children.length - a[1].children.length)) {
    const l = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = g.visible;
    cb.onchange = () => { g.visible = cb.checked; };
    const cor = document.createElement('i');
    cor.style.background = '#' + (CORES_CATEGORIA[cat] ?? 0xffffff).toString(16).padStart(6, '0');
    l.append(cb, cor, `${ROTULO[cat] || cat} (${g.children.length})`);
    el.appendChild(l);
  }
  el.classList.toggle('oculto', !grupos.size);
}

async function mostrarCena(m, aCenaCew, aGlb) {
  $('ficha').classList.add('oculto');
  const c = aCenaCew ? await (await fetch(m.url(aCenaCew))).json() : null;
  const aGeo = (c && c.geometria_asset_id && m.get(c.geometria_asset_id)) || aGlb;
  const g = aGeo ? await gltf.loadAsync(m.url(aGeo)) : null;
  if (atual) { cena.remove(atual); liberar(atual); }
  atual = new THREE.Group();
  seletorAnimacoes([]);
  marcadores = [];
  if (g) { semLuz(g.scene); atual.add(g.scene); }
  const grupos = new Map();
  let inst = 0;
  if (c) {
    const caixa = g ? new THREE.Box3().setFromObject(g.scene) : new THREE.Box3(new THREE.Vector3(...c.limites.min_m), new THREE.Vector3(...c.limites.max_m));
    const raio = caixa.getSize(new THREE.Vector3()).length() / 2 || 10;
    const tam = Math.min(Math.max(raio * 0.006, 0.3), 1.2);
    const geoCaixa = new THREE.BoxGeometry(tam, tam, tam);
    const geoBola = new THREE.SphereGeometry(tam * 0.55, 10, 8);
    const mats = new Map();
    for (const e of c.entidades) {
      const cat = e.categoria || 'outro';
      if (!grupos.has(cat)) {
        const gr = new THREE.Group();
        gr.name = 'categoria:' + cat;
        gr.visible = !OCULTAS_PADRAO.has(cat);
        grupos.set(cat, gr);
        atual.add(gr);
      }
      if (!mats.has(cat)) mats.set(cat, new THREE.MeshBasicMaterial({ color: CORES_CATEGORIA[cat] ?? 0xffffff }));
      const mk = new THREE.Mesh(/CRATE/i.test(e.tipo_original) ? geoCaixa : geoBola, mats.get(cat));
      mk.name = e.id;
      mk.position.fromArray(e.posicao);
      if (e.rotacao) mk.quaternion.fromArray(e.rotacao);
      mk.userData.cew = e;
      grupos.get(cat).add(mk);
      marcadores.push(mk);
      inst++;
    }
    registrarCena(c, inst, inst);
  }
  cena.add(atual);
  enquadrar(g ? g.scene : atual);
  legenda(grupos);
  const pecas = aGeo?.metadados?.instancias;
  $('info').textContent = (c ? `${c.id_cena}: ` : '') + (pecas ? `${pecas} pecas de cenario` : 'sem cenario .sm2') +
    (c ? ` + ${inst} objetos (clique num objeto para ver a ficha; sons e logica ficam ocultos de inicio)` : ' (sem objetos .rm2)');
  estado({ cena: c ? c.id_cena : aGeo?.id, objetos: inst });
}

// Ficha do objeto clicado
renderer.domElement.addEventListener('click', (ev) => {
  if (!marcadores.length) return;
  const r = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = raycaster.intersectObjects(marcadores.filter((o) => o.parent.visible), false)[0];
  const f = $('ficha');
  if (!hit) { f.classList.add('oculto'); return; }
  const e = hit.object.userData.cew;
  const p = e.propriedades || {};
  f.textContent = `${e.tipo_original}  [${ROTULO[e.categoria] || e.categoria}, por ${e.categoria_por}]\n${e.nome || ''}\n` +
    `id ${e.id} (original ${e.id_original}), ${e.camada || ''}\nposicao ${e.posicao.map((v) => v.toFixed(2)).join(', ')}` +
    (p.caminho_objeto ? `\n${p.caminho_objeto}` : '') + (p.ligacoes ? `\nligacoes: ${JSON.stringify(p.ligacoes)}` : '');
  f.classList.remove('oculto');
  estado({ selecionado: e.id });
});

function cenaDoGrupo(chave) {
  // .sm2 e .rm2 da mesma fase compartilham a cena do CEW (gerada do .rm2, geometria do .sm2)
  const base = chave.replace(/\.(sm2|rm2)$/i, '.rm2').toLowerCase();
  const mapas = GRUPOS && GRUPOS.get('mapas');
  if (!mapas) return null;
  for (const [k, assets] of mapas) if (k.toLowerCase() === base) return assets[0];
  return null;
}

renderer.setAnimationLoop(() => {
  const dt = relogio.getDelta();
  if (!elCena.classList.contains('oculto')) {
    if (mixer) mixer.update(dt);
    controles.update();
    renderer.render(cena, camera);
  }
});

// ---------------------------------------------------------------- telas da interface
function mostrar(qual) {
  for (const id of ['cena', 'grade', 'lista']) $(id).classList.toggle('oculto', id !== qual);
  if (qual === 'cena') redimensionar();
}

function barra(titulo, botoes) {
  const b = $('barra');
  b.replaceChildren();
  const t = document.createElement('span');
  t.id = 'titulo';
  t.textContent = titulo;
  b.appendChild(t);
  for (const [rotulo, acao, ativo] of botoes) {
    const bt = document.createElement('button');
    bt.textContent = rotulo;
    if (ativo) bt.classList.add('ativo');
    bt.onclick = acao;
    b.appendChild(bt);
  }
}

function nome(a) {
  return a.caminho_web.split('/').pop().replace(/-[0-9a-f]{8}(\.\w+)$/, '$1');
}

function grade(m, assets, pagina, classe, refazer) {
  const el = $('grade');
  el.className = classe || '';
  el.replaceChildren();
  for (const a of assets.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)) {
    const f = document.createElement('figure');
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.src = m.url(a);
    img.alt = nome(a);
    img.onclick = () => { $('zoom').querySelector('img').src = img.src; $('zoom').classList.remove('oculto'); };
    const cap = document.createElement('figcaption');
    const md = a.metadados || {};
    cap.textContent = `${nome(a)} ${md.largura_px ? `(${md.largura_px}x${md.altura_px})` : ''}`;
    f.append(img, cap);
    el.appendChild(f);
  }
  mostrar('grade');
  return paginas(assets.length, pagina, refazer);
}

function paginas(total, pagina, refazer) {
  const n = Math.ceil(total / POR_PAGINA);
  if (n <= 1) return [];
  return [
    ['◀', () => refazer(Math.max(0, pagina - 1))],
    [`${pagina + 1}/${n}`, () => {}],
    ['▶', () => refazer(Math.min(n - 1, pagina + 1))],
  ];
}
$('zoom').onclick = () => $('zoom').classList.add('oculto');

function abrirFase(m, titulo, assets, aba = 'modelos', idx = 0, pagina = 0) {
  const modelos = assets.filter((a) => a.tipo === 'modelo');
  const texturas = assets.filter((a) => a.tipo === 'textura');
  const aGlb = assets.find(ehCenarioGlb) || null;
  const aCenaCew = assets.find(ehCenaCew) || cenaDoGrupo(titulo);
  const aCena = aGlb || aCenaCew;
  const abas = [
    ...(aCena ? [['Cena montada', () => abrirFase(m, titulo, assets, 'cena'), aba === 'cena']] : []),
    [`Modelos (${modelos.length})`, () => abrirFase(m, titulo, assets, 'modelos'), aba === 'modelos'],
    [`Texturas (${texturas.length})`, () => abrirFase(m, titulo, assets, 'texturas'), aba === 'texturas'],
  ];
  $('legenda').classList.add('oculto');
  $('ficha').classList.add('oculto');
  marcadores = [];
  if (aba === 'cena' && aCena) {
    barra(titulo, abas);
    mostrar('cena');
    mostrarCena(m, aCenaCew, aGlb).catch((e) => { $('info').textContent = 'erro: ' + e.message; });
  } else if (aba === 'modelos' && modelos.length) {
    const i = (idx + modelos.length) % modelos.length;
    barra(titulo, [...abas,
      ['◀ anterior', () => abrirFase(m, titulo, assets, 'modelos', i - 1)],
      [`${i + 1}/${modelos.length}`, () => {}],
      ['proximo ▶', () => abrirFase(m, titulo, assets, 'modelos', i + 1)]]);
    mostrar('cena');
    mostrarModelo(m, modelos[i]).catch((e) => { $('info').textContent = 'erro: ' + e.message; });
  } else {
    const extra = grade(m, texturas, pagina, '', (p) => abrirFase(m, titulo, assets, 'texturas', 0, p));
    barra(titulo, [...abas, ...extra]);
  }
  estado({ tela: 'fase', grupo: titulo, aba });
}

function abrirTelas(m, titulo, assets, pagina = 0) {
  const extra = grade(m, assets, pagina, 'telas', (p) => abrirTelas(m, titulo, assets, p));
  barra(`${titulo} — ${assets.length} imagens`, extra);
  estado({ tela: 'telas', grupo: titulo });
}

function abrirLista(m, titulo, assets, tipo) {
  const el = $('lista');
  el.replaceChildren();
  let player = null;
  if (tipo === 'video') {
    player = document.createElement('video');
    player.controls = true;
    el.appendChild(player);
  } else {
    player = document.createElement('audio');
    player.controls = true;
    player.style.width = '100%';
    el.appendChild(player);
  }
  for (const a of assets) {
    const linha = document.createElement('div');
    linha.className = 'item';
    const s = document.createElement('span');
    const md = a.metadados || {};
    const dur = md.duracao_s ? ` — ${Math.floor(md.duracao_s / 60)}:${String(Math.round(md.duracao_s % 60)).padStart(2, '0')}` : '';
    s.textContent = `${nome(a)}${dur}${md.canais ? ` — ${md.canais === 2 ? 'estereo' : 'mono'}` : ''}`;
    const b = document.createElement('button');
    b.textContent = '▶ tocar';
    b.onclick = () => { player.src = m.url(a); player.play().catch(() => {}); };
    linha.append(s, b);
    el.appendChild(linha);
  }
  mostrar('lista');
  barra(`${titulo} — ${assets.length} arquivos`, []);
  estado({ tela: tipo, grupo: titulo });
}

// ---------------------------------------------------------------- menu lateral
function montarMenu(m, grupos) {
  const nav = $('grupos');
  const botoes = [];
  for (const cat of CATEGORIAS) {
    const g = grupos.get(cat.id);
    if (!g.size) continue;
    const det = document.createElement('details');
    det.open = cat.id === 'mapas';
    const sum = document.createElement('summary');
    sum.textContent = `${cat.nome} (${g.size})`;
    det.appendChild(sum);
    for (const [k, assets] of [...g.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
      const b = document.createElement('button');
      b.className = 'grupo';
      b.innerHTML = '';
      b.append(k.split('/').pop(), ' ');
      const sm = document.createElement('small');
      sm.textContent = k.includes('/') ? k.split('/').slice(0, -1).join('/') : `${assets.length}`;
      b.appendChild(sm);
      b.dataset.busca = k.toLowerCase();
      if (cat.id === 'mapas') b.dataset.cena = assets[0].id;
      b.onclick = () => {
        botoes.forEach((x) => x.classList.remove('ativo'));
        b.classList.add('ativo');
        if (cat.id === 'mapas') abrirFase(m, k, [...(grupos.get('fases').get(k) || []), ...(grupos.get('cenario').get(k.replace(/\.rm2$/i, '.sm2')) || []).filter(ehCenarioGlb), ...assets], 'cena');
        else if (cat.id === 'cenario') abrirFase(m, k, assets, assets.some((a) => a.tipo === 'mapa') ? 'cena' : 'modelos');
        else if (cat.id === 'fases') abrirFase(m, k, assets);
        else if (cat.id === 'telas') abrirTelas(m, k, assets.filter((a) => a.tipo === 'textura'));
        else abrirLista(m, k, assets, cat.id === 'video' ? 'video' : 'audio');
      };
      botoes.push(b);
      det.appendChild(b);
    }
    nav.appendChild(det);
  }
  $('busca').oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    for (const b of botoes) b.classList.toggle('oculto', q && !b.dataset.busca.includes(q));
    if (q) nav.querySelectorAll('details').forEach((d) => { d.open = true; });
  };
  return botoes;
}

async function iniciar() {
  const m = await carregarManifesto();
  const grupos = agrupar(m);
  GRUPOS = grupos;
  const botoes = montarMenu(m, grupos);
  const cont = (t) => m.doTipo(t).length;
  new Audio().desbloquear();
  pronto(`${m.bruto.assets.length} assets: ${cont('modelo')} modelos, ${cont('textura')} imagens, ${cont('audio')} audios, ${cont('video')} videos`);
  const q = new URLSearchParams(location.search);
  const inicial = q.get('grupo');
  const idCena = q.get('cena');  // ?cena=<id_cena> abre direto o mapa com os objetos (usado pelos testes do CEW)
  const porCena = idCena && m.bruto.assets.find((a) => ehCenaCew(a) && a.metadados?.extras?.cena === idCena);
  const alvo = (porCena && botoes.find((b) => b.dataset.cena === porCena.id)) ||
    botoes.find((b) => inicial && b.dataset.busca.includes(inicial.toLowerCase())) || botoes[0];
  if (alvo) alvo.click();
}

iniciar().catch((e) => { console.error(e); $('status').textContent = 'erro: ' + e.message; });
