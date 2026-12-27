import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';

export default defineConfig({
  plugins: [solid()],
  server: { fs: { allow: [fileURLToPath(new URL('../../../..', import.meta.url))] } },
});
