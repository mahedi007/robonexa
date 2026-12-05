import { defineConfig } from 'vite';

/** Builds dist/widget.js (one self-contained IIFE) after the dashboard build. */
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'es2019',
    sourcemap: false,
    lib: { entry: 'src/widget/index.ts', name: 'AIWidget', formats: ['iife'], fileName: () => 'widget.js' },
  },
});
