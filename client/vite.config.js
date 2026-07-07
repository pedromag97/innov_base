import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null, // registamos manualmente em main.jsx (update periódico)
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      workbox: {
        // Versões novas assumem o controlo IMEDIATAMENTE (sem ficar presa na
        // versão antiga até fechar todas as abas).
        skipWaiting: true,
        clientsClaim: true,
        // App shell pré-cacheado (JS/CSS/HTML) — abre offline.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // GETs da API: rede primeiro; sem rede, serve a última resposta
            // conhecida (o terreno vê os trabalhos mesmo sem sinal).
            // Downloads de anexos ficam de fora (pesados).
            urlPattern: /\/api\/(?!.*\/(download|link)).*/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 150, maxAgeSeconds: 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Tiles do OpenStreetMap: cache agressiva (o mapa funciona offline
            // nas zonas já visitadas).
            urlPattern: /^https:\/\/[abc]\.tile\.openstreetmap\.org\/.*/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'osm-tiles',
              expiration: { maxEntries: 500, maxAgeSeconds: 7 * 24 * 3600 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      manifest: {
        name: 'FieldBase — Gestão de Trabalhos',
        short_name: 'FieldBase',
        description: 'Gestão de trabalhos de campo',
        lang: 'pt-PT',
        theme_color: '#3e4c54',
        background_color: '#3e4c54',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          // Maskable com zona de segurança: o Android recorta o ícone num
          // círculo/squircle — sem margem, o logo aparecia cortado no atalho.
          { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    // Permite importar ../shared/states.js (fonte única de estados).
    fs: { allow: ['..'] },
    proxy: {
      // Em dev, encaminha /api para o backend Express.
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
});
