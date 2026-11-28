// Fase jogavel boiler_1 (skill 10). Unico lugar que conhece o motor (Three.js): desenha, le a entrada e responde
// ao nucleo (src/nucleo/jogador.js) onde estao o chao e as paredes, com raios contra a malha da fase.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { carregarManifesto, estado, pronto, Audio } from './manifesto.js';
import { CORES } from './cena.js';
import { criarLacoFixo } from './nucleo/laco.js';
import { criarJogador, passoJogador, resumoJogador } from './nucleo/jogador.js';
import { Entrada } from './adaptadores/entrada.js';
import { criarColisao } from './adaptadores/colisao.js';

const ID_CENA = 'hub-beach';  // Levels/Earth/Hub/beach.rm2: primeira fase do jogo
const FASE = 'beach';         // web/dados/objetos/beach.json
const $ = (id) => document.getElementById(id);
const status = (t) => { $('status').textContent = t; };

async function json(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

// O PS2 desenhava com a luz "assada" nas cores dos vertices: material sem iluminacao (igual ao visualizador).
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

async function iniciar() {
  estado({ tela: 'carregando', fase: 'beach' });
  const manifesto = await carregarManifesto();
  const cfg = (await json('./dados/configuracoes.json')).valores;
  const controles = await json('./dados/controles.json');
  const aCena = manifesto.bruto.assets.find((a) => a.tipo === 'mapa' && a.caminho_web.startsWith('dados/cenas/') && a.caminho_web.includes(ID_CENA));
  if (!aCena) throw new Error(`cena ${ID_CENA} nao esta no manifesto`);
  const cenaDados = await json(manifesto.url(aCena));
  const aGeo = manifesto.get(cenaDados.geometria_asset_id);

  // ------------------------------------------------------------ motor
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('cena').appendChild(renderer.domElement);
  const cena = new THREE.Scene();
  cena.background = new THREE.Color(0x1a1410);
  cena.fog = new THREE.Fog(0x1a1410, 40, 140);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 400);
  cena.add(new THREE.HemisphereLight(0xffffff, 0x404040, 2.0));
  const redimensionar = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.domElement.style.width = window.innerWidth + 'px';
    renderer.domElement.style.height = window.innerHeight + 'px';
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', redimensionar);
  redimensionar();

  status('carregando a fase…');
  const gltf = await new GLTFLoader().loadAsync(manifesto.url(aGeo));
  const fase = gltf.scene;
  semLuz(fase);
  cena.add(fase);
  fase.updateMatrixWorld(true);
  const malhas = [];
  fase.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere(); malhas.push(o); } });

  // ------------------------------------------------------------ mundo para o nucleo (grade de triangulos da fase)
  const tris = [];
  const v = new THREE.Vector3();
  for (const m of malhas) {
    const g = m.geometry, pos = g.attributes.position, idx = g.index;
    const cont = idx ? idx.count : pos.count;
    for (let i = 0; i < cont; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
      tris.push(v.x, v.y, v.z);
    }
  }
  const mundo = criarColisao(new Float32Array(tris), { celula: 2 });

  // ------------------------------------------------------------ modelos dos objetos (dados/objetos/<fase>.json:
  // objeto -> OGI -> skin/modelo rigido, conversores/tt/twinsanity_objetos_modelos.py). Sem modelo: marcador.
  status('carregando objetos…');
  const vinculos = (await json(`./dados/objetos/${FASE}.json`)).objetos;
  const cacheGlb = new Map();
  const loader = new GLTFLoader();
  const glb = (assetId) => {
    if (!cacheGlb.has(assetId)) {
      cacheGlb.set(assetId, loader.loadAsync(manifesto.url(manifesto.get(assetId))).then((g) => { semLuz(g.scene); return g.scene; }));
    }
    return cacheGlb.get(assetId);
  };
  // instancia os modelos de um objeto com a base (y minimo) no chao da entidade
  async function modeloDoObjeto(objetoId) {
    const v = vinculos[String(objetoId)];
    const ids = (v?.modelos || []).map((m) => m.asset_id).filter(Boolean);
    if (!ids.length) return null;
    const grupo = new THREE.Group();
    for (const cena3d of await Promise.all(ids.map(glb))) grupo.add(cena3d.clone(true));
    const caixa = new THREE.Box3().setFromObject(grupo);
    const pe = new THREE.Group();
    grupo.position.y = -caixa.min.y;
    pe.add(grupo);
    return pe;
  }

  const ents = cenaDados.entidades;
  const spawnCrash = ents.find((e) => e.tipo_original === 'CRASH') || ents.find((e) => e.categoria === 'jogador');
  const checkpoints = ents.filter((e) => /CHECKPOINT/.test(e.tipo_original || ''));
  const itens = [];
  const geoItem = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const geoMarca = new THREE.OctahedronGeometry(0.3);
  let instanciadas = 0, comModelo = 0;
  await Promise.all(ents.map(async (e) => {
    if (e === spawnCrash || ['som', 'gatilho', 'camera', 'regiao', 'luz'].includes(e.categoria)) return;
    const ehItem = e.categoria === 'item';
    const [x, y, z] = e.posicao_m;
    let m = await modeloDoObjeto(e.propriedades?.objeto_id).catch((err) => { console.warn(err); return null; });
    if (m) {
      m.position.set(x, y, z);
      if (e.rotacao) m.quaternion.set(...e.rotacao);
      comModelo++;
    } else {
      m = new THREE.Mesh(ehItem ? geoItem : geoMarca, new THREE.MeshBasicMaterial({ color: CORES[e.categoria] ?? 0xffffff }));
      m.position.set(x, y + (ehItem ? 0.25 : 0.4), z);
    }
    cena.add(m);
    instanciadas++;
    if (ehItem) itens.push({ e, m, pego: false });
  }));
  estado({ cenas: { [cenaDados.id_cena]: { entidades: ents.length, instanciadas, placeholders: instanciadas - comModelo, com_modelo: comModelo,
    por_categoria: cenaDados.estatisticas?.por_categoria || {} } } });

  // ------------------------------------------------------------ jogador
  const [sx, sy, sz] = spawnCrash.posicao_m;
  const guinada0 = THREE.MathUtils.degToRad(spawnCrash.guinada_graus || 0);
  const j = criarJogador({ x: sx, y: sy + 0.5, z: sz, guinada: guinada0 }, cfg);
  const corpo = new THREE.Group();
  const capsula = new THREE.Mesh(new THREE.CapsuleGeometry(cfg.raio_jogador_m, cfg.altura_jogador_m - 2 * cfg.raio_jogador_m, 6, 12),
    new THREE.MeshBasicMaterial({ color: 0xf08a24 }));
  capsula.position.y = cfg.altura_jogador_m / 2;
  const nariz = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 8), new THREE.MeshBasicMaterial({ color: 0x3b2a1a }));
  nariz.rotation.x = Math.PI / 2;
  nariz.position.set(0, cfg.altura_jogador_m * 0.75, cfg.raio_jogador_m + 0.1);
  corpo.add(capsula, nariz);
  cena.add(corpo);
  // modelo do Crash (objeto 0 -> OGI 0 -> skin 2fcaa8ac, pose de ligacao, sem animacao ainda); a capsula fica so se faltar
  const modeloCrash = await modeloDoObjeto(spawnCrash.propriedades?.objeto_id ?? 0).catch((err) => { console.warn(err); return null; });
  if (modeloCrash) {
    capsula.visible = false;
    nariz.visible = false;
    corpo.add(modeloCrash);
  }
  estado({ modelo_jogador: modeloCrash ? 'skin' : 'capsula' });

  // camera: atras do Crash, guinada inicial do spawn; "cima" anda para longe da camera
  const camGuinada = guinada0;
  const fwd = new THREE.Vector3(Math.sin(camGuinada), 0, Math.cos(camGuinada));
  const dir = new THREE.Vector3(fwd.z * -1, 0, fwd.x);  // direita da camera
  const alvoCam = new THREE.Vector3(j.x, j.y, j.z);
  const posicionarCamera = (suave) => {
    const alvo = new THREE.Vector3(j.x, j.y + 1.2, j.z);
    alvoCam.lerp(alvo, suave ? 0.15 : 1);
    camera.position.set(alvoCam.x - fwd.x * 6.5, alvoCam.y + 3.2, alvoCam.z - fwd.z * 6.5);
    camera.lookAt(alvoCam.x + fwd.x * 2, alvoCam.y, alvoCam.z + fwd.z * 2);
  };

  // ------------------------------------------------------------ entrada e laco (passo fixo de laco_hz)
  const entrada = new Entrada(controles);
  const botoes = {};
  document.querySelectorAll('#toque button').forEach((b) => { botoes[b.dataset.acao] = b; });
  entrada.ligarToque(botoes);
  const audio = new Audio();
  audio.desbloquear();
  let pontos = 0;
  let pausado = false;

  const laco = criarLacoFixo(cfg.laco_hz, (dt) => {
    const a = entrada.atualizar();
    if (entrada.apertou('pausa')) pausado = !pausado;
    if (pausado) return;
    const ix = (a.direita ? 1 : 0) - (a.esquerda ? 1 : 0);
    const iz = (a.cima ? 1 : 0) - (a.baixo ? 1 : 0);
    const mx = dir.x * ix + fwd.x * iz, mz = dir.z * ix + fwd.z * iz;
    const n = Math.hypot(mx, mz) || 1;
    passoJogador(j, { x: mx / n * Math.min(1, Math.hypot(ix, iz)), z: mz / n * Math.min(1, Math.hypot(ix, iz)),
      pular: entrada.apertou('pular'), girar: entrada.apertou('acao') }, dt, mundo);
    for (const c of checkpoints) {
      const [cx, cy, cz] = c.posicao_m;
      if (Math.hypot(j.x - cx, j.z - cz) < 1.2 && Math.abs(j.y - cy) < 2) j.checkpoint = { x: cx, y: cy + 0.5, z: cz, guinada: j.guinada };
    }
    for (const it of itens) {
      if (it.pego) continue;
      const p = it.m.position;
      const alcance = j.giro > 0 ? 1.3 : 0.8;   // girando, alcanca as caixas um pouco mais longe
      if (Math.hypot(j.x - p.x, j.z - p.z) < alcance && Math.abs(j.y + 0.5 - p.y) < 1.2) {
        it.pego = true; it.m.visible = false; pontos++;
      }
    }
  });

  window.__CEW_TESTE = {
    // gancho de teste: so para posicionar sem depender de tempo (skill 10, passo 5)
    posicionar(x, y, z) { Object.assign(j, { x, y, z, vx: 0, vy: 0, vz: 0, noChao: false }); },
  };

  let ultimo = performance.now();
  const quadro = (agora) => {
    laco.passo(agora - ultimo);
    ultimo = agora;
    corpo.position.set(j.x, j.y, j.z);
    corpo.rotation.y = j.guinada + (j.giro > 0 ? (1 - j.giro / cfg.duracao_giro_s) * Math.PI * 6 : 0);
    for (const it of itens) if (!it.pego) it.m.rotation.y += 0.03;
    posicionarCamera(true);
    renderer.render(cena, camera);
    $('pontos').textContent = String(pontos);
    $('estadoJogador').textContent = pausado ? 'pausado' : j.estado;
    estado({ tela: pausado ? 'pausa' : 'jogo', jogador: resumoJogador(j), pontuacao: pontos });
    requestAnimationFrame(quadro);
  };

  // primeiro passo: assenta o Crash no chao antes de liberar os testes
  for (let i = 0; i < 30; i++) passoJogador(j, {}, 1 / cfg.laco_hz, mundo);
  posicionarCamera(false);
  renderer.render(cena, camera);
  estado({ tela: 'jogo', jogador: resumoJogador(j), pontuacao: 0, itens_total: itens.length });
  requestAnimationFrame(quadro);
  estado({ colisao: { triangulos: mundo.triangulos } });
  pronto(`${malhas.length} malhas, ${mundo.triangulos} triangulos, ${instanciadas} entidades`);
}

iniciar().catch((e) => {
  console.error(e);
  status('erro: ' + e.message);
});
