import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Os assets convertidos pelo CEW ficam em ../web (asset_manifest.json + assets/ + dados/).
// Servidos como arquivos estaticos, com o mesmo caminho web do manifesto.
export default defineConfig({
  base: './',
  publicDir: '../web',
  build: {
    outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4096,
    // duas paginas: o visualizador de assets (index) e a fase jogavel (jogo, skill 10)
    rollupOptions: { input: { index: resolve(import.meta.dirname, 'index.html'), jogo: resolve(import.meta.dirname, 'jogo.html') } },
  },
  // .app.github.dev: endereco encaminhado do Codespace (o Vite recusa hosts desconhecidos)
  server: { port: 5173, strictPort: false, allowedHosts: ['.app.github.dev'] },
  preview: { port: 4173, strictPort: false, allowedHosts: ['.app.github.dev'] },
});
