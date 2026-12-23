import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Move the game's stylesheet to the end of <body>. In <head>, a stalled stylesheet would keep
 * the browser from painting the loading message. Scripts still wait for it either way.
 */
const stylesAfterLoadingMessage = {
  name: 'styles-after-loading-message',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { path }) {
      if (path !== '/index.html') return html;
      const links = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
      if (links.length === 0) throw new Error('No stylesheet found in index.html');
      return links
        .reduce((page, link) => page.replace(link, ''), html)
        .replace('</body>', `  ${links.join('\n    ')}\n  </body>`);
    },
  },
};

export default defineConfig({
  base: './',
  plugins: [stylesAfterLoadingMessage],
  server: {
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        gallery: resolve(import.meta.dirname, 'gallery/index.html'),
      },
    },
  },
});
