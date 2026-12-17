import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm}'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
      manifest: {
        name: 'World Weaver',
        short_name: 'World Weaver',
        description: 'Offline-first living world engine and narrative roleplay studio',
        start_url: '/',
        display: 'standalone',
        background_color: '#f4efe6',
        theme_color: '#f4efe6',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
    }),
  ],
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm'],
  },
  worker: {
    format: 'es',
  },
  server: {
    proxy: {
      '/nano-gpt': {
        target: 'https://nano-gpt.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/nano-gpt/, ''),
      },
    },
  },
  preview: {
    proxy: {
      '/nano-gpt': {
        target: 'https://nano-gpt.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/nano-gpt/, ''),
      },
    },
  },
});
