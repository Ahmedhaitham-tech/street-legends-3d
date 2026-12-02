import { defineConfig } from 'vite';

// Relative base so the build also works from a sub-folder (e.g. GitHub Pages).
export default defineConfig({ base: './', build: { target: 'es2020', chunkSizeWarningLimit: 900 } });
