import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// `data/` sert de publicDir : usage.json est ainsi servi à la racine, sans être
// copié ni dupliqué.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: fileURLToPath(new URL('../data', import.meta.url)),
  plugins: [react()],
  server: { port: 5180, open: true },
  build: {
    outDir: fileURLToPath(new URL('../dist', import.meta.url)),
    emptyOutDir: true,
    // `data/` sert de publicDir pour le serveur de développement, mais n'a rien
    // à faire dans un build : l'app macOS lit les agrégats depuis
    // Application Support, et on évite de recopier des données dans dist/.
    copyPublicDir: false,
    // Un seul JS et un seul CSS : l'app macOS les replie ensuite dans un unique
    // index.html, ce qui lui évite tout serveur et toute question de CORS.
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 1024 * 1024,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        assetFileNames: 'assets/app.[ext]',
      },
    },
  },
});
