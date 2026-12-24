import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e', timeout: 60_000, workers: 1, reporter: 'list',
  // No CI (runners lentos, sem foco de teclado) repete até 2 vezes um teste que falhe e regista o rasto da repetição:
  // o resultado mostra "flaky" em vez de esconder o problema. Localmente nunca repete, para as falhas se verem logo.
  retries: process.env.CI ? 2 : 0,
  use: { trace: process.env.CI ? 'on-first-retry' : 'off' },
});
