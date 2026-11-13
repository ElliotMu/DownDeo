import { defineConfig } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.config';

export default defineConfig({
  plugins: [crx({ manifest })],
  // L'offscreen document n'est pas référencé par le manifest : on l'ajoute au build.
  build: { rollupOptions: { input: { offscreen: 'src/offscreen/offscreen.html' } } },
  // ffmpeg.wasm crée son propre worker : ne pas le pré-empaqueter en dev.
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg'] },
});
