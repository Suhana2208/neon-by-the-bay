// Vite turns our TypeScript into one fast, minified web page.
// The finished page goes into ../docs, which is exactly where GitHub Pages serves the game from,
// so https://suhana2208.github.io/neon-by-the-bay/ keeps working.
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  // everything (code + styles) goes inside one index.html, so it also opens by double-click
  // and loads with a single download
  plugins: [viteSingleFile()],
  build: {
    outDir: '../docs',
    emptyOutDir: true,
    target: 'es2020',
  },
  server: { port: 5173 },
});
