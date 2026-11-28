// Verifica as traducoes de uma pasta (skill 09): nomes do runtime e FUN_ usados sem import, e carga real do modulo.
// Uso: node scripts/verificar_traducoes.mjs <pasta> [arquivo.js ...]   -> JSON {arquivo: [problemas]} so com os que falharam
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pasta, ...lista] = process.argv.slice(2);
const RUNTIME = ['mem', 'hw', 'sdk', 'pilha', 'vu0', 'chamarPonteiro', 'registrarFuncao', 'GP', 'f32bits'];
const arquivos = (lista.length ? lista : fs.readdirSync(pasta).filter((f) => /^(FUN_[0-9a-f]{8}|entry)\.js$/.test(f)))
  .map((f) => path.resolve(pasta, path.basename(f)));

function semComentarios(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""');
}

const problemas = {};
for (const arq of arquivos) {
  const src = fs.readFileSync(arq, 'utf-8');
  if (src.includes('ainda nao traduzida')) continue;  // esqueleto: nao e traducao
  const p = [];
  const importados = new Set();
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    for (const n of m[1].split(',')) { const nome = n.trim().split(/\s+as\s+/).pop(); if (nome) importados.add(nome); }
    if (m[2].startsWith('./FUN_') && !fs.existsSync(path.resolve(path.dirname(arq), m[2]))) p.push(`importa ${m[2]} que nao existe`);
  }
  const corpo = semComentarios(src.replace(/import\s*\{[^}]*\}\s*from\s*['"][^'"]+['"];?/g, ''));
  const declarados = new Set([...corpo.matchAll(/\b(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
  for (const n of RUNTIME) {
    if (new RegExp(`(?<![\\w$.])${n}\\b`).test(corpo) && !importados.has(n) && !declarados.has(n)) p.push(`usa ${n} sem importar`);
  }
  for (const n of new Set([...corpo.matchAll(/(?<![\w$.])(FUN_[0-9a-f]{8})\b/g)].map((m) => m[1]))) {
    if (!importados.has(n) && !declarados.has(n)) p.push(`usa ${n} sem importar (jogo: import; SDK >= 0x2b7000: sdk.${n})`);
  }
  if (!p.length) {
    try { await import(pathToFileURL(arq).href); } catch (e) {
      if (!(e && e.code === 'ERR_MODULE_NOT_FOUND')) p.push(`erro ao carregar: ${e && e.message ? e.message.split('\n')[0] : e}`);
    }
  }
  if (p.length) problemas[path.basename(arq)] = p;
}
console.log(JSON.stringify(problemas));
