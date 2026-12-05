// Fase jogavel boiler_1 (skill 10). Unico lugar que conhece o motor (Three.js): desenha, le a entrada e responde
// ao nucleo (src/nucleo/jogador.js) onde estao o chao e as paredes, com raios contra a malha da fase.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as clonarComEsqueleto } from 'three/addons/utils/SkeletonUtils.js';
import { carregarManifesto, estado, pronto, Audio } from './manifesto.js';
import { CORES } from './cena.js';
import { criarPlataforma, criarPendulo, criarToraQueda, criarPiranha, passoMecanismos, passoBolas, mundoComMecanismos } from './nucleo/mecanismos.js';
import { tipoDoColetavel, coletar } from './nucleo/coletaveis.js';
import { construirGrafo, passeio } from './nucleo/navegacao.js';
import { criarInterface } from './interface.js';
import { criarVisualProprio } from './adaptadores/visual_proprio.js';
import { criarLacoFixo } from './nucleo/laco.js';
import { criarJogador, passoJogador, resumoJogador, ferirJogador, quicarJogador, faseMorte, darAku, toqueDoJogador } from './nucleo/jogador.js';
import { passoCaixas, tipoDaCaixa, TIPOS_CAIXA, GRAVIDADE_QUIQUE, mundoComCaixas, marcarOrdem, restaurarDepoisDe } from './nucleo/caixas.js';
import { criarMaquina, passoMaquina, movimentoAtivo, scriptFolha, caminhoDe, tocarSlot } from './nucleo/maquina.js';
import { particulasDoScript, emitir, passoParticulas, corDe, indiceDoComando } from './nucleo/particulas.js';
import { acharRota } from './nucleo/rota.js';
import { criarChefe, passoChefe, golpeNoChefe, CHEFE, arenaDasPosicoes } from './nucleo/chefe.js';
import { indexarSons, escolherSons, volumePorDistancia } from './nucleo/sons.js';
import { criarSom } from './adaptadores/som.js';
import { criarMusica } from './adaptadores/musica.js';
import { Entrada } from './adaptadores/entrada.js';
import { criarColisao } from './adaptadores/colisao.js';

const COLISAO_OBJETOS = new Set([620, 627, 184, 1067]);   // + plataformas: TRAINING_PATH_PLATFORM (highpath) e SEAPILLAR (hubc), na posicao da entidade
const SEM_POSE_PARTES = typeof location !== 'undefined' && new URLSearchParams(location.search).get('pose_partes') === '0';   // ?pose_partes=0 desliga a montagem das partes rigidas
const ORIGEM_PROPRIA = new Set([620, 625, 627, 638, 184, 1067, 188]);     // modelos da arena (bossarea): origem do modelo = ponto da entidade (sem 'base no chao')   // objetos da fase que colidem pelo modelo (arena do chefe)
// O jogo comeca em huba.rm2 (Levels/Earth/Hub/huba); ?fase=beach (ou outro pedaco do Hub) escolhe outra raiz de montagem.
const FASE = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('fase')) || 'huba';   // web/dados/objetos/<fase>.json
const ID_CENA = 'hub-' + FASE;
const CHUNK_RAIZ = 'levels\\earth\\hub\\' + FASE;  // raiz da montagem em dados/mapas/ligacoes.json
const $ = (id) => document.getElementById(id);
const status = (t) => { $('status').textContent = t; };
// Tela de carregamento (#telaCarga em jogo.html): barra de progresso monotonica + texto. Tambem serve a troca de fase
// (window.__CEW_CARGA.mostrar(texto) ... .progresso(0..1) ... .esconder()).
const carga = {
  el: null, max: 0,
  mostrar(texto = 'Carregando…') { this.el ??= $('telaCarga'); this.max = 0; this.el?.classList.add('visivel'); this.progresso(0, texto); estado({ carga: { visivel: true, pct: 0 } }); },
  progresso(f, texto) {
    this.el ??= $('telaCarga'); if (!this.el) return;
    this.max = Math.max(this.max, Math.min(1, f));
    $('cargaBarra').style.width = (this.max * 100).toFixed(1) + '%';
    if (texto) $('cargaTexto').textContent = texto;
    $('cargaPct').textContent = Math.round(this.max * 100) + '%';
  },
  esconder() { this.el ??= $('telaCarga'); this.progresso(1); this.el?.classList.remove('visivel'); estado({ carga: { visivel: false, pct: 1 } }); },
};
window.__CEW_CARGA = carga;

async function json(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

// O PS2 desenhava com a luz "assada" nas cores dos vertices: material sem iluminacao (igual ao visualizador).
// Materiais do jogo (dados/materiais/<pedaco>.json, conversores/tt/twinsanity_materiais.py): id do material (= nome
// do material no GLB) -> estado de desenho do GS. O PS2 desenhava sem luz dinamica (textura x cor do vertice);
// a mistura vem do preset do jogo (0 normal, 1 aditiva), o recorte do teste de alfa (GEQUAL/GREATER, ref 0x80 = 1,0),
// a escrita de Z e a neblina do proprio material. Sem entrada na tabela: comportamento anterior (recorte 0,5 se o GLB pedir).
const MATERIAIS = new Map();
// Luz do cenario (dados/cenario/<pedaco>.json, conversores/tt/twinsanity_cenario.py): o PS2 iluminava por vertice no VU
// com as luzes da fase (ambiente + direcionais) e o GS modulava a textura com a cor resultante (0x80 = 1,0; ate ~2,0).
// Aqui: luz = ambiente + soma(cor * max(0, n . L)), x255/128, multiplicando a textura - tudo em espaco gama, como o GS.
// So em malhas sem esqueleto (cenario e objetos rigidos); personagens seguem com a cor do proprio vertice.
const N_PONT = 8;
const LUZ = { uAmb: { value: new THREE.Vector3(1, 1, 1) }, uDirCor: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uDirVec: { value: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)] }, uFator: { value: 255 / 128 },
  // luzes pontuais do .sm2 (posicao no mundo, cor, raio): queda linear ate o raio (PROVISORIO: formula do VU nao lida)
  uPontPos: { value: Array.from({ length: N_PONT }, () => new THREE.Vector3()) },
  uPontCor: { value: Array.from({ length: N_PONT }, () => new THREE.Vector3()) },
  uPontRaio: { value: new Array(N_PONT).fill(1) }, uPontN: { value: 0 } };
