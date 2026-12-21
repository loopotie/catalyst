import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  define: {
    'process.env.NODE_ENV': JSON.stringify('production')
  },
  build: {
    lib: {
      entry: fileURLToPath(new URL('./glisse-ui.jsx', import.meta.url)),
      name: 'MathNotepadGlisseUI',
      formats: ['iife'],
      fileName: () => 'glisse-ui.js',
      cssFileName: 'glisse-ui'
    },
    outDir: '../app/vendor/glisse-build',
    emptyOutDir: true,
    minify: true
  }
});
