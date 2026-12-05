import { defineConfig } from '@playwright/test';

// CEW_CHROMIUM permite usar um Chromium ja instalado (ex.: /opt/pw-browsers/chromium).
const executablePath = process.env.CEW_CHROMIUM || undefined;
// CEW_PORTA + CEW_DEV=1: usa `vite` (dev) em outra porta, sem precisar de dist/ (sem vite build).
const porta = process.env.CEW_PORTA || '4173';
const comando = process.env.CEW_DEV ? `CEW_SEM_HMR=1 npx vite --port ${porta} --strictPort` : `npx vite preview --port ${porta} --strictPort`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js', // so testes de navegador; scripts de Node (ex.: tests/nucleo_node.mjs) ficam de fora
  timeout: 240_000,
  use: { baseURL: `http://localhost:${porta}`, viewport: { width: 1280, height: 720 }, launchOptions: { executablePath } },
  webServer: { command: comando, url: `http://localhost:${porta}`, reuseExistingServer: true, timeout: 60_000 },
});
