import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { wallpaperCatalogPlugin } from './src/generateCatalog.ts';
import { injectRuntimePlugin } from './src/runtime/injectRuntimePlugin.ts';

export default defineConfig({
  plugins: [react(), wallpaperCatalogPlugin(), injectRuntimePlugin()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    hmr: process.env.LIVELY_HMR_PUBLIC
      ? { protocol: 'wss', clientPort: 443 }
      : undefined,
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
});
