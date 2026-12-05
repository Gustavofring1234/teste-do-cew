import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { createGzip } from 'node:zlib';

// gzip dos JSON no servidor (dev e preview): o asset_manifest.json (23 MB) e os scripts por fase (~35 MB) sao texto muito
// repetitivo (~8% do tamanho comprimido); o Vite nao comprime sozinho e o Codespace encaminha a porta sem comprimir.
const gzipTexto = () => (req, res, next) => {
  const url = (req.url || '').split('?')[0];
  if (!/\.json$/.test(url) || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
  const gz = createGzip({ level: 3 });
  const escrever = res.write.bind(res), terminar = res.end.bind(res);
  let ligado = false;
  const ligar = () => {
    if (ligado) return; ligado = true;
    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    gz.on('data', (c) => escrever(c));
    gz.on('end', () => terminar());
  };
  const cabecalho = res.writeHead.bind(res);
  res.writeHead = (codigo, ...r) => {   // o sirv define o Content-Length no proprio writeHead
    if (codigo !== 200) return cabecalho(codigo, ...r);
    const h = r.find((x) => x && typeof x === 'object' && !Array.isArray(x));
    if (h) for (const k of Object.keys(h)) if (k.toLowerCase() === 'content-length') delete h[k];
    ligar();
    return cabecalho(codigo, ...r);
  };
  res.write = (c, e, cb) => { if (!ligado) return escrever(c, e, cb); gz.write(c, typeof e === 'string' ? e : undefined, typeof e === 'function' ? e : cb); return true; };   // true: sem contrapressao (o 'drain' viria do gzip, nao do res)
  res.end = (c, e, cb) => { if (!ligado) return terminar(c, e, cb); if (c && typeof c !== 'function') gz.end(c, typeof e === 'string' ? e : undefined); else gz.end(); if (typeof c === 'function') c(); else if (typeof e === 'function') e(); else if (cb) cb(); return res; };
  next();
};
const comprimir = { name: 'cew-gzip', configureServer: (s) => { s.middlewares.use(gzipTexto()); }, configurePreviewServer: (s) => { s.middlewares.use(gzipTexto()); } };

// Os assets convertidos pelo CEW ficam em ../web (asset_manifest.json + assets/ + dados/).
// Servidos como arquivos estaticos, com o mesmo caminho web do manifesto.
export default defineConfig({
  base: './',
  publicDir: '../web',
  plugins: [comprimir],
  build: {
    outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4096,
    // duas paginas: o visualizador de assets (index) e a fase jogavel (jogo, skill 10)
    rollupOptions: { input: { index: resolve(import.meta.dirname, 'index.html'), jogo: resolve(import.meta.dirname, 'jogo.html') } },
  },
  // .app.github.dev: endereco encaminhado do Codespace (o Vite recusa hosts desconhecidos)
  // CEW_SEM_HMR=1 (testes com o servidor de desenvolvimento): sem recarga automatica da pagina quando outro agente edita arquivos
  server: { port: 5173, strictPort: false, allowedHosts: ['.app.github.dev'], ...(process.env.CEW_SEM_HMR ? { hmr: false, watch: null } : {}) },
  preview: { port: 4173, strictPort: false, allowedHosts: ['.app.github.dev'] },
});
