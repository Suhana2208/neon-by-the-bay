// Vite turns our TypeScript into one fast, minified web page.
// The finished page goes into ../docs, which is exactly where GitHub Pages serves the game from,
// so https://suhana2208.github.io/neon-by-the-bay/ keeps working.
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Some libraries contain the raw "replacement character" (code 0xFFFD) in their text. Browsers don't mind,
// but some hosts (like claude.ai) refuse pages with it, so we write it as an escape sequence instead
// (backslash, u, F, F, F, D), which means exactly the same thing in JavaScript.
const REPLACEMENT_CHAR = String.fromCharCode(0xfffd);
const ESCAPED = String.fromCharCode(92) + 'uFFFD';
const escapeReplacementChar = (): Plugin => ({
  name: 'escape-replacement-char',
  enforce: 'post',
  generateBundle(_options, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type === 'chunk') file.code = file.code.split(REPLACEMENT_CHAR).join(ESCAPED);
      else if (typeof file.source === 'string') file.source = file.source.split(REPLACEMENT_CHAR).join(ESCAPED);
    }
  },
});

export default defineConfig({
  base: './',
  // everything (code + styles) goes inside one index.html, so it also opens by double-click
  // and loads with a single download
  plugins: [viteSingleFile(), escapeReplacementChar()],
  build: {
    outDir: '../docs',
    emptyOutDir: true,
    target: 'es2020',
  },
  server: { port: 5173 },
});