// skin = personagem: usa a normal ja deformada pelo esqueleto (objectNormal, so existe com USE_SKINNING)
function ligarLuz(m, skin = false) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LUZ);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform vec3 uAmb; uniform vec3 uDirCor[2]; uniform vec3 uDirVec[2]; uniform float uFator; varying vec3 vLuzPs2;
uniform vec3 uPontPos[${N_PONT}]; uniform vec3 uPontCor[${N_PONT}]; uniform float uPontRaio[${N_PONT}]; uniform int uPontN;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        #ifdef USE_SKINNING
          vec3 nObj = objectNormal;
        #else
          vec3 nObj = normal;
        #endif
        vec3 nW = normalize(mat3(modelMatrix) * nObj);
        vec3 pW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vLuzPs2 = uAmb;
        for (int i = 0; i < 2; i++) vLuzPs2 += uDirCor[i] * max(dot(nW, normalize(uDirVec[i])), 0.0);
        for (int i = 0; i < ${N_PONT}; i++) {
          if (i >= uPontN) break;
          vec3 L = uPontPos[i] - pW; float d = length(L);
          vLuzPs2 += uPontCor[i] * max(0.0, 1.0 - d / uPontRaio[i]) * max(dot(nW, L / max(d, 1e-3)), 0.0);
        }
        vLuzPs2 *= uFator;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLuzPs2;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= vLuzPs2;');
  };
  m.customProgramCacheKey = () => (skin ? 'luzps2skin' : 'luzps2');
}
const LUZ_PERSONAGEM = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('luz_personagem') !== '0';
const LIMIAR = { 5: (r) => Math.max(0, r / 128 - 1 / 256), 6: (r) => r / 128 };   // GEQUAL, GREATER
export const resumoMateriais = { aplicados: 0, aditivos: 0, transparentes: 0, recortados: 0, sem_dados: 0, rolando: 0, tingidos: 0 };
// rolagem de UV (vetor 2 do material = (0, 0, u, v) por segundo): uma copia da textura por material, deslocada a cada quadro
const ROLAGENS = new Map();   // id do material -> { tex, u, v }
export function rolarTexturas(dt) {
  for (const r of ROLAGENS.values()) { r.tex.offset.x = (r.tex.offset.x + r.u * dt) % 1; r.tex.offset.y = (r.tex.offset.y + r.v * dt) % 1; }
}
function semLuz(raiz) {
  raiz.traverse((o) => {
    if (!o.isMesh) return;
    const velho = o.material;
    const ps2 = MATERIAIS.get(velho.name);
    const m = new THREE.MeshBasicMaterial({
      map: velho.map || null, vertexColors: !!o.geometry.attributes.color, side: THREE.DoubleSide,
      alphaTest: velho.alphaTest || (velho.transparent ? 0.5 : 0),
    });
    m.name = velho.name;
    if (m.map) { m.map.colorSpace = THREE.NoColorSpace; m.map.needsUpdate = true; }   // GS: contas em gama, sem sRGB<->linear
    if (!o.isSkinnedMesh && o.geometry.attributes.normal && raiz.userData.luz !== false) { ligarLuz(m); resumoMateriais.iluminados = (resumoMateriais.iluminados || 0) + 1; }
    // personagens (skins): mesma luz da fase por vertice com a normal deformada (o VU do PS2 iluminava as skins com as luzes
    // do cenario; sem cor de vertice propria) - PROVISORIO: ganho e luzes por personagem nao lidos
    else if (o.isSkinnedMesh && o.geometry.attributes.normal && LUZ_PERSONAGEM) { ligarLuz(m, true); resumoMateriais.personagens_iluminados = (resumoMateriais.personagens_iluminados || 0) + 1; }
    if (ps2) {
      resumoMateriais.aplicados++;
      const corte = ps2.teste_alfa && LIMIAR[ps2.metodo_teste_alfa] ? Math.min(1, LIMIAR[ps2.metodo_teste_alfa](ps2.ref_alfa)) : 0;
      m.alphaTest = corte;
      if (corte) resumoMateriais.recortados++;
      if (ps2.mistura === 'aditiva') {
        Object.assign(m, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
        resumoMateriais.aditivos++;
      } else if (ps2.mistura !== 'nenhuma') {
        Object.assign(m, { transparent: true, depthWrite: ps2.escreve_z });
        if (!corte) m.alphaTest = 1 / 256;   // descarta o totalmente transparente (evita ordenar pixels vazios)
        resumoMateriais.transparentes++;
      } else {
        m.depthWrite = ps2.escreve_z;
      }
      m.fog = ps2.neblina;
      // intensidade do material (A/128) nas misturas e tom de cor quando o material traz um (ex.: contorno ciano)
      if (m.transparent && ps2.intensidade > 0 && ps2.intensidade < 1) m.opacity = ps2.intensidade;
      if (ps2.cor_material?.some((c) => c > 0)) { m.color.setRGB(...ps2.cor_material.map((c) => c ?? 0)); resumoMateriais.tingidos++; }
      if (m.map && ps2.rolagem_uv?.every(Number.isFinite)) {
        let r = ROLAGENS.get(velho.name);
        if (!r) {
          const tex = m.map.clone();
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.needsUpdate = true;
          r = { tex, u: ps2.rolagem_uv[0], v: ps2.rolagem_uv[1] };
          ROLAGENS.set(velho.name, r);
        }
        m.map = r.tex;
        resumoMateriais.rolando++;
      }
      if (m.map && ps2.filtro_linear === false) { m.map.magFilter = THREE.NearestFilter; m.map.needsUpdate = true; }
    } else { resumoMateriais.sem_dados++; (resumoMateriais.ids_sem_dados ||= []).length < 20 && !resumoMateriais.ids_sem_dados.includes(velho.name) && resumoMateriais.ids_sem_dados.push(velho.name); }
    o.material = m;
    if (m.transparent) o.renderOrder = ps2?.mistura === 'aditiva' ? 2 : 1;
    velho.dispose();
  });
}

async function iniciar() {
  estado({ tela: 'carregando', fase: FASE });
  carga.mostrar('Carregando…');
  const manifesto = await carregarManifesto();
  carga.progresso(0.05, 'Carregando dados…');
  { const f = manifesto.bruto.assets.find((a) => a.origem?.caminho?.endsWith('Language/Loading/Loading2.psm')); if (f) $('telaCarga').style.backgroundImage = `url("${manifesto.url(f)}")`; }
  const cfg = (await json('./dados/configuracoes.json')).valores;
  const controles = await json('./dados/controles.json');
  const ui = criarInterface({ manifesto, controles });
  const aCena = manifesto.bruto.assets.find((a) => a.tipo === 'mapa' && a.caminho_web.startsWith('dados/cenas/') && a.caminho_web.includes(ID_CENA));
  if (!aCena) throw new Error(`cena ${ID_CENA} nao esta no manifesto`);
  const cenaDados = await json(manifesto.url(aCena));

  // ------------------------------------------------------------ motor
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // sem conversao: texturas e luz em gama, como o GS do PS2
  $('cena').appendChild(renderer.domElement);
  const cena = new THREE.Scene();
  cena.background = new THREE.Color(0x1a1410);
  cena.fog = new THREE.Fog(0x1a1410, 80, 600);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 3000);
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

  // A fase e um quebra-cabeca de pedacos (.sm2): o beach.sm2 e a raiz e os vizinhos entram com a matriz da
  // secao 5 (dados/mapas/ligacoes.json, conversores/tt/twinsanity_ligacoes_chunks.py). ?pecas=beach,huba filtra.
  status('carregando a fase…'); carga.progresso(0.1, 'Carregando a fase…');
  const ligacoes = await json('./dados/mapas/ligacoes.json');
  const montagem = ligacoes.montagens[CHUNK_RAIZ];
  const filtro = new URLSearchParams(location.search).get('pecas')?.split(',');
  const pecas = montagem.pecas.filter((p) => !filtro || filtro.includes(p.chunk.split('\\').pop()));
  // luzes e ceu do pedaco raiz (todos os pedacos do Earth/Hub trazem as mesmas ambiente/direcionais)
  const dadosCenario = await json(`./dados/cenario/${CHUNK_RAIZ.split('\\').pop()}.json`).catch(() => null);
  if (dadosCenario) {
    const [amb] = dadosCenario.luzes.ambiente;
    if (amb) LUZ.uAmb.value.set(...amb.cor);
    dadosCenario.luzes.direcional.slice(0, 2).forEach((d, i) => { LUZ.uDirCor.value[i].set(...d.cor); LUZ.uDirVec.value[i].set(...d.direcao); });
  }
  // luzes pontuais de cada pedaco (no espaco do pedaco -> mundo pela matriz da montagem); ate N_PONT (huba 4, hubb 2, docent 5...)
  const pontuais = [];
  await Promise.all(pecas.map(async (p) => {
    const d = await json(`./dados/cenario/${p.chunk.split('\\').pop()}.json`).catch(() => null);
    const M = new THREE.Matrix4().fromArray(p.matriz);
    for (const l of d?.luzes?.pontual || []) pontuais.push({ pos: new THREE.Vector3(...l.posicao).applyMatrix4(M), cor: l.cor, raio: l.raio, pedaco: p.chunk.split('\\').pop() });
  }));
  pontuais.slice(0, N_PONT).forEach((l, i) => { LUZ.uPontPos.value[i].copy(l.pos); LUZ.uPontCor.value[i].set(...l.cor); LUZ.uPontRaio.value[i] = l.raio; });
  LUZ.uPontN.value = Math.min(N_PONT, pontuais.length);
  estado({ luzes: { pontuais: pontuais.length, usadas: LUZ.uPontN.value, pedacos: [...new Set(pontuais.map((l) => l.pedaco))] } });
  // tabela de materiais: global (Default.rm2) + cada pedaco (.sm2 + .rm2)
  for (const nome of ['default', ...pecas.map((p) => p.chunk.split('\\').pop())]) {
    const d = await json(`./dados/materiais/${nome}.json`).catch(() => null);
    for (const [id, v] of Object.entries(d?.materiais || {})) MATERIAIS.set(id, v);
  }
  const loaderFase = new GLTFLoader();
  const fase = new THREE.Group();
  const malhas = [];
  const carregadas = [];
  let pecasFeitas = 0;
  await Promise.all(pecas.map(async (p) => {
    const id = ligacoes.chunks[p.chunk]?.asset_id;
    if (!id) return;
    const asset = manifesto.get(id);
    const g = (await loaderFase.loadAsync(manifesto.url(asset))).scene;
    carga.progresso(0.1 + 0.25 * ++pecasFeitas / pecas.length, 'Carregando o cenário…');
    semLuz(g);
    const peca = new THREE.Group();
    peca.name = p.chunk;
    peca.matrixAutoUpdate = false;
    peca.matrix.fromArray(p.matriz);
    peca.add(g);
    fase.add(peca);
    const fundo = p.chunk.endsWith('\\alwayson');   // fundo distante: so desenha, nao colide
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
      if (!fundo) malhas.push(o);
    });
    carregadas.push(p.chunk.split('\\').pop());
  }));
  cena.add(fase);
  fase.updateMatrixWorld(true);
  // cenario estatico (~15 mil objetos): as matrizes mundiais ja estao calculadas; nao percorrer a arvore a cada quadro
  for (const pc of fase.children) pc.matrixWorldAutoUpdate = false;
  estado({ mapa: { raiz: CHUNK_RAIZ, pecas: carregadas.sort(), conflitos: montagem.conflitos.length } });

  // ceu (skydome do .sm2, graficos/8): malhas rigidas do proprio pedaco, sem luz, desenhadas antes de tudo e
  // centradas na camera (o horizonte acompanha o jogador)
  const ceu = new THREE.Group();
  ceu.name = 'ceu';
  if (dadosCenario?.skydome_modelos?.length) {
    const pref = `assets/modelos/${CHUNK_RAIZ.split('\\').pop()}-`;
    await Promise.all(dadosCenario.skydome_modelos.map(async (id) => {
      const a = manifesto.bruto.assets.find((x) => x.caminho_web.startsWith(`${pref}${id}-`));
      if (!a) return;
      const g = (await loaderFase.loadAsync(manifesto.url(a))).scene;
      g.userData.luz = false;
      semLuz(g);
      g.traverse((o) => { if (o.isMesh) { o.material.depthWrite = false; o.material.fog = false; o.renderOrder = -10; o.frustumCulled = false; } });
      ceu.add(g);
    }));
    cena.add(ceu);
    cena.background = new THREE.Color(0x000000);
  }
  estado({ ceu: { malhas: ceu.children.length, id: dadosCenario?.skydome_id ?? null } });

  // ------------------------------------------------------------ mundo para o nucleo (grade de triangulos de colisao)
  // A colisao e a malha propria do jogo (.rm2 secao 9, conversores/tt/twinsanity_colisao.py), nao o que se desenha:
  // plantas, folhas e enfeites nao colidem. Pedaco sem colisao convertida cai na malha visivel (avisa no estado).
  carga.progresso(0.37, 'Montando a colisão…');
  const indiceColisao = (await json('./dados/colisao/indice.json')).pedacos;
  // tabela de superficies do jogo (Default.rm2): so colide com o Crash o tipo com o bit 0x40 (FUN_0024a028);
  // agua (12) e outros passam, barreira invisivel (27) bloqueia
  const tabelaSup = (await json('./dados/colisao/superficies.json')).superficies;
  const solida = new Set(tabelaSup.filter((x) => x.solido_jogador).map((x) => x.id));
  // superficies que matam: bit 9 dos flags (efeito de contato, FUN_00135af8/FUN_00135c58 -> FUN_00140958) com dano 100 no bloco
  // de efeito (+0x40, FUN_0027e5d0): tipos 3, 4, 5, 23 (fundo do mar), 26. `?perigo=0` desliga (conferencia).
  const mortais = new Set(tabelaSup.filter((x) => x.mortal).map((x) => x.id));
  const trisCamera = [];   // colisao sem as barreiras invisiveis (27): a camera nao bate nelas
  const trisMortais = [], trisAfogar = [];   // 23 = fundo do mar (afogar); 3, 4, 5, 26 = outras superficies mortais
  let passaveis = 0;
  const verColisao = new URLSearchParams(location.search).get('colisao') === 'ver';
  const tris = [];
  const v = new THREE.Vector3();
  const semColisao = [];
  const supTotal = {};
  // Barreira de carregamento: o tipo 27 (parede invisivel) tambem fecha a fronteira com um vizinho enquanto ele
  // carrega (em Earth/Hub, 289 de 330 ficam a menos de 3 m da parede de carregamento da secao 5). Com o vizinho
  // ja montado ela sai; as outras barreiras invisiveis ficam.
  const carregados = new Set(pecas.map((p) => p.chunk));
  const BARREIRA = 27, MARGEM_M = 3;
  const naParede = (cx, cy, cz, w) => {
    const a = new THREE.Vector3(...w[0]), b = new THREE.Vector3(...w[1]), c = new THREE.Vector3(...w[2]);
    const nrm = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (Math.abs(new THREE.Vector3(cx, cy, cz).sub(a).dot(nrm)) > MARGEM_M) return false;
    for (let k = 0; k < 3; k++) {
      const vs = w.map((q) => q[k]);
      const val = [cx, cy, cz][k];
      if (val < Math.min(...vs) - MARGEM_M || val > Math.max(...vs) + MARGEM_M) return false;
    }
    return true;
  };
  let barreirasAbertas = 0;
  await Promise.all(pecas.map(async (p) => {
    const M = new THREE.Matrix4().fromArray(p.matriz);
    const ic = indiceColisao[p.chunk];
    const paredesAbertas = (ligacoes.chunks[p.chunk]?.ligacoes || []).filter((l) => l.parede && carregados.has(l.alvo)).map((l) => l.parede);
    if (!ic) {
      semColisao.push(p.chunk.split('\\').pop());
      for (const m of malhas.filter((m) => m.parent && (() => { let o = m; while (o && o.name !== p.chunk) o = o.parent; return !!o; })())) {
        const g = m.geometry, pos = g.attributes.position, idx = g.index;
        const cont = idx ? idx.count : pos.count;
        for (let i = 0; i < cont; i++) { v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld); tris.push(v.x, v.y, v.z); }
      }
      return;
    }
    const r = await fetch('./' + ic.arquivo);
    if (!r.ok) throw new Error(`${ic.arquivo}: HTTP ${r.status}`);
    const buf = await r.arrayBuffer();
    const n = new DataView(buf).getUint32(0, true);
    const f = new Float32Array(buf, 4, n * 9);
    const sup = new Uint16Array(buf.slice(4 + n * 36, 4 + n * 36 + n * 2));
    const local = new Float32Array(n * 9);
    for (let i = 0; i < n * 3; i++) {
      v.set(f[3 * i], f[3 * i + 1], f[3 * i + 2]).applyMatrix4(M);
      local[3 * i] = v.x; local[3 * i + 1] = v.y; local[3 * i + 2] = v.z;
    }
    for (let i = 0; i < n; i++) {
      supTotal[sup[i]] = (supTotal[sup[i]] || 0) + 1;
      if (mortais.has(sup[i])) for (let k = 0; k < 9; k++) (sup[i] === 23 ? trisAfogar : trisMortais).push(local[9 * i + k]);
      if (!solida.has(sup[i])) { passaveis++; continue; }
      if (sup[i] === BARREIRA && paredesAbertas.length) {
        const cx = (f[9 * i] + f[9 * i + 3] + f[9 * i + 6]) / 3, cy = (f[9 * i + 1] + f[9 * i + 4] + f[9 * i + 7]) / 3, cz = (f[9 * i + 2] + f[9 * i + 5] + f[9 * i + 8]) / 3;
        if (paredesAbertas.some((w) => naParede(cx, cy, cz, w))) { barreirasAbertas++; continue; }
      }
      for (let k = 0; k < 9; k++) tris.push(local[9 * i + k]);
      if (sup[i] !== BARREIRA) for (let k = 0; k < 9; k++) trisCamera.push(local[9 * i + k]);
    }
    if (verColisao) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(local, 3));
      const cores = new Float32Array(n * 9);
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) { c.setHSL((sup[i] * 0.137) % 1, 0.9, 0.55); for (let k = 0; k < 3; k++) c.toArray(cores, 9 * i + 3 * k); }
      geo.setAttribute('color', new THREE.BufferAttribute(cores, 3));
      cena.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true })));
    }
  }));
  let mundo = criarColisao(new Float32Array(tris), { celula: 2 });
  const trisObjetos = [];   // colisao de objetos solidos da fase (piso e altar da arena do chefe): malha do modelo no mundo
  // area mortal: os pes tocam (ou ja passaram um pouco de) um triangulo de superficie mortal
  const gradeCamera = criarColisao(new Float32Array(trisCamera), { celula: 2 });
  const gradePerigo = trisMortais.length ? criarColisao(new Float32Array(trisMortais), { celula: 2 }) : null;
  const gradeAfogar = trisAfogar.length ? criarColisao(new Float32Array(trisAfogar), { celula: 2 }) : null;
  const toca = (g, x, y, z) => { const h = g?.chao(x, y + 0.6, z); return h != null && y - h <= 0.35; };
  if (new URLSearchParams(location.search).get('perigo') !== '0' && (gradePerigo || gradeAfogar)) {
    mundo.perigo = (x, y, z) => (toca(gradeAfogar, x, y, z) ? 'afogar' : toca(gradePerigo, x, y, z) ? 'superficie' : null);
  }
  estado({ colisao_fonte: { pecas_sem_colisao: semColisao, superficies: supTotal, passaveis, barreiras_de_carregamento_abertas: barreirasAbertas, mortais: [...mortais], triangulos_mortais: (trisMortais.length + trisAfogar.length) / 9 } });

  // ------------------------------------------------------------ modelos dos objetos (dados/objetos/<pedaco>.json:
  // objeto -> OGI -> skin/modelo rigido, conversores/tt/twinsanity_objetos_modelos.py). Sem modelo: marcador.
  // Cada pedaco da montagem tem o proprio .rm2 com entidades nas coordenadas dele: entram com a matriz do pedaco.
  status('carregando objetos…'); carga.progresso(0.45, 'Carregando objetos…');
  let glbTotal = 0, glbFeitos = 0;
  const cacheGlb = new Map();
  const loader = new GLTFLoader();
  const glb = (assetId) => {
    if (!cacheGlb.has(assetId)) {
      glbTotal++;
      cacheGlb.set(assetId, loader.loadAsync(manifesto.url(manifesto.get(assetId))).then((g) => { semLuz(g.scene); carga.progresso(0.45 + 0.45 * ++glbFeitos / glbTotal, 'Carregando objetos…'); return g; }));
    }
    return cacheGlb.get(assetId);
  };
  // instancia os modelos de um objeto com a base (y minimo) no chao da entidade
  const minYObjeto = new WeakMap();   // vinculo (objeto) -> y minimo do modelo
  async function modeloDoObjeto(vinculos, objetoId) {
    const v = vinculos[String(objetoId)];
    const ids = (v?.modelos || []).map((m) => m.asset_id).filter(Boolean);
    if (!ids.length) return null;
    const grupo = new THREE.Group();
    // SkeletonUtils.clone: skins com esqueleto (OGI) precisam de ossos proprios em cada copia
    const clipes = [];
    // partes rigidas de personagens (tribo, galinha...): cada uma na pose de ligacao da sua junta (T2/Q2 do OGI; conversor v. Atualizacao 30)
    const partes = (v?.modelos || []).filter((x) => x.asset_id);
    // com skin no mesmo OGI (Cortex 594, Mecha 626...): a parte rigida vai como filha do osso da sua junta e acompanha a animacao
    const gs = await Promise.all(ids.map(glb)), copias = gs.map((g) => clonarComEsqueleto(g.scene));
    let ossos = null;
    for (const c of copias) c.traverse((o) => { if (!ossos && o.isSkinnedMesh && o.skeleton) ossos = o.skeleton.bones; });
    for (const [i, g] of gs.entries()) {
      const c = copias[i], pt = partes[i];
      if (ossos && pt?.tipo === 'rigido' && Number.isInteger(pt.junta) && ossos[pt.junta] && !SEM_POSE_PARTES) ossos[pt.junta].add(c);
      else if (pt?.t && pt?.q && !SEM_POSE_PARTES) { const w = new THREE.Group(); w.position.set(...pt.t); w.quaternion.set(...pt.q); w.add(c); grupo.add(w); } else grupo.add(c);
      clipes.push(...g.animations);
    }
    // y minimo do modelo (mesmo para toda copia do objeto): calcula uma vez (a caixa de skins percorre todos os vertices)
    let minY = minYObjeto.get(v);
    if (minY === undefined) {
      grupo.updateMatrixWorld(true);
      grupo.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.update(); });  // caixa da skin usa as matrizes dos ossos
      minY = new THREE.Box3().setFromObject(grupo).min.y;
      minYObjeto.set(v, minY);
    }
    const pe = new THREE.Group();
    grupo.position.y = ORIGEM_PROPRIA.has(objetoId) ? 0 : -minY;   // arena do chefe: a origem do modelo ja e o topo do piso/altar
    pe.add(grupo);
    pe.userData.clipes = clipes;
    return pe;
  }

  // tabelas da raiz; o que a raiz nao traz (ex.: MOBILEWUMPA 358 fora de huba) cai nas da praia (a mais completa)
  const comFallback = async (dir, campo) => {
    const raizT = await json(`./dados/${dir}/${FASE}.json`).then((d) => d[campo]).catch(() => ({}));
    if (FASE === 'beach') return raizT;
    const praia = await json(`./dados/${dir}/beach.json`).then((d) => d[campo]).catch(() => ({}));
    return { ...praia, ...raizT };
  };
  const vinculosRaiz = await comFallback('objetos', 'objetos');
  // sons (dados/sons/<pedaco>.json: id global -> OGG; scripts: DoSound por slot do objeto). Antes do 1o gesto nada toca.
  const som = criarSom();
  const sonsFase = await comFallback('sons', 'sons');
  const scriptsFase = await comFallback('scripts', 'objetos');
  const tocarSons = (lista, tabela, escala = 1) => {
    for (const s of lista) { const t = tabela[String(s.id)]; if (t) som.tocar(t.arquivo, { volume: s.volume * escala, variacao: s.variacao }); }
  };
  // som de um evento a uma distancia do Crash (d = 0: sem atenuacao)
  const tocarScript = (idx, tabela, nome, d = 0, opc) => tocarSons(escolherSons(idx, nome, opc), tabela, volumePorDistancia(d));

  const spawnCrash = cenaDados.entidades.find((e) => e.tipo_original === 'CRASH') || cenaDados.entidades.find((e) => e.categoria === 'jogador');
  const checkpoints = [];   // posicoes ja no sistema da raiz
  const itens = [];
  const caixas = [];   // regras em nucleo/caixas.js (scripts do original)
  const mecs = [], bolasMec = [], nosNav = [], objetosCena = [];   // objetosCena: registro (nome, modelo) para testes/depuracao   // mecanismos do percurso (nucleo/mecanismos.js, Atualizacao 30)
  const geoItem = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const geoMarca = new THREE.OctahedronGeometry(0.3);
  const resumoCenas = {};
  // criaturas (dados/scripts/<pedaco>.json, scripts e sub-scripts do objeto com nome e DoAnims):
  // - ocio: 1o DoAnim de sub-script *_IDLE do script inicial (slot 0), senao o do proprio, senao outro sub-script
  // - reacao, com o Crash a menos de raio_reacao_criatura_m: o script de reacao que a criatura tiver, pelo nome
  //   (SCARED, TAKEOFF, DEFEND, ANGRY_CHARGE, ATTACK, SHOOT..., FLUTTER, LOOKAROUND)
  // - golpe, com o Crash girando a menos de raio_golpe_giro_m: DAMAGED_SPIN / *_SPUN / *_HIT, uma vez, e volta
  // so valem clipes que existam no GLB. Raios do original: condicao 517 dos scripts (distancia^2 ao Crash, FUN_001284c0):
  // entra na reacao no menor raio "perto" (!517) da criatura e volta ao ocio acima do menor raio "longe" maior que ele
  // (ex.: caranguejo 5 m / 6 m, minhoca 3 m, macaco 4 m, gaivota 20 m); sem 517, raio_reacao_criatura_m (provisorio).
  // Caranguejo (COM_GLOBAL_CRAB_ROAM estado 3): Random > 0,75 -> HIDE (25%), senao ATTACK.
  const REACOES = [/_SCARED$/, /_TAKEOFF$/, /_DEFEND$/, /_ANGRY_CHARGE$/, /_ATTACK(_MELEE|_PRIMARY)?$/, /_SHOOT/, /_FLUTTER$/, /_LOOKAROUND$/];
  const REAGE = /ATTACK|CHARGE|ANGRY|SCARED|TAKEOFF|DEFEND|SHOOT|FLUTTER|LOOKAROUND/, ALVO_CRASH = /ATTACK|CHARGE|ANGRY|DO_TREE|CHASE/;
  const GOLPES = [/_DAMAGED_SPIN$/, /_SPUN$/, /_HIT$/, /_DAMAGED$/];
  const criaturas = [];
  let criaturasAnimadas = 0;
  const animarCriatura = (m, scriptsObj, nome, tabelaSons = {}, pontos = [], inst = null) => {
    const s0 = scriptsObj?.scripts.find((x) => x.slot === 0);
    if (!s0) return;
    const todos = [];
    for (const s of scriptsObj.scripts) for (const x of [s, ...(s.subscripts || [])]) if (!todos.some((t) => t.nome === x.nome)) todos.push(x);
    const clipeDe = (lista) => {
      for (const id of lista.flatMap((x) => x.doanim.flatMap((d) => d.animacoes))) {
        const c = m.userData.clipes.find((k) => k.name === `anim_${id}`);
        if (c) return c;
      }
      return null;
    };
    const subs = s0.subscripts || [];
    const ocio = clipeDe([...subs.filter((x) => /_IDLE$/.test(x.nome)), s0, ...subs.filter((x) => !/_IDLE$/.test(x.nome))]);
    if (!ocio) return;
    let scriptReacao = null;
    const porNome = (regras, guardar) => {
      for (const r of regras) {
        const lista = todos.filter((x) => r.test(x.nome) && !/ATTACK_CRAB/.test(x.nome));
        const c = clipeDe(lista);
        if (c) { if (guardar) scriptReacao = lista.find((x) => x.doanim.some((d) => d.animacoes.some((id) => `anim_${id}` === c.name))) || lista[0]; return c; }
      }
      return null;
    };
    const reacao = porNome(REACOES, true);
    // perseguicao: bloco de movimento tipo 0x48/0x68 (ir ate alvo) do script de reacao com alvo 251 (alvo atual) ou
    // 248 (investida): 2o float = velocidade (caranguejo ATTACK 2,8 m/s; macaco ANGRY_CHARGE 10 m/s)
    const movPersegue = (scriptReacao?.movimentos || []).find((x) => (x.tipo === 0x48 || x.tipo === 0x68) && [248, 251].includes(x.alvo));
    const velPersegue = movPersegue ? movPersegue.floats[0] : 0;
    const golpe = porNome(GOLPES);
    const esconder = porNome([/_HIDE$/]);
    const dist = todos.flatMap((x) => x.distancia_crash || []);
    const pertos = dist.filter((x) => x.perto && x.raio_m >= 1).map((x) => x.raio_m);
    const raio = pertos.length ? Math.min(...pertos) : cfg.raio_reacao_criatura_m;
    const longes = dist.filter((x) => !x.perto && x.raio_m > raio).map((x) => x.raio_m);
    const raioSair = longes.length ? Math.min(...longes) : raio;
    const mixer = new THREE.AnimationMixer(m);
    const acoes = { ocio: mixer.clipAction(ocio), reacao: reacao && mixer.clipAction(reacao), golpe: golpe && mixer.clipAction(golpe),
      esconder: esconder && esconder !== reacao && mixer.clipAction(esconder) };
    if (acoes.golpe) { acoes.golpe.setLoop(THREE.LoopOnce, 1); acoes.golpe.clampWhenFinished = true; }
    acoes.ocio.play();
    acoes.ocio.time = Math.random() * ocio.duration;   // fora de fase entre criaturas iguais
    criaturas.push({ m, mixer, acoes, modo: 'ocio', nome, raio, raioSair, raioDoScript: pertos.length > 0, velPersegue,
      casa: m.position.clone(), scriptReacao: scriptReacao?.nome ?? null, sons: indexarSons(scriptsObj), tabelaSons,
      clipes: { ocio: ocio.name, reacao: reacao?.name ?? null, golpe: golpe?.name ?? null, esconder: acoes.esconder ? esconder.name : null }, golpes: 0, pontos, iPonto: 0 });
    // interpretador da maquina de estados do script (nucleo/maquina.js): DoAnim uma vez/em loop conforme o estado espera
    // AnimationFinished, sub-scripts e retorno ao pai, TimeInUnit/Random/distancia 517, movimento do estado, toques por slot
    const cr = criaturas[criaturas.length - 1];
    cr.acaoAtual = acoes.ocio;
    cr.inst = inst || {};
    const clipeDoSlot = (args, ex) => {
      const slots = [...new Uint8Array(new Uint32Array([args[5] >>> 0]).buffer)].filter((v) => v !== 0xff);
      const d = (ex.sc.doanim || []).find((q) => q.slots.length === slots.length && q.slots.every((v, i) => v === slots[i])) || (ex.sc.doanim || [])[0];
      if (!d || !d.animacoes.length) return null;
      const id = d.animacoes[Math.floor(Math.random() * d.animacoes.length)];
      return { clipe: m.userData.clipes.find((k) => k.name === `anim_${id}`), mistura: d.mistura_s };
    };
    const ctx = {
      distancia2: () => (cr.m.position.x - j.x) ** 2 + (cr.m.position.y - j.y) ** 2 + (cr.m.position.z - j.z) ** 2,
      distCasa2: () => cr.m.position.distanceToSquared(cr.casa),
      distAlvo2: () => (cr.alvoAtual ? cr.m.position.distanceToSquared(cr.alvoAtual) : 1e30),
      jogadorGirando: () => j.giro > 0,
      temAlvo: () => (cr.alvoCrash ? Math.sqrt(ctx.distancia2()) < 12 : !cr.chegou),   // cond 13/21 (PROVISORIO): alvo ainda nao alcancado
      temRota: () => true,   // cond 14 (navegacao com rota): sem o grafo de navegacao do original, toda criatura passeia (PROVISORIO)
      bloqueado: () => cr.bloqueado,
      flags: cr.inst.flags ?? 0,
      int0: cr.inst.inteiros?.[0] ?? 0,
      toque: () => cr.toque,
      animTerminou: () => !cr.acaoAtual || (cr.acaoAtual.loop === THREE.LoopOnce && cr.acaoAtual.time >= cr.acaoAtual.getClip().duration - 0.02),
      animRestante: () => (cr.acaoAtual && cr.acaoAtual.loop === THREE.LoopOnce ? cr.acaoAtual.getClip().duration - cr.acaoAtual.time : 1e9),
      anim: (args, loop, ex) => {
        const r = clipeDoSlot(args, ex);
        if (!r?.clipe) return;
        const nova = mixer.clipAction(r.clipe);
        nova.reset(); nova.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); nova.clampWhenFinished = true; nova.play();
        if (cr.acaoAtual && cr.acaoAtual !== nova) cr.acaoAtual.crossFadeTo(nova, Math.max(0.05, Math.min(0.4, r.mistura)), false);
        cr.acaoAtual = nova; cr.clipeAtual = r.clipe.name; cr.animacoes++;
      },
      entrou: (nomeScript) => { cr.historico.push(nomeScript); if (cr.historico.length > 40) cr.historico.shift(); },
      chegou: () => cr.chegou,
      estadoMudou: () => { cr.chegou = false; cr.bloqueado = false; cr.salto = null; },
      som: (args, ex) => tocarScript(cr.sons, cr.tabelaSons, new RegExp(`^${ex.nome}$`), Math.sqrt(ctx.distancia2())),
      alvo: (nomeScript) => { cr.alvoCrash = ALVO_CRASH.test(nomeScript); },   // cmd 549: ATTACK mira o Crash, ROAM um ponto
      particula: (args, ex) => efeitoParticula?.(args, cr.m.position, ex.nome),
      quicar: (q) => {   // cmd 523: so quando o Crash esta em cima (pulo em cima da criatura / minhoca lanca)
        if (cr.toque === 'pulo' && q.altura > 0) quicarJogador(j, q.altura, q.gravidade);
      },
      destruir: () => { cr.morta = true; mortesCriaturas++; },
    };
    cr.animacoes = 0; cr.historico = []; cr.distAlvo = 0; cr.waypoint = null; cr.toque = null; cr.morta = false;
    if (scriptsObj?.sombra) criarSombra(m, scriptsObj.sombra);
    cr.mq = criarMaquina(scriptsObj, ctx);
    cr.ctx = ctx;
    criaturasAnimadas++;
  };
  const trocar = (c, modo) => {
    const nova = c.acoes[modo];
    if (!nova || c.modo === modo) return;
    nova.reset().play();
    c.acoes[c.modo].crossFadeTo(nova, modo === 'golpe' ? 0.08 : 0.3, false);
    c.modo = modo;
  };
  // --- criaturas pelo interpretador de scripts: modo derivado do script ativo, movimento do bloco do estado (nucleo/maquina.js)
  // Alvos dos movimentos (1o float inteiro): 248/251 = Crash quando o script mirou nele (cmd 549 em ATTACK/CHARGE), senao o
  // ponto atual; 252/254/250/1 = proximo ponto da rota ligada a instancia (ligacoes.caminhos/posicoes); 246 = onde nasceu.
  // Velocidade (PROVISORIO): tipo 0x48/0x68 com 2 floats = 1o (caranguejo 2,8/4,0), com 3+ = 2o (galinha 1,5/6, macaco 10/5);
  // voo 0x50 = 1o (gaivota 5, borboleta 4); limitada a 12 m/s. Sem rota: passeia ate 4 m de onde nasceu.
  const velDoMovimento = (mv) => {
    const f = mv.f || [];
    const v = mv.tipo === 0x50 ? f[0] : f.length >= 3 ? f[1] : f[0];
    return Math.max(0, Math.min(12, v || 0));
  };
  // grafo de navegacao (Atualizacao 30): criatura de chao SEM rota ligada passeia pelos nos (posicoes do rm2) alcancaveis perto de onde nasceu
  const cacheNav = new Map();
  const rotaNav = (c) => {
    const k = `${Math.round(c.casa.x / 30)},${Math.round(c.casa.z / 30)},${Math.round(c.casa.y / 6)}`;
    let g = cacheNav.get(k);
    if (!g) { g = construirGrafo(nosNav.filter((n) => Math.hypot(n.x - c.casa.x, n.z - c.casa.z) < 75 && Math.abs(n.y - c.casa.y) < 20), mundo); cacheNav.set(k, g); }
    return passeio(g, c.m.position, c.casa);
  };
  const proximoPonto = (c, voa) => {
    if (c.pontos.length) return c.pontos[c.iPonto % c.pontos.length];
    if (!voa && nosNav.length) {
      if (!c.navPts?.length || c.iNav >= c.navPts.length) { c.navPts = rotaNav(c); c.iNav = 0; c.navRotas = (c.navRotas || 0) + 1; }
      if (c.navPts.length) return c.navPts[c.iNav];
    }
    if (!c.waypoint) {
      const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 2.5;
      c.waypoint = new THREE.Vector3(c.casa.x + Math.sin(a) * r, c.casa.y + (voa ? 1 + Math.random() * 2 : 0), c.casa.z + Math.cos(a) * r);
    }
    return c.waypoint;
  };
  const avancarPonto = (c) => { if (c.pontos.length) c.iPonto = (c.iPonto + 1) % c.pontos.length; else if (c.navPts?.length) c.iNav++; c.waypoint = null; };
  const alvoDoMovimento = (c, mv, voa) => {
    if ([248, 251].includes(mv.alvo) && c.alvoCrash) return { p: j, crash: true };
    if (mv.alvo === 246) return { p: c.casa, crash: false };
    return { p: proximoPonto(c, voa), crash: false };
  };
  let mortesCriaturas = 0;
  // --- sombras pelos comandos de criacao do objeto (dados/scripts: objetos[].sombra; conversores/tt/twinsanity_scripts.py):
  // 187 SetShadow [alcance, intensidade, ?] (Crash 30/20/20, caixas 30/10/10, nitro 30/2/2), 188 SetShadowCircle (junta +
  // raios), 189 SetShadowMesh (segmento entre 2 juntas + raio). Projecao vertical no chao da colisao; formas solidas unidas
  // pelo stencil (cada pixel escurece uma vez). Objeto so com SetShadow = 1 disco do tamanho da caixa do modelo (PROVISORIO);
  // opacidade = intensidade / 32 x (1 - altura / alcance) (PROVISORIO: codigo nativo da sombra nao lido).
  const texForma = (w, h) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; const r = w / 2;
    g.beginPath(); g.arc(r, r, r - 1, Math.PI, 0); g.lineTo(w - 1, h - r); g.arc(r, h - r, r - 1, 0, Math.PI); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; return t;
  };
  const TEX_DISCO = texForma(64, 64), TEX_CAPSULA = texForma(64, 192);
  const geoSombra = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const matSombra = (tex, op) => new THREE.MeshBasicMaterial({ color: 0x000000, map: tex, alphaTest: 0.5, transparent: true, opacity: op,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  const sombras = [];
  const SOMBRAS_LIGADAS = new URLSearchParams(location.search).get('sombra') !== '0';
  const ossoDe = (raiz, k) => { let b = null; raiz.traverse((o) => { if (!b && o.isBone && new RegExp(`_j${k}$`).test(o.name)) b = o; }); return b; };
  const criarSombra = (raiz, dados) => {
    if (!dados || !SOMBRAS_LIGADAS) return null;
    const [alcance = 30, intensidade = 10] = dados.parametros || [];
    const op = Math.max(0.05, Math.min(0.75, intensidade / 32));
    const partes = [];
    for (const c of dados.circulos || []) { const osso = ossoDe(raiz, c.junta); if (osso) partes.push({ osso, raio: c.raio, mesh: new THREE.Mesh(geoSombra, matSombra(TEX_DISCO, op)) }); }
    for (const sg of dados.segmentos || []) {
      const a = ossoDe(raiz, sg.juntas[0]), b = ossoDe(raiz, sg.juntas[1]);
      if (a && b) partes.push({ osso: a, osso2: b, raio: [sg.raio, sg.raio], mesh: new THREE.Mesh(geoSombra, matSombra(TEX_CAPSULA, op)) });
    }
    if (!partes.length) {   // so SetShadow: disco pelo tamanho do modelo
      const bx = new THREE.Box3().setFromObject(raiz), r = Math.max(0.2, Math.min(1.2, Math.max(bx.max.x - bx.min.x, bx.max.z - bx.min.z) * 0.45));
      partes.push({ osso: null, raio: [r, r], mesh: new THREE.Mesh(geoSombra, matSombra(TEX_DISCO, op)) });
    }
    for (const q of partes) { q.mesh.renderOrder = 5; q.mesh.frustumCulled = false; q.mesh.userData.sombraOriginal = true; cena.add(q.mesh); }
    const s = { raiz, partes, alcance, op };
    sombras.push(s);
    return s;
  };
  const vA = new THREE.Vector3(), vB = new THREE.Vector3();
  const atualizarSombras = () => {
    for (const s of sombras) {
      let visivel = s.raiz.visible;
      for (let o = s.raiz.parent; o && visivel; o = o.parent) if (!o.visible) visivel = false;
      for (const q of s.partes) {
        if (!visivel) { q.mesh.visible = false; continue; }
        (q.osso || s.raiz).getWorldPosition(vA);
        if (q.osso2) q.osso2.getWorldPosition(vB); else vB.copy(vA);
        const cx = (vA.x + vB.x) / 2, cz = (vA.z + vB.z) / 2, cy = Math.max(vA.y, vB.y);
        const h = mundo.chao(cx, cy + 0.3, cz);
        const alt = h === null ? Infinity : cy - h;
        if (alt > s.alcance) { q.mesh.visible = false; continue; }
        q.mesh.visible = true;
        q.mesh.position.set(cx, h + 0.03, cz);
        q.mesh.material.opacity = s.op * Math.max(0.15, 1 - alt / s.alcance);
        if (q.osso2) {
          const dx = vB.x - vA.x, dz = vB.z - vA.z, d = Math.hypot(dx, dz);
          q.mesh.rotation.y = Math.atan2(dx, dz);
          q.mesh.scale.set(q.raio[0] * 2, 1, d + q.raio[0] * 2);
        } else { q.mesh.rotation.y = 0; q.mesh.scale.set(q.raio[0] * 2, 1, q.raio[1] * 2); }
      }
    }
  };
  // --- particulas dos scripts (DoParticle, cmd 10): sistemas de dados/particulas.json (secao 8 do Default.rm2), um unico
  // THREE.Points com cor por vertice e mistura aditiva. Forma/textura/tamanho do original nao decodificados (PROVISORIO).
  const SISTEMAS = (await json('./dados/particulas.json').catch(() => ({ global: [] }))).global || [];
  const MAX_P = 3000, vivas = [];
  const geoP = new THREE.BufferGeometry();
  geoP.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_P * 3), 3));
  geoP.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_P * 3), 3));
  geoP.setDrawRange(0, 0);
  const pontosP = new THREE.Points(geoP, new THREE.PointsMaterial({ size: 0.18, vertexColors: true, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
  pontosP.frustumCulled = false; pontosP.renderOrder = 10;
  cena.add(pontosP);
  const statsP = { emissoes: 0, sistemas: [] };
  const soltarParticulas = (indice, pos) => {
    const sis = SISTEMAS[indice];
    if (!sis || vivas.length >= MAX_P) return;
    for (const q of emitir(sis, pos)) if (vivas.length < MAX_P) vivas.push(q);
    statsP.emissoes++; statsP.sistemas.push(sis.nome); if (statsP.sistemas.length > 20) statsP.sistemas.shift();
  };
  const particulasScript = (obj, regra, pos, reserva = []) => {
    const ids = particulasDoScript(obj, regra);
    for (const i of ids.length ? ids : reserva) soltarParticulas(i, pos);
  };
  const efeitoParticula = (args, pos) => soltarParticulas(indiceDoComando(args), pos);
  const atualizarParticulas = (dt) => {
    passoParticulas(vivas, dt);
    const P = geoP.attributes.position.array, C = geoP.attributes.color.array;
    for (let i = 0; i < vivas.length; i++) {
      const q = vivas[i], c = corDe(q);
      P[3 * i] = q.x; P[3 * i + 1] = q.y; P[3 * i + 2] = q.z;
      C[3 * i] = c[0] * c[3] * 2; C[3 * i + 1] = c[1] * c[3] * 2; C[3 * i + 2] = c[2] * c[3] * 2;   // 128 = 1,0 no PS2
    }
    geoP.setDrawRange(0, vivas.length);
    geoP.attributes.position.needsUpdate = true; geoP.attributes.color.needsUpdate = true;
  };
  const atualizarCriaturaScript = (c, dt, girando, d) => {
    if (c.morta) { if (c.m.visible) { c.m.visible = false; } return; }
    const mq = c.mq;
    // toques do Crash -> script do SLOT do objeto (como nas caixas): 6 giro, 5 pular em cima
    const dh = Math.hypot(c.m.position.x - j.x, c.m.position.z - j.z), acima = j.y - c.m.position.y;
    if (!mq.retorno.length) {
      // toque do Crash (nucleo/jogador.js toqueDoJogador): 7 golpe forte, 9 deslize, 6 giro, 5 pulo em cima (slots do objeto)
      const toque = toqueDoJogador(j, c.m.position.x, c.m.position.y, c.m.position.z, { raioGiro: cfg.raio_golpe_giro_m });
      if (toque) {
        c.toque = toque;
        const slot = { giro: 6, pulo: 5, golpe_forte: 7, deslizar: 9 }[toque];
        const n = tocarSlot(mq, slot) || (toque === 'golpe_forte' || toque === 'deslizar' ? tocarSlot(mq, 6) : null);
        if (n) { c.golpes++; golpesCriaturas++; c.ultimoToque = n; tocarScript(c.sons, c.tabelaSons, new RegExp(`^${n}$`), d); }
        else c.toque = null;
      }
    }
    if (mq.retorno.length && mq.raiz.t > 6 && !mq.destruido) mq.raiz.fim = true;   // script de toque que nao termina: volta ao pai
    passoMaquina(mq, dt);
    if (!mq.retorno.length) c.toque = null;
    const folha = scriptFolha(mq.raiz).nome;
    c.script = caminhoDe(mq.raiz).join(' > ');
    c.modo = mq.destruido || c.morta ? 'morta' : mq.retorno.length ? 'golpe' : /HIDE|BURROW/.test(c.script) ? 'esconder' : REAGE.test(c.script) ? 'reacao' : 'ocio';
    const mv = movimentoAtivo(mq.raiz);
    c.mov = mv ? { tipo: mv.tipo, alvo: mv.alvo, vel: mv.f[0] } : null;
    c.distAlvo = 0;
    c.alvoAtual = null;
    let ferePerto = false;
    if (mv && [0x48, 0x68, 0x50, 0x53, 0x56].includes(mv.tipo)) {
      const voa = mv.tipo !== 0x48 && mv.tipo !== 0x68;
      const vel = velDoMovimento(mv);
      const { p: alvo, crash } = alvoDoMovimento(c, mv, voa);
      c.alvoAtual = alvo;
      const dx = alvo.x - c.m.position.x, dz = alvo.z - c.m.position.z, dist = Math.hypot(dx, dz);
      c.distAlvo = dist;
      c.noAlvoCrash = crash;
      ferePerto = crash;
      const parar = crash ? 0.8 : 0.4;
      if (dist <= parar + 0.05) { c.chegou = true; if (!crash) avancarPonto(c); }
      if (dist > parar && vel > 0) {
        const passo = Math.min(dist - parar, vel * dt);
        const nx = c.m.position.x + dx / dist * passo, nz = c.m.position.z + dz / dist * passo;
        if (voa) {
          const ay = (alvo.y ?? c.m.position.y) + (crash ? 0.8 : 0);
          const ny = c.m.position.y + Math.sign(ay - c.m.position.y) * Math.min(Math.max(2, vel * 0.5) * dt, Math.abs(ay - c.m.position.y));
          c.m.position.set(nx, ny, nz);
        } else {
          const h = mundo.chao(nx, c.m.position.y + 1.0, nz);
          if (h !== null && Math.abs(h - c.m.position.y) < 1.0) c.m.position.set(nx, h, nz);
          else { c.bloqueado = true; c.chegou = true; avancarPonto(c); }   // bloqueado (cond 8): outro destino
        }
        c.m.rotation.y = Math.atan2(dx, dz);
        c.andou = (c.andou || 0) + passo;
      }
    } else if (mv && (mv.tipo === 0x2a || mv.tipo === 0x2f)) {
      // salto/impulso (PROVISORIO): 0x2a = (vertical, gravidade) so na altura do modelo; 0x2f = (para frente, vertical, gravidade)
      if (!c.salto) c.salto = { vy: mv.tipo === 0x2f ? (mv.f[1] ?? 0) : (mv.f[0] ?? 0), g: (mv.tipo === 0x2f ? mv.f[2] : mv.f[1]) || 10, dy: 0, fwd: mv.tipo === 0x2f ? mv.f[0] : 0 };
      const s = c.salto;
      s.vy -= s.g * dt; s.dy = Math.max(-1.2, Math.min(4, s.dy + s.vy * dt));
      if (s.fwd) { c.m.position.x += Math.sin(c.m.rotation.y) * s.fwd * dt; c.m.position.z += Math.cos(c.m.rotation.y) * s.fwd * dt; }
      const h = mundo.chao(c.m.position.x, c.m.position.y + 1.0, c.m.position.z);
      if (h !== null) c.m.position.y = Math.max(h + Math.min(0, s.dy), h + s.dy);
    }
    // dano no Crash: criatura em script de ataque (mirando o Crash) encostando, sem o giro
    if ((ferePerto || (c.alvoCrash && REAGE.test(c.script))) && c.modo === 'reacao' && !girando && d < cfg.raio_jogador_m + 0.6 && agoraDano - ultimoDano > 1.5) {
      ultimoDano = agoraDano; ferirJogador(j);
    }
    c.mixer.update(dt);
  };
  let girosVistos = 0, ultimoDano = -10, agoraDano = 0;
  const atualizarCriaturas = (dt) => {
    agoraDano += dt;
    let reagindo = 0;
    // giro como evento (contador do nucleo): conta mesmo se comecou e acabou entre dois quadros lentos
    const girando = j.giro > 0 || j.giros > girosVistos;
    girosVistos = j.giros;
    for (const c of criaturas) {
      // distancia 3D, como a condicao 517 do original
      const d = Math.hypot(c.m.position.x - j.x, c.m.position.y - j.y, c.m.position.z - j.z);
      if (c.mq) { atualizarCriaturaScript(c, dt, girando, d); if (c.modo !== 'ocio' && c.modo !== 'morta') reagindo++; continue; }
      const reagindoJa = c.modo === 'reacao' || c.modo === 'esconder';
      const perto = d < (reagindoJa ? c.raioSair : c.raio);
      if (c.modo === 'golpe' && c.acoes.golpe.isRunning()) { /* termina o golpe */ }
      else if (girando && c.acoes.golpe && d < cfg.raio_golpe_giro_m && Math.abs(c.m.position.y - j.y) < 2) {
        trocar(c, 'golpe'); c.golpes++; golpesCriaturas++;
        tocarScript(c.sons, c.tabelaSons, /_DAMAGED_SPIN$|_SPUN$|_HIT$|_DAMAGED$/, d);
      }
      else if (perto && reagindoJa) { /* segue reagindo ate passar do raio de saida */ }
      else if (perto && (c.acoes.reacao || c.acoes.esconder)) {
        const antes = c.modo;
        trocar(c, c.acoes.esconder && (!c.acoes.reacao || Math.random() > 0.75) ? 'esconder' : 'reacao');
        if (antes === 'ocio' && c.scriptReacao) tocarScript(c.sons, c.tabelaSons, c.scriptReacao, d);   // som do script de reacao (ex.: ATTACK_MELEE)
      }
      else trocar(c, 'ocio');
      if (c.modo !== 'ocio') reagindo++;
      // movimento: na reacao, vai ate o Crash na velocidade do script (para a 0,8 m); no ocio, volta para casa
      if (c.velPersegue > 0 && c.modo !== 'golpe' && c.modo !== 'esconder') {
        const alvo = c.modo === 'reacao' ? { x: j.x, z: j.z } : c.casa;
        const dx = alvo.x - c.m.position.x, dz = alvo.z - c.m.position.z, dist = Math.hypot(dx, dz);
        const parar = c.modo === 'reacao' ? 0.8 : 0.2;
        if (dist > parar) {
          const passo = Math.min(dist - parar, c.velPersegue * dt);
          const nx = c.m.position.x + dx / dist * passo, nz = c.m.position.z + dz / dist * passo;
          const h = mundo.chao(nx, c.m.position.y + 1.0, nz);
          if (h !== null && Math.abs(h - c.m.position.y) < 1.0) { c.m.position.set(nx, h, nz); c.m.rotation.y = Math.atan2(dx, dz); }
        }
        // encostou no Crash atacando, sem o giro: dano
        if (c.modo === 'reacao' && !girando && d < cfg.raio_jogador_m + 0.6 && agoraDano - ultimoDano > 1.5) {
          ultimoDano = agoraDano; ferirJogador(j);
        }
      }
      c.mixer.update(dt);
    }
    if (reagindo !== ultimoReagindo || golpesCriaturas !== golpesPublicados || mortesCriaturas !== mortesPublicadas) {
      ultimoReagindo = reagindo; golpesPublicados = golpesCriaturas;
      mortesPublicadas = mortesCriaturas; estado({ criaturas_reagindo: reagindo, golpes_criaturas: golpesCriaturas, criaturas_mortas: mortesCriaturas });
    }
  };
  let atualizarChefe = () => {}, girosChefe = 0;
  let ultimoReagindo = -1, golpesCriaturas = 0, golpesPublicados = 0, mortesPublicadas = 0;
  const spawnsPeca = {};
  const dadosChefe = {};
  const pVec = new THREE.Vector3(), qPeca = new THREE.Quaternion(), qEnt = new THREE.Quaternion();
  await Promise.all(pecas.filter((p) => !p.chunk.endsWith('\\alwayson')).map(async (p) => {
    const raiz = p.chunk === CHUNK_RAIZ;
    const idCena = ligacoes.chunks[p.chunk]?.cena_asset_id;
    if (!idCena) return;
    const nome = p.chunk.split('\\').pop();
    let rotasPeca = { posicoes: {}, caminhos: {}, instancias: {} };
    const [dados, vinculos, scriptsPeca, sonsPeca] = await Promise.all([
      raiz ? cenaDados : json(manifesto.url(manifesto.get(idCena))),
      raiz ? vinculosRaiz : json(`./dados/objetos/${nome}.json`).then((d) => d.objetos).catch(() => ({})),
      json(`./dados/scripts/${nome}.json`).then((d) => { rotasPeca = d.rotas || { posicoes: {}, caminhos: {} }; return d.objetos; }).catch(() => ({})),
      json(`./dados/sons/${nome}.json`).then((d) => d.sons).catch(() => ({})),
    ]);
    const M = new THREE.Matrix4().fromArray(p.matriz);
    qPeca.setFromRotationMatrix(M);
    for (const q of Object.values(rotasPeca.posicoes || {})) nosNav.push(new THREE.Vector3(...q).applyMatrix4(M));   // nos do grafo de navegacao (nucleo/navegacao.js)
    let instanciadas = 0, comModelo = 0;
    await Promise.all(dados.entidades.map(async (e) => {
      if (e.tipo_original === 'CRASH' && !spawnsPeca[nome]) {   // ?inicio=<pedaco>: o Crash nasce no CRASH do pedaco (no mundo da montagem)
        const q = pVec.set(...e.posicao_m).applyMatrix4(M);
        spawnsPeca[nome] = { x: q.x, y: q.y, z: q.z, guinada: THREE.MathUtils.degToRad(e.guinada_graus || 0) + Math.atan2(M.elements[8], M.elements[10]) };
      }
      if (e.tipo_original === 'CRASH' || e.categoria === 'jogador') return;   // o Crash nasce so na raiz (ou no ?inicio)
      if (['som', 'gatilho', 'camera', 'regiao', 'luz'].includes(e.categoria)) return;
      const pos = pVec.set(...e.posicao_m).applyMatrix4(M).clone();
      if (/CHECKPOINT/.test(e.tipo_original || '') && !/CRATE/.test(e.tipo_original || '')) checkpoints.push(pos);   // a caixa de checkpoint salva ao quebrar
      const ehItem = e.categoria === 'item';
      let m = await modeloDoObjeto(vinculos, e.propriedades?.objeto_id).catch((err) => { console.warn(err); return null; });
      if (m) {
        m.position.copy(pos);
        m.quaternion.copy(qPeca);
        if (e.rotacao) m.quaternion.multiply(qEnt.set(...e.rotacao));
        if (m.userData.clipes.length) {
          // pontos de caminho da instancia (ligacoes.posicoes / ligacoes.caminhos -> rm2 camada N, subsecoes 3 e 4), no mundo
          const camadaN = String(e.camada || '').replace('camada_', '');
          const lig = e.propriedades?.ligacoes || {};
          const pts = [];
          for (const id of lig.caminhos || []) for (const q of rotasPeca.caminhos[`${camadaN}:${id}`] || []) pts.push(new THREE.Vector3(...q).applyMatrix4(M));
          for (const id of lig.posicoes || []) { const q = rotasPeca.posicoes[`${camadaN}:${id}`]; if (q) pts.push(new THREE.Vector3(...q).applyMatrix4(M)); }
          animarCriatura(m, scriptsPeca[String(e.propriedades?.objeto_id)], e.tipo_original, sonsPeca, pts, rotasPeca.instancias?.[e.id_original]);
        }
        comModelo++;
      } else {
        m = new THREE.Mesh(ehItem ? geoItem : geoMarca, new THREE.MeshBasicMaterial({ color: CORES[e.categoria] ?? 0xffffff }));
        m.position.set(pos.x, pos.y + (ehItem ? 0.25 : 0.4), pos.z);
        if (/INVISIBLE|BOSSTRIGGER|LEVEL_CONTROLLER/.test(e.tipo_original || '')) m.visible = false;   // marcadores de gatilho: nao desenha
      }
      cena.add(m);
      instanciadas++;
      const oid = e.propriedades?.objeto_id;
      objetosCena.push({ nome: e.tipo_original, peca: nome, id: e.id_original, oid, m });
      {   // mecanismos: plataforma (184), pendulo (188), tora que cai (187), planta piranha (306)
        const inst = rotasPeca.instancias?.[e.id_original], at = { x: pos.x, y: pos.y, z: pos.z };
        let q = null;
        if (oid === 184 || oid === 188 || oid === 187 || oid === 306) {
          m.updateMatrixWorld(true);
          const bx = new THREE.Box3().setFromObject(m), guin = new THREE.Euler().setFromQuaternion(m.quaternion, 'YXZ').y;
          if (oid === 184) q = criarPlataforma({ ...at, meiaX: (bx.max.x - bx.min.x) / 2, meiaZ: (bx.max.z - bx.min.z) / 2, subida: inst?.floats?.[3] > 0 ? inst.floats[3] : undefined });
          else if (oid === 188) q = criarPendulo({ ...at, guinada: guin, fase: (Number(String(e.id_original).split(':')[1]) % 4) });
          else if (oid === 187) q = criarToraQueda({ ...at, altura: Math.max(8, bx.max.y - at.y) });
          else q = criarPiranha(at);
          Object.assign(q, { m, qBase: m.quaternion.clone(), sons: indexarSons(scriptsPeca[String(oid)]), tabelaSons: sonsPeca });
          mecs.push(q);
        }
      }
      if (nome === 'bossarea') {
        if (oid === 594) {   // act_CORTEX_TRAINING_MINIBOSS: corpo do chefe + posicoes da arena (rotas da instancia, no mundo)
          const camadaB = String(e.camada || '').replace('camada_', '');
          dadosChefe.corpo = m;
          dadosChefe.posicoes = (e.propriedades?.ligacoes?.posicoes || []).map((id) => {
            const q = rotasPeca.posicoes[`${camadaB}:${id}`];
            return q ? { id, ...new THREE.Vector3(...q).applyMatrix4(M) } : null;
          }).filter(Boolean);
        } else if (oid === 396) { dadosChefe.prancha = m; dadosChefe.vinculos = vinculos; }                  // act_CORTEX_HOVERBOARD
        else if (oid === 817) m.visible = false;                         // Cortex da cutscene (mesmo modelo): o chefe e o 594
      }
      if (m.isGroup && COLISAO_OBJETOS.has(e.propriedades?.objeto_id)) {   // piso (620) e altar (627) da arena: sem colisao no .rm2
        m.updateMatrixWorld(true);
        m.traverse((o) => {
          if (!o.isMesh) return;
          const g = o.geometry, pos = g.attributes.position, idx = g.index, cont = idx ? idx.count : pos.count, w = new THREE.Vector3();
          for (let i = 0; i < cont; i++) { w.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld); trisObjetos.push(w.x, w.y, w.z); }
        });
      }
      const tipoCx = ehItem || /CHECKPOINTCRATE/.test(e.tipo_original || '') ? tipoDaCaixa(e.tipo_original || '') : null;   // a caixa de checkpoint vem como 'spawn'
      if (tipoCx) {
        m.updateMatrixWorld(true);
        const bx = new THREE.Box3().setFromObject(m);
        criarSombra(m, scriptsPeca[String(e.propriedades?.objeto_id)]?.sombra);
        caixas.push({ tipo: tipoCx, m, x: m.position.x, y: bx.min.y, z: m.position.z, altura: Math.max(0.3, Math.min(2, bx.max.y - bx.min.y)), largura: Math.max(bx.max.x - bx.min.x, bx.max.z - bx.min.z), quebrada: false, contagem: null,
          chave: `${nome}:${e.id_original}`, liga: (e.propriedades?.ligacoes?.instancias || []).map((i) => `${nome}:${String(e.camada || '').replace('camada_', '')}:${i}`),
          sons: indexarSons(scriptsPeca[String(e.propriedades?.objeto_id)]), tabelaSons: sonsPeca, scripts: scriptsPeca[String(e.propriedades?.objeto_id)] });
      } else if (ehItem && !/CHECKPOINT|LEVELCRATE/i.test(e.tipo_original || '')) {
        {
          const col = tipoDoColetavel(e.tipo_original || '');
          itens.push({ e, m, pego: false, gira: /WUMPA|GEM|CRYSTAL|EXTRALIFE|HEALTH/i.test(e.tipo_original || ''), tipo: col?.tipo ?? 'outro', cor: col?.cor,
            sons: indexarSons(scriptsPeca[String(oid)]), tabelaSons: sonsPeca });
        }
      }
    }));
    resumoCenas[dados.id_cena] = { entidades: dados.entidades.length, instanciadas, placeholders: instanciadas - comModelo, com_modelo: comModelo,
      por_categoria: dados.estatisticas?.por_categoria || {} };
  }));
  if (trisObjetos.length) {   // refaz a colisao com os objetos solidos (a grade de perigo e a camera seguem as do .rm2)
    const perigo = mundo.perigo;
    mundo = criarColisao(new Float32Array([...tris, ...trisObjetos]), { celula: 2 });
    if (perigo) mundo.perigo = perigo;
  }
  estado({ cenas: resumoCenas, criaturas_animadas: criaturasAnimadas, materiais: { ...resumoMateriais, tabela: MATERIAIS.size } });
  const instanciadas = Object.values(resumoCenas).reduce((t, c) => t + c.instanciadas, 0);

  // ------------------------------------------------------------ jogador
  let [sx, sy, sz] = spawnCrash.posicao_m;
  let guinada0 = THREE.MathUtils.degToRad(spawnCrash.guinada_graus || 0);
  const inicio = new URLSearchParams(location.search).get('inicio');   // ?inicio=bossarea: comeca no CRASH daquele pedaco
  if (inicio && spawnsPeca[inicio]) ({ x: sx, y: sy, z: sz, guinada: guinada0 } = spawnsPeca[inicio]);
  estado({ inicio: inicio && spawnsPeca[inicio] ? inicio : null, inicios: Object.keys(spawnsPeca).sort() });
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
  const modeloCrash = await modeloDoObjeto(vinculosRaiz, spawnCrash.propriedades?.objeto_id ?? 0).catch((err) => { console.warn(err); return null; });
  if (modeloCrash) {
    capsula.visible = false;
    nariz.visible = false;
    corpo.add(modeloCrash);
  }
  estado({ modelo_jogador: modeloCrash ? 'skin' : 'capsula' });

  // animacao do Crash pelo estado do nucleo: estado -> script do original (secao 10/1, pelo nome) -> 1o DoAnim do
  // script -> slot -> animacao (secao 10/2) = clipe anim_<id> do GLB (conversores/tt/twinsanity_scripts.py).
  const ESTADO_SCRIPT = { parado: 'COM_CRASH_IDLE', ocioso: 'COM_CRASH_IDLE', andando: 'COM_CRASH_RUN',
    caindo: 'COM_GENERIC_CHARACTER_LONG_FALL', girando: 'COM_CRASH_SPIN' };
  const scriptDoEstado = () => (j.estado === 'andando' && j.caminhando ? 'COM_GENERIC_CHARACTER_WALK' : j.estado === 'pulando'
    ? (Math.hypot(j.vx || 0, j.vz || 0) > 1 ? 'COM_GENERIC_CHARACTER_RUNNING_JUMP' : 'COM_GENERIC_CHARACTER_STANDING_JUMP')
    : ESTADO_SCRIPT[j.estado]);
  const ATERRISSAR = new Set(['COM_GENERIC_CHARACTER_SOFT_LAND', 'COM_GENERIC_CHARACTER_MOVING_LAND']);
  const UMA_VEZ = new Set(['COM_GENERIC_CHARACTER_RUNNING_JUMP', 'COM_GENERIC_CHARACTER_STANDING_JUMP', 'COM_GENERIC_CHARACTER_DOUBLE_JUMP', 'COM_CRASH_SPIN', ...ATERRISSAR]);
  let mixer = null, acaoAtual = null, scriptAtual = null, clipeAtual = null;
  const vistos = { pulos: j.pulos, giros: j.giros, noChao: true };   // o nascimento nao conta como aterrissagem
  const historico = [];   // scripts tocados, em ordem (os testes conferem sem depender da taxa de quadros)
  const objetoCrash = scriptsFase[String(spawnCrash.propriedades?.objeto_id ?? 0)];
  const sombraCrash = modeloCrash ? criarSombra(modeloCrash, objetoCrash?.sombra) : null;   // 5 circulos + 12 segmentos nas juntas
  const scriptsCrash = modeloCrash ? objetoCrash?.scripts || [] : [];
  const sonsCrash = indexarSons(objetoCrash);
  const somCrash = (nome) => tocarScript(sonsCrash, sonsFase, nome);
  const sonsFruta = indexarSons(scriptsFase['358']);   // MOBILEWUMPA
  const svCrash = { pulos: j.pulos, giros: j.giros };
  const animDoScript = (nome) => scriptsCrash.find((x) => x.nome === nome && x.doanim.some((d) => d.animacoes.length))
    ?.doanim.find((d) => d.animacoes.length);
  if (modeloCrash?.userData.clipes.length && scriptsCrash.length) mixer = new THREE.AnimationMixer(modeloCrash);
  // morte (scripts COM_CRASH_DEFAULT_DEATH / COM_CRASH_FALLING_DEATH): fase 'queda' toca o slot 82 (anim 654), 'anjo' o slot 83
  // (anim 1206, 3 s: o Crash flutua), 'subida' sobe e some. Nao ha objeto/modelo "anjo" nos dados do jogo (nenhuma string ANGEL
  // nos .rm2/.sm2): o anjo e o proprio Crash na anim 1206 + um halo sintetico (PROVISORIO).
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 8, 24), new THREE.MeshBasicMaterial({ color: 0xfff080, transparent: true }));
  halo.rotation.x = Math.PI / 2; halo.visible = false; corpo.add(halo);
  const matsCrash = [];
  corpo.traverse((o) => { if (o.isMesh && o !== halo) for (const m of [].concat(o.material)) if (!matsCrash.includes(m)) { m.userData.t0 = m.transparent; matsCrash.push(m); } });
  const opacidadeCrash = (v) => { for (const m of matsCrash) { m.transparent = v < 1 || !!m.userData.t0; m.opacity = v; } };
  let faseMortePassada = null, subidaY = 0;
  // anim de um slot nos scripts da morte (COM_CRASH_DEFAULT_DEATH e seus sub-scripts, ex.: o generico id 25)
  const animDoSlot = (slot) => {
    const sd = scriptsCrash.find((x) => x.nome === 'COM_CRASH_DEFAULT_DEATH');
    for (const sc of [sd, ...(sd?.subscripts || [])]) {
      const d = sc?.doanim.find((q) => q.slots.includes(slot) && q.animacoes.length);
      if (d) return d;
    }
    return null;
  };
  const animarMorte = (dt) => {
    const m = j.morrendo;
    if (!m) {
      if (faseMortePassada) {
        // reaparecer: para TODAS as acoes (a da morte fica presa na ultima pose com clampWhenFinished) e forca o ocioso
        faseMortePassada = null; mixer?.stopAllAction(); scriptAtual = null; acaoAtual = null; clipeAtual = null;
        halo.visible = false; opacidadeCrash(1); subidaY = 0; vistos.noChao = j.noChao; vistos.pulos = j.pulos; vistos.giros = j.giros;
        historico.push('reaparecer'); estado({ animacao: { estado: j.estado, script: null, clipe: null, historico: [...historico] } });
      }
      return false;
    }
    const f = faseMorte(m);
    const chave = `${m.cena}:${f.indice}`;
    if (chave !== faseMortePassada) {
      faseMortePassada = chave;
      const d = f.slot != null ? animDoSlot(f.slot) : null;
      const clipe = d && modeloCrash?.userData.clipes.find((c) => c.name === `anim_${d.animacoes[0]}`);
      if (clipe && mixer) {
        const nova = mixer.clipAction(clipe); nova.reset(); nova.setLoop(THREE.LoopOnce, 1); nova.clampWhenFinished = true; nova.play();
        if (acaoAtual && acaoAtual !== nova) acaoAtual.crossFadeTo(nova, Math.max(0.05, d.mistura_s), false);
        acaoAtual = nova;
      }
      scriptAtual = 'COM_CRASH_DEFAULT_DEATH'; if (f.slot != null) clipeAtual = clipe?.name ?? null;
      historico.push(`morte_${f.fase}:${f.slot != null ? clipe?.name ?? '-' : '-'}`);
      estado({ animacao: { estado: 'morrendo', script: scriptAtual, clipe: clipeAtual, fase: f.fase, cena: m.cena, historico: [...historico] } });
    }
    halo.visible = m.cena === 'anjo' && f.fase !== 'queda';
    halo.position.y = 2.1;
    if (f.fase === 'lancado') subidaY = 1.5 * Math.sin(Math.min(1, f.t / 1.36) * Math.PI);   // arremessado (movimento tipo 42: PROVISORIO)
    if (f.fase === 'subida') {
      subidaY = (m.cena === 'anjo' ? 2.0 * f.t : 0);   // anjo sobe 2 m/s (PROVISORIO; o movimento tipo 42 do estado 7 nao foi decodificado)
      opacidadeCrash(Math.max(0, 1 - f.t / (m.cena === 'generico' ? 0.5 : 1.2)));
    }
    if (mixer) mixer.update(dt);
    return true;
  };
  const animar = (dt) => {
    if (animarMorte(dt) || !mixer) return;
    let nome = scriptDoEstado();
    // pulo e giro sao eventos (como no original, o botao dispara o script): valem mesmo se o estado ja mudou
    // entre dois quadros; e o clipe de uma vez segue ate o fim antes do proximo estado (ex.: pulo -> queda)
    let forcar = false;
    if (j.pulos > vistos.pulos && j.tipoPulo === 'duplo') { nome = 'COM_GENERIC_CHARACTER_DOUBLE_JUMP'; forcar = true; }
    else if (j.pulos > vistos.pulos) { nome = Math.hypot(j.vx || 0, j.vz || 0) > 1 ? 'COM_GENERIC_CHARACTER_RUNNING_JUMP' : 'COM_GENERIC_CHARACTER_STANDING_JUMP'; forcar = true; }
    if (j.giros > vistos.giros) { nome = 'COM_CRASH_SPIN'; forcar = true; }
    // aterrissagem (evento: estava no ar e tocou o chao): parado -> SOFT_LAND (anim 6), correndo -> MOVING_LAND (anim 60)
    if (!forcar && j.noChao && !vistos.noChao && j.estado !== 'girando') {
      nome = j.estado === 'andando' ? 'COM_GENERIC_CHARACTER_MOVING_LAND' : 'COM_GENERIC_CHARACTER_SOFT_LAND'; forcar = true;
    }
    vistos.pulos = j.pulos; vistos.giros = j.giros; vistos.noChao = j.noChao;
    // a aterrissagem parada segue ate o fim enquanto o Crash nao anda; andando, a corrida assume logo
    if (!forcar && ATERRISSAR.has(scriptAtual) && acaoAtual?.isRunning() && ['parado', 'ocioso'].includes(j.estado)) nome = scriptAtual;
    if (!forcar && /JUMP$/.test(scriptAtual || '') && acaoAtual?.isRunning() && !j.noChao) nome = scriptAtual;
    if (!forcar && scriptAtual === 'COM_CRASH_SPIN' && acaoAtual?.isRunning()) nome = scriptAtual;
    if (forcar || nome !== scriptAtual) {
      scriptAtual = nome;
      const d = animDoScript(nome);
      const clipe = d && modeloCrash.userData.clipes.find((c) => c.name === `anim_${d.animacoes[0]}`);
      if (clipe) {
        const nova = mixer.clipAction(clipe);
        nova.reset();
        nova.setLoop(UMA_VEZ.has(nome) ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        nova.clampWhenFinished = true;
        nova.play();
        if (acaoAtual && acaoAtual !== nova) acaoAtual.crossFadeTo(nova, Math.max(0.05, d.mistura_s), false);
        acaoAtual = nova;
      }
      clipeAtual = clipe?.name ?? null;
      historico.push(`${nome}:${clipe?.name ?? '-'}`);
      if (historico.length > 50) historico.shift();
      estado({ animacao: { estado: j.estado, script: nome, clipe: clipe?.name ?? null, historico: [...historico] } });
    }
    mixer.update(dt);
  };

  // camera (dados/cameras/<pedaco>.json, conversores/tt/twinsanity_cenario.py --cameras): zonas do jogo = caixas
  // orientadas; com o Crash dentro, a camera mistura (no tempo de mistura da zona) para o pitch/yaw/distancia dela.
  // Fora das zonas: padrao provisorio = o valor mais comum nas zonas (10 m, 30 graus) e o yaw atual.
  // Os controles sao relativos ao yaw atual da camera ("cima" anda para longe dela).
  const USAR_YAW_ZONA = new URLSearchParams(location.search).get('cam_yaw') !== '0';   // ligado por padrao (Atualizacao 20)
  // Convencao do yaw da zona (conferida nos dados, Atualizacao 20): na sequencia de zonas do caminho da praia (6 -> 5 -> 9 -> 7 -> 8) o
  // yaw da zona = direcao do percurso + 180 graus, ou seja, e a direcao do ALVO para a CAMERA; o jogo usa yaw = direcao em que a
  // camera olha, entao yaw_jogo = yaw_zona + 180. `?cam_yaw_ajuste=graus` soma um ajuste extra (conferencia).
  const YAW_AJUSTE = THREE.MathUtils.degToRad(Number(new URLSearchParams(location.search).get('cam_yaw_ajuste')) || 0);   // Atualizacao 30: yaw da zona = direcao em que a camera OLHA (camera atras do Crash); antes +180 (?cam_yaw_ajuste=180 volta ao antigo)
  const CAM_PADRAO = { distancia_m: cfg.camera_distancia_m ?? 10, pitch_graus: cfg.camera_pitch_graus ?? 30 };
  const zonas = [];
  await Promise.all(pecas.map(async (p) => {
    const nome = p.chunk.split('\\').pop();
    const d = await json(`./dados/cameras/${nome}.json`).catch(() => null);
    const M = new THREE.Matrix4().fromArray(p.matriz);
    const qP = new THREE.Quaternion().setFromRotationMatrix(M);
    for (const c of d?.cameras || []) {
      const q = qP.clone().multiply(new THREE.Quaternion(...c.rotacao));
      zonas.push({ ...c, pedaco: nome, yawPeca: Math.atan2(M.elements[8], M.elements[10]), centro: new THREE.Vector3(...c.posicao).applyMatrix4(M), qInv: q.clone().invert(), m: new THREE.Vector3(...c.meia_dimensao) });
    }
  }));
  const CAM_FOLGA_M = 0.35, CAM_MIN_M = 1.2;
  const cam = { semColisao: new URLSearchParams(location.search).get('cam_colisao') === '0', yaw: guinada0, pitch: THREE.MathUtils.degToRad(CAM_PADRAO.pitch_graus), dist: CAM_PADRAO.distancia_m, zona: null };
  const fwd = new THREE.Vector3(), dir = new THREE.Vector3();
  const atualizarEixos = () => { fwd.set(Math.sin(cam.yaw), 0, Math.cos(cam.yaw)); dir.set(-fwd.z, 0, fwd.x); };
  atualizarEixos();
  const alvoCam = new THREE.Vector3(j.x, j.y, j.z);
  const vLocal = new THREE.Vector3();
  const zonaDoCrash = () => zonas.find((z) => {
    vLocal.set(j.x, j.y + 0.5, j.z).sub(z.centro).applyQuaternion(z.qInv);
    return Math.abs(vLocal.x) <= z.m.x && Math.abs(vLocal.y) <= z.m.y && Math.abs(vLocal.z) <= z.m.z;
  });
  const angAlvo = (de, para) => de + Math.atan2(Math.sin(para - de), Math.cos(para - de));   // caminho mais curto
  const vistaCima = Number(new URLSearchParams(location.search).get('vista_cima_m')) || 0;  // conferencia: camera de cima
  if (vistaCima) cena.fog = null;
  const posicionarCamera = (suave, dt = 1 / 60) => {
    if (vistaCima) {
      camera.position.set(j.x, j.y + vistaCima, j.z + 0.01);
      camera.lookAt(j.x, j.y, j.z);
      return;
    }
    const z = zonaDoCrash() || null;
    if ((z?.id ?? null) !== (cam.zona?.id ?? null) || z?.pedaco !== cam.zona?.pedaco) {
      cam.zona = z;
      estado({ camera: { zona: z ? `${z.pedaco}#${z.id}` : null } });
    }
    const alvoPitch = THREE.MathUtils.degToRad(z?.pitch_graus ?? CAM_PADRAO.pitch_graus);
    const alvoDist = z?.distancia_m ?? CAM_PADRAO.distancia_m;
    // yaw da zona (null = fica o yaw atual): a camera gira suavemente ate ele no tempo de mistura da zona
    const alvoYaw = USAR_YAW_ZONA && z?.yaw_graus != null ? THREE.MathUtils.degToRad(z.yaw_graus) + z.yawPeca + YAW_AJUSTE : cam.yaw;
    const k = suave ? 1 - Math.exp(-dt * 3 / Math.max(0.1, z?.mistura_s ?? 1)) : 1;
    cam.pitch += (alvoPitch - cam.pitch) * k;
    cam.dist += (alvoDist - cam.dist) * k;
    cam.yaw += (angAlvo(cam.yaw, alvoYaw) - cam.yaw) * k;
    atualizarEixos();
    const alvo = new THREE.Vector3(j.x, j.y + 1.2, j.z);
    alvoCam.lerp(alvo, suave ? 1 - Math.exp(-dt * 10) : 1);
    // camera nao atravessa a geometria: raio do alvo ate a posicao desejada contra a colisao; se bater, aproxima (com folga de
    // 0,35 m, minimo 1,2 m); encurta rapido e volta devagar (suavizacao). O original nao foi lido (PROVISORIO).
    const h = cam.dist * Math.cos(cam.pitch), v = cam.dist * Math.sin(cam.pitch);
    const dx = -fwd.x * h, dy = v, dz = -fwd.z * h, comp = Math.hypot(dx, dy, dz) || 1;
    let alvoFrac = 1;
    if (!cam.semColisao) {
      const t = gradeCamera.raio(alvoCam.x, alvoCam.y, alvoCam.z, dx / comp, dy / comp, dz / comp, comp + CAM_FOLGA_M);
      if (t !== null) alvoFrac = Math.max(Math.min(1, CAM_MIN_M / comp), (t - CAM_FOLGA_M) / comp);
    }
    cam.frac = cam.frac ?? 1;
    cam.frac += (alvoFrac - cam.frac) * (suave ? 1 - Math.exp(-dt * (alvoFrac < cam.frac ? 18 : 2)) : 1);
    estado({ camera: { ...(window.__CEW_ESTADO?.camera || {}), distancia_efetiva: +(comp * cam.frac).toFixed(2), distancia_pedida: +comp.toFixed(2) } });
    camera.position.set(alvoCam.x + dx * cam.frac, alvoCam.y + dy * cam.frac, alvoCam.z + dz * cam.frac);
    camera.lookAt(alvoCam);
  };
  estado({ camera: { zona: null, zonas: zonas.length } });

  // ------------------------------------------------------------ entrada e laco (passo fixo de laco_hz)
  const entrada = new Entrada(controles);
  const botoes = {};
  document.querySelectorAll('#toque button').forEach((b) => { botoes[b.dataset.acao] = b; });
  entrada.ligarToque(botoes);
  const audio = new Audio();
  audio.desbloquear();
  let pontos = 0;
  // contadores do HUD: frutas (Wumpa), caixas quebradas/total, vidas. Provisorios (configuracoes.json, fonte manual):
  // vidas iniciais e +1 vida a cada frutas_por_vida frutas; caixa de vida = +1; cair do mapa = -1 (sem fim de jogo ainda)
  const placar = { frutas: 0, caixas: 0, caixasTotal: 0, vidas: cfg.vidas_iniciais ?? 4 };
  let mortesVistas = 0;
  let explosoesAtivas = [], explosoesTotal = 0;
  const geoExplosao = new THREE.SphereGeometry(0.5, 16, 12);
  const mostrarExplosao = (e) => {
    const m = new THREE.Mesh(geoExplosao, new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0.8, depthWrite: false }));
    m.position.set(e.x, e.y + 0.5, e.z); cena.add(m); explosoesAtivas.push({ m, t: 0 });
  };
  // musica de fundo (nucleo/musica.js + adaptadores/musica.js): faixa pelo pedaco do mapa onde o Crash esta, chefe e invencibilidade
  let musicaJogo = { atualizar() {}, resumo: () => null };
  const dadosMusica = new URLSearchParams(location.search).get('musica') === '0' ? null : await json('./dados/musica.json').catch(() => null);
  if (dadosMusica) {
    const caixasPecas = fase.children.filter((pc) => !pc.name.endsWith('\\alwayson')).map((pc) => {
      const b = new THREE.Box3().setFromObject(pc); return { nome: pc.name.split('\\').pop(), min: b.min.toArray(), max: b.max.toArray() };
    });
    musicaJogo = criarMusica({ som, dados: dadosMusica, caixas: caixasPecas });
  }
  let pausado = false;
  window.__CEW_JOGO = { definirPausa: (v) => { pausado = !!v; }, get pausado() { return pausado; } };   // gancho das cutscenes (adaptadores/cutscenes.js)
  const visual = criarVisualProprio({ renderer, cena, camera, alvo: (v) => v.set(j.x, j.y, j.z) });   // visual proprio (luz/sombra), desligado por padrao
  window.__CEW_VISUAL = visual;
  const params = new URLSearchParams(location.search);
  const comecar = () => { ui.fechar(); pausado = false; ui.cartao(); ui.esconderAviso(); };
  const opcao = (op) => {
    if (op === 'jogar' || op === 'continuar') comecar();
    else if (op === 'checkpoint') {
      const c = j.checkpoint;
      Object.assign(j, { x: c.x, y: c.y, z: c.z, guinada: c.guinada, vx: 0, vy: 0, vz: 0, noChao: false });
      ui.fechar(); pausado = false;
    } else if (op === 'sair') { pausado = true; ui.abrir('telaTitulo', opcao); }
    else if (op === 'visual') { const tela = ui.tela; ui.fechar(); visual.abrirPainel(() => ui.abrir(tela, opcao)); }
    else if (op === 'visualizador') location.href = './index.html';
  };
  if (params.has('direto')) ui.cartao(); else { pausado = true; ui.abrir('telaTitulo', opcao); }

  // --- caixa de checkpoint (COM_CHECKPOINT_CRATE_OPEN: DoSound slot 1 -> id 23, DoAnim slot 5 = anim 15 da caixa, cmd 117
  // [10,0; 0,8] nao decodificado): salva o checkpoint ao abrir; a caixa "abre" (sobe e some em 0,8 s) e o texto CHECKPOINT
  // aparece por 2 s (PROVISORIO: a anim 15 e o icone "C" nao estao no modelo rigido convertido; o texto do original nao foi
  // achado). Ao reaparecer, as caixas quebradas depois do checkpoint voltam (restaurarDepoisDe).
  let ordemCheckpoint = 0, checkpointsSalvos = 0, cenaCheckpoint = null;
  const avisoCk = document.createElement('div');
  Object.assign(avisoCk.style, { position: 'fixed', left: '50%', top: '22%', transform: 'translateX(-50%)', font: 'bold 42px sans-serif',
    color: '#ffe36b', textShadow: '0 0 8px #000, 2px 2px 0 #000', letterSpacing: '4px', pointerEvents: 'none', opacity: '0', transition: 'opacity .25s' });
  avisoCk.textContent = 'CHECKPOINT';
  document.body.appendChild(avisoCk);
  const salvarCheckpoint = (c) => {
    j.checkpoint = { x: c.x, y: c.y + 0.5, z: c.z, guinada: j.guinada };
    ordemCheckpoint = c.ordem ?? 0;
    checkpointsSalvos++;
    cenaCheckpoint = { c, t: 0, y0: c.m.position.y };
    avisoCk.style.opacity = '1';
    estado({ checkpoint: { salvos: checkpointsSalvos, x: c.x, y: c.y, z: c.z, cena: 'COM_CHECKPOINT_CRATE_OPEN' } });
  };
  const atualizarCheckpoint = (dt) => {
    if (!cenaCheckpoint) return;
    const k = cenaCheckpoint, m = k.c.m;
    k.t += dt;
    if (k.t < 0.8) { m.position.y = k.y0 + k.t * 1.2; m.scale.setScalar(1 + k.t * 0.4); m.rotation.y += dt * 8; }
    else if (m.visible) { m.visible = false; m.position.y = k.y0; m.scale.setScalar(1); }
    if (k.t > 2) { avisoCk.style.opacity = '0'; cenaCheckpoint = null; }
  };
  let morriaAntes = false, caixasVoltaram = 0;
  const aoReaparecer = () => {
    const v = restaurarDepoisDe(caixas, ordemCheckpoint);
    for (const c of v) { c.m.visible = true; if (c.tipo === 'detonador') c.m.scale.y = 1; if (TIPOS_CAIXA[c.tipo].conta) placar.caixas = Math.max(0, placar.caixas - 1); }
    caixasVoltaram += v.length;
    // mecanismos: a plataforma que ja subiu volta para baixo se o checkpoint fica abaixo do topo (senao o Crash nao sobe de novo); bolas somem
    const ck = j.checkpoint;
    for (const q of mecs) if (q.tipo === 'plataforma' && q.estado !== 'parada' && ck && ck.y < q.y0 + q.subida / 2) Object.assign(q, { estado: 'parada', dy: 0, y: q.y0 });
    bolasMec.length = 0;
  };

  // --- Aku Aku (objeto AKUMASK 348: modelo rigido 98330d7f; script COM_AKUMASK_DEFAULT so chama os nativos 645/655; sons do
  // objeto: slots 0/2/4 = id 59 (1,8 s, a fala "ooga booga") e 1/3/6 = id 200 (0,86 s)). Flutua atras/ao lado do Crash com
  // balanco; 2 mascaras = brilho (CRYSSPARKLE); 3 = invencivel 20 s, a mascara cobre o rosto e fica dourada. Ao absorver um
  // dano: som 200, particulas e pisca. PROVISORIO: posicao, balanco, efeitos por nivel e a escolha 59 = pegar / 200 = proteger.
  const akuModelo = await modeloDoObjeto(vinculosRaiz, 348).catch(() => null);
  const aku = { m: akuModelo, pos: new THREE.Vector3(j.x, j.y + 1.3, j.z), t: 0, pisca: 0, absorvidos: 0, faisca: 0 };
  if (akuModelo) { akuModelo.visible = false; cena.add(akuModelo); }
  const sonsAku = (scriptsFase['348'] || {}).sons_slots || [];
  const somAku = (slot) => { const id = sonsAku[slot]; if (id != null && id >= 0) tocarSons([{ id, volume: 1, variacao: 0 }], sonsFase); };
  const akuPegou = () => { somAku(0); aku.pisca = 0.4; soltarParticulas(9, { x: j.x, y: j.y + 0.8, z: j.z }); estado({ aku: { pegou: (j.akuPegos || 0) } }); };
  const atualizarAku = (dt) => {
    if (!aku.m) return;
    if ((j.akuAbsorvidos || 0) > aku.absorvidos) { aku.absorvidos = j.akuAbsorvidos; somAku(1); aku.pisca = 0.8; soltarParticulas(127, aku.pos); }
    aku.t += dt; aku.pisca = Math.max(0, aku.pisca - dt);
    const nivel = j.aku || 0, inv = (j.invencivel || 0) > 0;
    aku.m.visible = (nivel > 0 || aku.pisca > 0) && !(aku.pisca > 0 && Math.floor(aku.pisca * 16) % 2 === 1) && !j.morrendo;
    if (!aku.m.visible && nivel === 0) return;
    const g = j.guinada || 0, sg = Math.sin(g), cg = Math.cos(g);
    // local (lado, altura, frente): atras e a direita do Crash; invencivel = na frente do rosto
    const [lx, ly, lz] = inv ? [0, 0.95, 0.35] : [-0.55, 1.35 + 0.1 * Math.sin(aku.t * 2.5), -0.5];
    const alvo = new THREE.Vector3(j.x + lx * cg + lz * sg, j.y + ly, j.z - lx * sg + lz * cg);
    aku.pos.lerp(alvo, 1 - Math.exp(-(inv ? 20 : 6) * dt));
    aku.m.position.copy(aku.pos);
    aku.m.rotation.set(0, g + 0.25 * Math.sin(aku.t * 1.3), 0.12 * Math.sin(aku.t * 2));
    aku.m.scale.setScalar(nivel >= 2 ? 1.15 : 1);
    aku.m.traverse((o) => { if (o.isMesh) o.material.color?.setRGB(...(inv ? [1.4, 1.15, 0.5] : [1, 1, 1])); });
    aku.faisca -= dt;
    if (nivel >= 2 && aku.faisca <= 0) { aku.faisca = inv ? 0.08 : 0.3; soltarParticulas(9, { x: aku.pos.x, y: aku.pos.y - 0.5, z: aku.pos.z }); }
  };

  // eventos dos mecanismos -> sons dos scripts do objeto e particulas (PROVISORIO: nomes de script por evento)
  const geoBola = new THREE.SphereGeometry(0.3, 10, 8), matBola = new THREE.MeshBasicMaterial({ color: 0x66dd33 });
  const malhasBola = [];
  const eventosMec = { plataforma_sobe: 0, plataforma_chegou: 0, pendulo_bate: 0, tora_cai: 0, tora_caiu: 0, piranha_morre: 0, piranha_morde: 0, piranha_cospe: 0 };
  const aoEventoMecanismo = (x) => {
    eventosMec[x.tipo]++;
    const q = x.m;
    if (x.tipo === 'plataforma_sobe') tocarScript(q.sons, q.tabelaSons, /GENERIC_PLATFORM_RISE/);
    else if (x.tipo === 'pendulo_bate') tocarScript(q.sons, q.tabelaSons, /_IMPACT$/);
    else if (x.tipo === 'tora_cai') tocarScript(q.sons, q.tabelaSons, /_DAMAGED$/);
    else if (x.tipo === 'piranha_morre') { tocarScript(q.sons, q.tabelaSons, /_DAMAGED$/); soltarParticulas(1, { x: q.x, y: q.y + 0.4, z: q.z }); q.m.visible = false; }
    else if (x.tipo === 'piranha_cospe') bolasMec.push(x.bola);
  };
  const eixoY = new THREE.Vector3(0, 1, 0), eixoX = new THREE.Vector3(1, 0, 0), qTmp = new THREE.Quaternion(), eixoTmp = new THREE.Vector3();
  const atualizarMecanismos = () => {
    for (const q of mecs) {
      if (q.tipo === 'plataforma') q.m.position.y = q.y;
      else if (q.tipo === 'pendulo') q.m.quaternion.copy(q.qBase).multiply(qTmp.setFromAxisAngle(eixoX, q.ang));
      else if (q.tipo === 'tora_queda' && q.ang > 0) q.m.quaternion.copy(qTmp.setFromAxisAngle(eixoTmp.set(q.dz, 0, -q.dx), q.ang)).multiply(q.qBase);
    }
    while (malhasBola.length < bolasMec.length) { const b = new THREE.Mesh(geoBola, matBola); cena.add(b); malhasBola.push(b); }
    malhasBola.forEach((b, i) => { b.visible = i < bolasMec.length; if (b.visible) b.position.set(bolasMec[i].x, bolasMec[i].y, bolasMec[i].z); });
  };
  let entradaTeste = null, detonacoes = 0;
  const coletaveisPegos = {};
  const mundoJogador = mundoComMecanismos(new URLSearchParams(location.search).get('caixas_solidas') === '0' ? mundo : mundoComCaixas(mundo, caixas), mecs);
  const passoLogico = (dt) => {
    const a = entrada.atualizar();
    if (ui.tela) return;   // titulo/pausa/controles: o menu tem o teclado
    if (entrada.apertou('pausa')) { pausado = true; ui.abrir('telaPausa', opcao); return; }
    if (pausado) return;
    const ix = (a.direita ? 1 : 0) - (a.esquerda ? 1 : 0);
    const iz = (a.cima ? 1 : 0) - (a.baixo ? 1 : 0);
    const mx = dir.x * ix + fwd.x * iz, mz = dir.z * ix + fwd.z * iz;
    const n = Math.hypot(mx, mz) || 1;
    const somarFrutas = (n) => {
      if (n > 0) tocarScript(sonsFruta, sonsFase, 'COM_MOBILEWUMPA_PICKUP');   // PROVISORIO: a fruta da fase usa o som do pickup da fruta movel
      for (let k = 0; k < n; k++) { placar.frutas++; if (placar.frutas % (cfg.frutas_por_vida ?? 100) === 0) placar.vidas++; }
    };
    // caixas (nucleo/caixas.js; ANTES do passo do jogador: o pulo em cima e visto antes de ele pousar no topo solido): giro/pulo em cima/toque pelas regras dos scripts; quique (cmd 523), frutas (cmd 512),
    // vida/Aku Aku (cmd 8), contagem do TNT e explosoes (ferem o Crash e quebram vizinhas)
    const ev = passoCaixas(caixas, j, dt);
    for (const c of ev.pisou) tocarScript(c.sons, c.tabelaSons, /_LANDED_ON$/);
    for (const c of ev.bipes) tocarScript(c.sons, c.tabelaSons, /_COUNTDOWN$/);
    marcarOrdem(ev);
    for (const c of ev.quebrou) tocarScript(c.sons, c.tabelaSons, c.tipo === 'checkpoint' ? 'COM_CHECKPOINT_CRATE_OPEN' : c.tipo === 'tnt' || c.tipo === 'nitro' ? /_EXPLODE$/ : /_CRATE_BREAK$/);
    for (const c of ev.detonou) { tocarScript(c.sons, c.tabelaSons, /_DETONATE$/); c.m.scale.y = 0.7; detonacoes++; }   // detonador: som e caixa "apertada" (PROVISORIO: so a escala)
    if (ev.checkpoint) salvarCheckpoint(ev.checkpoint);
    for (const c of ev.quebrou) {
      const pc = { x: c.x, y: c.y, z: c.z };
      if (c.tipo === 'checkpoint') continue;   // COM_CHECKPOINT_CRATE_OPEN nao tem DoParticle
      if (c.tipo === 'tnt') particulasScript(c.scripts, /_EXPLODE$/, pc, [1, 13]);
      else if (c.tipo === 'nitro') particulasScript(c.scripts, /_EXPLODE$/, pc, [2]);
      else particulasScript(c.scripts, /_CRATE_BREAK$/, pc, [0]);
    }
    for (const c of ev.quebrou) { if (c.tipo !== 'checkpoint') c.m.visible = false; if (TIPOS_CAIXA[c.tipo].conta) placar.caixas++; pontos++; }
    somarFrutas(ev.frutas);
    placar.vidas += ev.vidas;
    if (ev.aku && darAku(j, ev.aku)) akuPegou();
    if (ev.quique) quicarJogador(j, ev.quique, GRAVIDADE_QUIQUE);
    for (const e of ev.explosoes) mostrarExplosao(e);
    // mecanismos do percurso: plataforma que sobe, pendulo, tora que cai com a explosao, planta piranha e bolas cuspidas
    const rm = passoMecanismos(mecs, j, dt, ev);
    for (const x of rm.eventos) aoEventoMecanismo(x);
    if (rm.ferir) ferirJogador(j, 'criatura');
    if (passoBolas(bolasMec, j, dt).ferir) ferirJogador(j, 'criatura');
    if (ev.ferir) ferirJogador(j, 'explosao');
    explosoesAtivas = explosoesAtivas.filter((x) => { x.t += dt; x.m.scale.setScalar(0.5 + x.t * 8); x.m.material.opacity = Math.max(0, 0.8 - x.t * 2); if (x.t > 0.4) { cena.remove(x.m); return false; } return true; });
    // TNT em contagem pisca (3, 2, 1)
    for (const c of caixas) if (c.contagem != null && !c.quebrada) c.m.visible = Math.floor(c.contagem * (c.contagem < 1 ? 8 : 4)) % 2 === 0;
    explosoesTotal += ev.explosoes.length;
    const mov = entradaTeste || { x: mx / n * Math.min(1, Math.hypot(ix, iz)), z: mz / n * Math.min(1, Math.hypot(ix, iz)) };   // entradaTeste: gancho de teste (direcao no mundo)
    passoJogador(j, { x: mov.x, z: mov.z, pular: entrada.apertou('pular'), girar: entrada.apertou('acao'), agachar: entrada.apertou('agachar') }, dt, mundoJogador);
    // sons do Crash (DoSound dos scripts COM_GENERIC_CHARACTER_*_JUMP, DOUBLE_JUMP, COM_CRASH_SPIN): um por evento do nucleo
    if (j.pulos > svCrash.pulos) {
      somCrash(j.tipoPulo === 'duplo' ? 'COM_GENERIC_CHARACTER_DOUBLE_JUMP'
        : Math.hypot(j.vx || 0, j.vz || 0) > 1 ? 'COM_GENERIC_CHARACTER_RUNNING_JUMP' : 'COM_GENERIC_CHARACTER_STANDING_JUMP');
    }
    // morte do Crash: criatura -> DEATH_POOF (DoParticle de COM_GENERIC_CHARACTER_DEFAULT_DEATH); explosao -> EXPLODE_1A (PROVISORIO)
    if ((j.mortes || 0) > (svCrash.mortes || 0)) {
      if (j.causaMorte === 'criatura') particulasScript(objetoCrash, 'COM_GENERIC_CHARACTER_DEFAULT_DEATH', j);
      else if (j.causaMorte === 'explosao') soltarParticulas(13, j);
    }
    svCrash.mortes = j.mortes || 0;
    if (j.giros > svCrash.giros) { somCrash('COM_CRASH_SPIN'); particulasScript(objetoCrash, 'COM_CRASH_SPIN', j, [3]); }
    svCrash.pulos = j.pulos; svCrash.giros = j.giros;
    for (const c of checkpoints) {
      const { x: cx, y: cy, z: cz } = c;
      if (Math.hypot(j.x - cx, j.z - cz) < 1.2 && Math.abs(j.y - cy) < 2) j.checkpoint = { x: cx, y: cy + 0.5, z: cz, guinada: j.guinada };
    }
    for (const it of itens) {
      if (it.pego) continue;
      const p = it.m.position;
      if (Math.hypot(j.x - p.x, j.z - p.z) < 0.8 && Math.abs(j.y + 0.5 - p.y) < 1.2) {
        it.pego = true; it.m.visible = false; pontos++;
        if (it.tipo === 'fruta') { somarFrutas(1); soltarParticulas(5, { x: p.x, y: p.y - 0.5, z: p.z }); }
        else { const rx = coletar(placar, it); if (rx) tocarScript(it.sons, it.tabelaSons, rx); coletaveisPegos[it.tipo] = (coletaveisPegos[it.tipo] || 0) + 1; }   // gema/cristal/vida/saude (nucleo/coletaveis.js)   // WUMPA_PICKUP (a fruta da fase nao tem script: PROVISORIO)
      }
    }
  };
  const laco = criarLacoFixo(cfg.laco_hz, passoLogico);


  // ------------------------------------------------------------ chefe da bossarea (nucleo/chefe.js; ataques dos scripts, tempos PROVISORIOS)
  let chefe = null, chefeCena = null;
  const hudChefe = document.createElement('div');
  Object.assign(hudChefe.style, { position: 'fixed', left: '50%', top: '14px', transform: 'translateX(-50%)', font: 'bold 18px sans-serif', color: '#fff', textShadow: '2px 2px 0 #000',
    display: 'none', pointerEvents: 'none', textAlign: 'center', letterSpacing: '2px' });
  document.body.appendChild(hudChefe);
  const faixaChefe = document.createElement('div');
  Object.assign(faixaChefe.style, { position: 'fixed', left: '50%', top: '38%', transform: 'translateX(-50%)', font: 'bold 54px sans-serif', color: '#ffe36b',
    textShadow: '0 0 10px #000, 3px 3px 0 #000', letterSpacing: '6px', pointerEvents: 'none', opacity: '0', transition: 'opacity .4s', textAlign: 'center' });
  document.body.appendChild(faixaChefe);
  if (dadosChefe.corpo && dadosChefe.posicoes?.length && new URLSearchParams(location.search).get('chefe') !== '0') {
    const por = (id) => dadosChefe.posicoes.find((q) => q.id === id);
    const centro = por(9) || dadosChefe.posicoes[0];         // ponto 9 = meio do piso da arena
    const piso = (por(10) || centro).y;                      // pontos 10-17 = anel do piso
    const anel = arenaDasPosicoes({ x: centro.x, y: piso, z: centro.z }, dadosChefe.posicoes);
    if (anel.length >= 8) {
      chefe = criarChefe({ centro: { x: centro.x, y: piso, z: centro.z }, anel, piso });
      const corpo = dadosChefe.corpo;
      // Cortex = modelo real do objeto 594 (OGI 84: skin 0x90395822 com 50 juntas + rosto + 2 pecas rigidas nas juntas 12/13;
      // conversor v1.8, "Atualizacao — modelo do Cortex"). Clipes pelos DoAnim dos scripts do objeto: INIT/SPUN 116 = ocioso,
      // JUMP_ON_HOVERBOARD 951 (intro), LAUNCH_BOMB 952, LAUNCH_PROJECTILE 934 (carga) + 122 (tiro), DAMAGED 357/455.
      const animChefe = (m, mapa) => {
        const clipe = (id) => m?.userData.clipes?.find((k) => k.name === `anim_${id}`);
        if (!m || !clipe(mapa.ocio)) return null;
        const mixer = new THREE.AnimationMixer(m);
        let atual = null, nomeAtual = null;
        return {
          mixer,
          tocar(chave, { uma = false } = {}) {
            if (nomeAtual === chave) return;
            const c = clipe(mapa[chave]) || clipe(mapa.ocio), a = mixer.clipAction(c);
            a.reset(); a.setLoop(uma ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = uma;
            if (atual && atual !== a) a.crossFadeFrom(atual, 0.2, false);
            a.play(); atual = a; nomeAtual = chave;
          },
          get nome() { return nomeAtual; },
          get clipe() { return atual?.getClip().name ?? null; },
        };
      };
      const ANIM_CORTEX = { ocio: 116, intro: 951, bombas: 952, carga: 934, tiro: 122, strafe: 934, dano: 357, derrota: 455 };
      const animCortex = animChefe(corpo, ANIM_CORTEX);
      if (animCortex) animCortex.tocar('ocio');
      // Mecha-Bandicoot (objeto 626, OGI 465: skin 0xea5514b2 de 26 juntas + 22 pecas rigidas presas as juntas). Sem instancia no
      // bossarea.rm2 (so a definicao): PROVISORIO, fica de pe fora do anel de voo, de frente para o centro, animado pelo estado da luta
      // (DEFAULT 601 ocioso, ROCKETS 955 nas bombas, CHARGESHOT 1004 na carga, CHAINSAW 961 no laser, JUMP 676 no golpe).
      const ANIM_MECHA = { ocio: 601, bombas: 955, carga: 1004, tiro: 1005, strafe: 961, dano: 676, derrota: 617, intro: 617 };
      let mecha = null, animMecha = null;
      if (dadosChefe.vinculos && new URLSearchParams(location.search).get('mecha') !== '0') {
        modeloDoObjeto(dadosChefe.vinculos, 626).then((mm) => {
          if (!mm) return;
          const dx = anel[0].x - centro.x, dz = anel[0].z - centro.z, d = Math.hypot(dx, dz) || 1, r = d + 9;
          mm.position.set(centro.x - dx / d * r, piso, centro.z - dz / d * r);
          mm.rotation.y = Math.atan2(centro.x - mm.position.x, centro.z - mm.position.z);
          cena.add(mm); mecha = mm;
          animMecha = animChefe(mm, ANIM_MECHA);
          if (animMecha) animMecha.tocar('ocio');
        }).catch(() => {});
      }
      const chaveAnim = () => {
        if (chefe.estado === 'derrotado') return 'derrota';
        if (chefe.estado === 'dano') return 'dano';
        if (chefe.estado === 'intro') return 'intro';
        if (chefe.estado === 'ataque' && chefe.ataque) return chefe.tiro && chefe.ataque.nome === 'carga' ? 'tiro' : chefe.ataque.nome;
        return 'ocio';
      };
      const animarChefes = (dt) => {
        const k = chaveAnim(), uma = k === 'dano' || k === 'derrota' || k === 'intro' || k === 'tiro';
        if (animCortex) { animCortex.tocar(k, { uma }); animCortex.mixer.update(dt); }
        if (animMecha) { animMecha.tocar(k, { uma }); animMecha.mixer.update(dt); }
      };
      corpo.position.set(chefe.pos.x, chefe.pos.y, chefe.pos.z);
      const prancha = dadosChefe.prancha;
      const matBomba = new THREE.MeshBasicMaterial({ color: 0x222222 }), matBombaFogo = new THREE.MeshBasicMaterial({ color: 0xff7a1a });
      const bombasM = [], zonasM = [];
      const geoEsf = new THREE.SphereGeometry(1, 14, 10);
      const tiroM = new THREE.Mesh(geoEsf, new THREE.MeshBasicMaterial({ color: 0xff55ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      tiroM.visible = false; cena.add(tiroM);
      const miraM = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
      miraM.visible = false; cena.add(miraM);
      const geoZona = new THREE.CircleGeometry(CHEFE.laser_raio_m, 20).rotateX(-Math.PI / 2);
      const explosoesChefe = [];
      const estadoChefe = () => ({ estado: chefe.estado, golpes: chefe.golpes, fase: chefe.fase, ataque: chefe.ataque?.nome ?? null, bombas: chefe.bombas.length, tiro: !!chefe.tiro, reinicios: chefe.reinicios || 0,
        zonas: chefe.zonas.length, imune: +chefe.imune.toFixed(2), pos: [chefe.pos.x, chefe.pos.y, chefe.pos.z].map((v) => +v.toFixed(2)), centro: [centro.x, piso, centro.z], lancadas: chefe.contadores.bombasLancadas,
        derrotado: chefe.estado === 'derrotado', anim: animCortex?.clipe ?? null, modelo_real: !!animCortex, mecha: mecha ? { anim: animMecha?.clipe ?? null } : null });
      chefeCena = { chefe, estado: estadoChefe };
      let somFaixa = 0;
      const mostrarFaixa = (t, ms = 2500) => { faixaChefe.textContent = t; faixaChefe.style.opacity = '1'; clearTimeout(somFaixa); somFaixa = setTimeout(() => { faixaChefe.style.opacity = '0'; }, ms); };
      const explodir = (x, y, z, grande = false) => { soltarParticulas(grande ? 13 : 1, { x, y, z }); };
      let derrotaVista = false;
      atualizarChefe = (dt) => {
        const ev = passoChefe(chefe, { x: j.x, y: j.y, z: j.z, vx: j.vx, vz: j.vz, giro: j.giro > 0 || j.giros > girosChefe ? Math.max(j.giro, 0.05) : 0, morrendo: !!j.morrendo }, dt);
        girosChefe = j.giros;
        animarChefes(dt);
        for (const e of ev) {
          if (e.tipo === 'ferir') ferirJogador(j, e.causa || 'explosao');
          else if (e.tipo === 'inicio') {   // a luta comeca: checkpoint na entrada da arena (as INVISIBLE_CHECKPOINT_CRATE ficam no centro)
            const sp = spawnsPeca.bossarea;
            if (sp) j.checkpoint = { x: sp.x, y: sp.y + 0.5, z: sp.z, guinada: sp.guinada };
            mostrarFaixa('CORTEX');
          } else if (e.tipo === 'explosao') explodir(e.x, e.y, e.z, true);
          else if (e.tipo === 'bomba_rebatida') explodir(e.x, e.y, e.z);
          else if (e.tipo === 'golpe') { mostrarFaixa(`GOLPE ${e.golpes}/${CHEFE.golpesParaVencer}`, 1500); explodir(chefe.pos.x, chefe.pos.y, chefe.pos.z, true); }
          else if (e.tipo === 'derrotado') { mostrarFaixa('CHEFE DERROTADO', 6000); }
          else if (e.tipo === 'reiniciada') { corpo.visible = true; if (prancha) prancha.visible = true; }
        }
        // corpo e prancha
        const flutua = Math.sin(performance.now() / 400) * 0.15;
        if (chefe.estado === 'derrotado') {
          corpo.position.y -= 3 * dt; corpo.rotation.z += 4 * dt;
          if (!derrotaVista && chefe.t > 0.1) { derrotaVista = true; explodir(chefe.pos.x, chefe.pos.y, chefe.pos.z, true); }
          if (chefe.t > 2.5) { corpo.visible = false; if (prancha) prancha.visible = false; }
        } else {
          const piscar = chefe.imune > 0 && chefe.estado === 'dano' && Math.floor(chefe.t * 12) % 2 === 0;
          corpo.visible = !(chefe.estado === 'dano' && chefe.t < 0.5) && !piscar;
          corpo.position.set(chefe.pos.x, chefe.pos.y + flutua, chefe.pos.z);
          corpo.rotation.y = chefe.olhar ?? 0;
        }
        if (prancha && chefe.estado !== 'derrotado') { prancha.visible = corpo.visible; prancha.position.set(chefe.pos.x, chefe.pos.y - 0.3 + flutua, chefe.pos.z); prancha.rotation.y = chefe.olhar ?? 0; }
        // bombas
        while (bombasM.length < chefe.bombas.length) { const mm = new THREE.Mesh(geoEsf, matBomba); mm.scale.setScalar(0.35); cena.add(mm); bombasM.push(mm); }
        bombasM.forEach((mm, i) => {
          const b = chefe.bombas[i];
          mm.visible = !!b;
          if (b) { mm.position.set(b.x, b.y, b.z); mm.material = b.estado === 'pousada' && Math.floor(b.t * 10) % 2 === 0 ? matBombaFogo : matBomba; }
        });
        // tiro carregado
        tiroM.visible = !!chefe.tiro || (chefe.ataque?.nome === 'carga' && chefe.ataque.estagio === 0);
        if (chefe.tiro) { tiroM.position.set(chefe.tiro.x, chefe.tiro.y, chefe.tiro.z); tiroM.scale.setScalar(0.55); tiroM.material.color.set(chefe.tiro.devolvido ? 0x55ffff : 0xff55ff); }
        else if (tiroM.visible) { tiroM.position.set(chefe.pos.x, chefe.pos.y - 0.4, chefe.pos.z); tiroM.scale.setScalar(0.1 + 0.5 * Math.min(1, chefe.ataque.t / CHEFE.cargaTiro_s)); tiroM.material.color.set(0xff55ff); }
        // laser: mira e zonas no chao
        miraM.visible = !!chefe.mira;
        if (chefe.mira) miraM.position.set(chefe.mira.x, piso + 0.45, chefe.mira.z);
        while (zonasM.length < chefe.zonas.length) { const zm = new THREE.Mesh(geoZona, new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.4, depthWrite: false })); zm.renderOrder = 4; cena.add(zm); zonasM.push(zm); }
        zonasM.forEach((zm, i) => {
          const z = chefe.zonas[i];
          zm.visible = !!z;
          if (z) { zm.position.set(z.x, piso + 0.45, z.z); const armada = z.t >= CHEFE.laser_atraso_s; zm.material.opacity = armada ? 0.85 : 0.25; zm.material.color.set(armada ? 0xffe040 : 0xff3030); }
        });
        // HUD do chefe
        const mostrar = chefe.estado !== 'espera' && chefe.estado !== 'derrotado';
        hudChefe.style.display = mostrar ? 'block' : 'none';
        if (mostrar) hudChefe.textContent = 'CORTEX ' + '■'.repeat(CHEFE.golpesParaVencer - chefe.golpes) + '□'.repeat(chefe.golpes) + '  FASE ' + (chefe.fase + 1);
        estado({ chefe: estadoChefe() });
      };
      estado({ chefe: estadoChefe() });
    }
  }

  window.__CEW_TESTE = {
    // gancho de teste: so para posicionar sem depender de tempo (skill 10, passo 5)
    rota: (para, o) => acharRota(mundo, { x: j.x, y: j.y, z: j.z }, para, o),
    async mostrarObjeto(id, esc = 1) {   // depuracao: instancia o modelo de um objeto da bossarea 3 m a frente do Crash
      const g = await modeloDoObjeto(dadosChefe.vinculos, id);
      if (!g) return null;
      g.position.set(j.x + Math.sin(j.guinada) * 3, j.y + 1.5, j.z + Math.cos(j.guinada) * 3); g.scale.setScalar(esc); cena.add(g);
      const bx = new THREE.Box3().setFromObject(g); return { min: bx.min.toArray(), max: bx.max.toArray() };
    },
    chefe: () => chefeCena?.estado() ?? null,
    chefeGolpe: () => (chefe ? golpeNoChefe(chefe) : false),
    // gancho de teste: avanca so a simulacao do chefe em passos de 1/30 s (independe da taxa de quadros); girar(o) -> o Crash gira nesse passo
    chefeAvancar(seg, girar) {
      const f = girar ? new Function('o', `return (${girar})(o)`) : null;
      for (let t = 0; t < seg && chefe; t += 1 / 30) {
        const g0 = j.giro; if (f && f(window.__CEW_TESTE.chefeObjeto())) j.giro = Math.max(j.giro || 0, 0.3);
        atualizarChefe(1 / 30); j.giro = g0;
      }
      return chefeCena?.estado() ?? null;
    },
    chefeObjeto: () => (chefe ? { tiro: chefe.tiro && { ...chefe.tiro }, bombas: chefe.bombas.map((b) => ({ ...b })), zonas: chefe.zonas.map((z) => ({ ...z })), mira: chefe.mira && { ...chefe.mira }, pos: { ...chefe.pos } } : null),
    posicionar(x, y, z) { Object.assign(j, { x, y, z, vx: 0, vy: 0, vz: 0, noChao: false }); },
    // gancho de teste: avanca seg de jogo AGORA (passo fixo + o que roda por quadro, em passos de 1/laco_hz), sem depender da
    // taxa de quadros (SwiftShader ~0,5-1 fps: o laco so anda 5 passos por quadro). ate(e) opcional (string de funcao sobre
    // __CEW_ESTADO-like {jogador}) para parar antes; girar=true aperta o giro a cada passo. Devolve o tempo avancado.
    avancar(seg, ate, { girar = false } = {}) {
      const dt = 1 / cfg.laco_hz, f = ate ? new Function('e', `return (${ate})(e)`) : null;
      let t = 0, n = 0;
      for (; t < seg; t += dt, n++) {
        if (girar) { if (n % 2 === 0) entrada.toque.add('acao'); else entrada.toque.delete('acao'); }   // aperta/solta o giro
        passoLogico(dt);
        if (!pausado) atualizarQuadro(dt);
        if (f && f({ jogador: resumoJogador(j), criaturas: window.__CEW_TESTE.criaturas() })) break;
      }
      if (girar) entrada.toque.delete('acao');
      estado({ jogador: resumoJogador(j) });
      return +t.toFixed(3);
    },
    entrada(d) { entradaTeste = d ? { x: d.x, z: d.z } : null; },
    aku: () => ({ nivel: j.aku || 0, visivel: !!aku.m?.visible, modelo: !!aku.m, x: aku.pos.x, y: aku.pos.y, z: aku.pos.z, invencivel: j.invencivel || 0, absorvidos: aku.absorvidos }),
    darAku: (n = 1) => { if (darAku(j, n)) akuPegou(); return j.aku; },
    encurtarInvencivel: (seg = 1) => { if ((j.invencivel || 0) > 0) j.invencivel = Math.min(j.invencivel, seg); return j.invencivel || 0; },   // teste da musica: nao esperar os 20 s
    checkpoint: () => ({ ...j.checkpoint, salvos: checkpointsSalvos, ordem: ordemCheckpoint, cena: !!cenaCheckpoint, voltaram: caixasVoltaram }),
    sombras: () => ({ total: sombras.length, crash: sombraCrash ? { partes: sombraCrash.partes.length, visiveis: sombraCrash.partes.filter((q) => q.mesh.visible).length,
      y: sombraCrash.partes[0]?.mesh.position.y ?? null, opacidade: sombraCrash.partes[0]?.mesh.material.opacity ?? null } : null,
      visiveis: sombras.reduce((n, s) => n + s.partes.filter((q) => q.mesh.visible).length, 0) }),
    luzes: () => ({ pontuais: LUZ.uPontN.value, personagens: resumoMateriais.personagens_iluminados || 0, ambiente: LUZ.uAmb.value.toArray() }),
    // parede (cilindro) mais perto do Crash com chao continuo ate ela: { x, y, z (partida a 3 m), dx, dz, dist }
    acharParede() {
      const y = j.y, meio = y + cfg.altura_jogador_m * 0.5;
      let melhor = null;
      for (let k = 0; k < 48; k++) {
        const a = k / 48 * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
        for (let d = 1; d <= 12; d += 0.25) {
          if (mundo.parede(j.x, meio, j.z, dx, dz, d)) {
            if (d < 3.5) break;
            let ok = true;
            for (let s = 0; s < d - 0.5; s += 0.5) { const h = mundo.chao(j.x + dx * s, y + 0.6, j.z + dz * s); if (h === null || Math.abs(h - y) > 0.45) { ok = false; break; } }
            if (ok && (!melhor || d < melhor.d)) melhor = { d, dx, dz };
            break;
          }
        }
      }
      if (!melhor) return null;
      const p = 3;   // parte a 3 m da parede
      return { x: j.x + melhor.dx * (melhor.d - p), y, z: j.z + melhor.dz * (melhor.d - p), dx: melhor.dx, dz: melhor.dz, dist: p };
    },
    chao: (x, yTopo, z) => mundo.chao(x, yTopo, z),
    raioCamera: (ox, oy, oz, dx, dy, dz, d) => gradeCamera.raio(ox, oy, oz, dx, dy, dz, d),
    zonas: () => zonas.map((z) => ({ id: z.id, pedaco: z.pedaco, centro: z.centro.toArray(), m: z.m.toArray(), yaw_graus: z.yaw_graus, pitch_graus: z.pitch_graus })),
    acoesAtivas: () => (mixer ? mixer._actions.filter((a) => a.isRunning() && a.getEffectiveWeight() > 0.01).map((a) => a.getClip().name) : []),
    camera: () => ({ frac: cam.frac, dist: cam.dist, yaw: cam.yaw, pitch: cam.pitch, pos: camera.position.toArray(), zona: cam.zona ? `${cam.zona.pedaco}#${cam.zona.id}` : null }),
    // area mortal: ponto (x, y, z) sobre o triangulo mortal horizontal mais proximo do Crash (y = altura da superficie)
    pontoMortal(tipo = 'afogar') {
      let melhor = null, dm = Infinity;
      const t = tipo === 'afogar' ? trisAfogar : trisMortais, g = tipo === 'afogar' ? gradeAfogar : gradePerigo;
      for (let i = 0; i < t.length; i += 9) {
        const ex = t[i + 3] - t[i], ey = t[i + 4] - t[i + 1], ez = t[i + 5] - t[i + 2], fx = t[i + 6] - t[i], fy = t[i + 7] - t[i + 1], fz = t[i + 8] - t[i + 2];
        const ny = ez * fx - ex * fz, l = Math.hypot(ey * fz - ez * fy, ny, ex * fy - ey * fx) || 1;
        if (Math.abs(ny / l) < 0.9) continue;
        const cx = (t[i] + t[i + 3] + t[i + 6]) / 3, cy = (t[i + 1] + t[i + 4] + t[i + 7]) / 3, cz = (t[i + 2] + t[i + 5] + t[i + 8]) / 3;
        const d = Math.hypot(cx - j.x, cz - j.z);
        const topo = mundo.chao(cx, cy + 40, cz);      // sem chao solido por cima (o fundo do mar passa por baixo da praia)
        if (d < dm && g.chao(cx, cy + 0.1, cz) !== null && topo !== null && Math.abs(topo - cy) < 0.05) { dm = d; melhor = { x: cx, y: cy, z: cz, distancia: d }; }
      }
      return melhor;
    },
    ferir: (causa) => ferirJogador(j, causa),   // teste: dano com causa (cena de morte propria)
    perigo: (x, y, z) => mundo.perigo?.(x, y, z) || null,
    parede: (x, y, z, dx, dz, dist) => mundo.parede(x, y, z, dx, dz, dist),
    // depuracao: o que esta sob um ponto da tela (coordenadas normalizadas -1..1)
    oQueHa(nx, ny) {
      const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(nx, ny), camera);
      return r.intersectObjects(cena.children, true).slice(0, 4).map((h) => ({ dist: +h.distance.toFixed(1), malha: h.object.name, material: h.object.material?.name, ps2: MATERIAIS.get(h.object.material?.name) || null }));
    },
    esconderMaterial(id, esconder = true) { let n = 0; cena.traverse((o) => { if (o.isMesh && o.material?.name === id) { o.visible = !esconder; n++; } }); return n; },
    caixasDoMaterial(id) { const out = []; cena.updateMatrixWorld(true); cena.traverse((o) => { if (o.isMesh && o.material?.name === id) { const c = new THREE.Box3().setFromObject(o); out.push([o.name, ...c.min.toArray().map((v) => +v.toFixed(1)), ...c.max.toArray().map((v) => +v.toFixed(1))]); } }); return out; },
    ajustarMaterial(id, props) { let n = 0; cena.traverse((o) => { if (o.isMesh && o.material?.name === id) { if (props.mapa === null) { o.material.map = null; delete props.mapa; } Object.assign(o.material, props); o.material.needsUpdate = true; n++; } }); return n; },
    amostrarPixel(x, y) { renderer.render(cena, camera); const g = renderer.getContext(); const px = new Uint8Array(4); g.readPixels(x, g.drawingBufferHeight - y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); return [...px]; },
    // desempenho: contadores do renderer do ultimo quadro (chamadas de desenho, triangulos) + recursos vivos
    renderInfo: () => ({ chamadas: renderer.info.render.calls, triangulos: renderer.info.render.triangles, geometrias: renderer.info.memory.geometries, texturas: renderer.info.memory.textures, programas: renderer.info.programs?.length || 0, objetos: (() => { let n = 0; cena.traverse(() => n++); return n; })() }),
    objetos: (re) => objetosCena.filter((o) => new RegExp(re, 'i').test(o.nome || '')).map((o) => { o.m.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o.m); return { nome: o.nome, peca: o.peca, id: o.id, x: o.m.position.x, y: o.m.position.y, z: o.m.position.z, tam: b.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)), visivel: o.m.visible }; }),
    plataformaEmCima() { const q = mecs.find((m) => m.tipo === 'plataforma'); if (!q) return null; q.dy = q.subida; q.y = q.y0 + q.subida; q.estado = 'em_cima'; return { x: q.x, y: q.y, z: q.z }; },   // gancho de teste: pula a espera da subida
    mecanismos: () => mecs.map((q) => ({ tipo: q.tipo, x: q.x, y: q.y, z: q.z, estado: q.estado, dy: q.dy, ang: q.ang, morta: q.morta, batidas: q.batidas, mordidas: q.mordidas, tiros: q.tiros })),
    coletaveis: () => ({ gemas: itens.filter((it) => it.tipo === 'gema').map((it) => ({ x: it.m.position.x, y: it.m.position.y, z: it.m.position.z, pego: it.pego })), vidas: itens.filter((it) => it.tipo === 'vida').length }),
    eventosMecanismos: () => ({ ...eventosMec, detonacoes, bolas: bolasMec.length, coletaveis: { ...coletaveisPegos } }),
    caixas: () => caixas.map((c) => ({ tipo: c.tipo, x: c.x, y: c.y, z: c.z, altura: c.altura, quebrada: c.quebrada, contagem: c.contagem, chave: c.chave, liga: c.liga, usada: !!c.usada, janela: c.janela ?? null })),
    criaturas: () => criaturas.map((c) => ({ morta: !!c.morta, toque: c.ultimoToque || null, flags: c.inst?.flags ?? null, script: c.script, mov: c.mov, andou: c.andou || 0, pontos: c.pontos?.length || 0, animacoes: c.animacoes, historico: c.historico, nome: c.nome, navPts: c.navPts?.length || 0, navRotas: c.navRotas || 0, x: c.m.position.x, y: c.m.position.y, z: c.m.position.z, modo: c.modo, clipes: c.clipes, golpes: c.golpes, raio: c.raio, raioSair: c.raioSair, raioDoScript: c.raioDoScript, velPersegue: c.velPersegue, scriptReacao: c.scriptReacao })),
  };

  // o que roda uma vez por quadro (fora do passo fixo): animacao, criaturas, chefe, particulas, sombras, Aku Aku, mecanismos, checkpoint
  function atualizarQuadro(dtQuadro) {
    animar(dtQuadro);
    rolarTexturas(dtQuadro);
    atualizarCriaturas(dtQuadro);
    atualizarChefe(dtQuadro);
    atualizarParticulas(dtQuadro);
    atualizarSombras();
    atualizarAku(dtQuadro);
    atualizarMecanismos();
    atualizarCheckpoint(dtQuadro);
    if (morriaAntes && !j.morrendo) aoReaparecer();
    morriaAntes = !!j.morrendo;
  }
  let ultimo = performance.now();
  const quadro = (agora) => {
    const dtQuadro = Math.min(0.1, Math.max(0, (agora - ultimo) / 1000));
    laco.passo(agora - ultimo);
    if (!pausado) atualizarQuadro(dtQuadro);
    ultimo = agora;
    corpo.position.set(j.x, j.y + subidaY, j.z);
    // giro: com o clipe do original (COM_CRASH_SPIN, raiz gira em Y) o corpo so segue a guinada; sem ele, giro sintetico
    const giroSintetico = j.giro > 0 && !(scriptAtual === 'COM_CRASH_SPIN' && clipeAtual);
    corpo.rotation.y = j.guinada + (giroSintetico ? (1 - j.giro / cfg.duracao_giro_s) * Math.PI * 6 : 0);
    for (const it of itens) if (!it.pego && it.gira) it.m.rotation.y += 0.03;   // so a fruta gira; caixa fica parada
    posicionarCamera(true, dtQuadro || 1 / 60);
    ceu.position.copy(camera.position);
    visual.atualizar();
    renderer.render(cena, camera);
    // cada morte (queda, superficie mortal, dano sem Aku Aku) custa uma vida
    if ((j.mortes || 0) > mortesVistas) { placar.vidas = Math.max(0, placar.vidas - (j.mortes - mortesVistas)); mortesVistas = j.mortes; }
    musicaJogo.atualizar(j, { chefe: !!chefeCena && !['espera', 'derrotado'].includes(chefeCena.chefe.estado), invencivel: (j.invencivel || 0) > 0 });
    som.pausar(pausado || !!ui.tela);
    ui.hud(placar);
    $('pontos').textContent = String(pontos);
    $('estadoJogador').textContent = pausado ? 'pausado' : j.estado;
    const tela = ui.tela === 'telaTitulo' ? 'titulo' : ui.tela ? 'pausa' : 'jogo';
    estado({ tela, jogador: resumoJogador(j), pontuacao: pontos, hud: { ...placar, aku: j.aku || 0, explosoes: explosoesTotal }, som: som.resumo(), musica: musicaJogo.resumo(), particulas: { emissoes: statsP.emissoes, vivas: vivas.length, ultimas: statsP.sistemas.slice(-6) } });
    requestAnimationFrame(quadro);
  };

  // primeiro passo: assenta o Crash no chao antes de liberar os testes
  for (let i = 0; i < 30; i++) passoJogador(j, {}, 1 / cfg.laco_hz, mundo);
  posicionarCamera(false);
  renderer.render(cena, camera);
  placar.caixasTotal = caixas.filter((c) => TIPOS_CAIXA[c.tipo].conta).length;
  ui.hud(placar);
  estado({ tela: ui.tela === 'telaTitulo' ? 'titulo' : 'jogo', jogador: resumoJogador(j), pontuacao: 0, itens_total: itens.length, hud: { ...placar } });
  requestAnimationFrame(quadro);
  estado({ colisao: { triangulos: mundo.triangulos } });
  carga.esconder();
  pronto(`${malhas.length} malhas, ${mundo.triangulos} triangulos, ${instanciadas} entidades`);
}

iniciar().catch((e) => {
  console.error(e);
  status('erro: ' + e.message);
  if ($('cargaTexto')) $('cargaTexto').textContent = 'Erro ao carregar: ' + e.message;
});
