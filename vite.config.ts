// One Vite build for the website, the app (a PWA) and the sign-in page. The design kit under web/public/assets is
// served as plain files; everything under web/src is bundled. Output: dist/, deployed by Vercel.
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const page = (p: string) => resolve(import.meta.dirname, 'web', p);

export default defineConfig({
  root: 'web',
  publicDir: 'public',
  appType: 'mpa',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsDir: 'build',
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        site: page('index.html'),
        app: page('app/index.html'),
        signin: page('signin/index.html'),
        privacy: page('privacy.html'),
        terms: page('terms.html'),
        security: page('security.html'),
        notfound: page('404.html'),
      },
    },
  },
  server: { port: 5173, strictPort: true },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
