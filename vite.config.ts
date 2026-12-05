import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  const isLowRam = process.env.ELECTROSTOCK_LOW_RAM === '1';
  return {
    publicDir: 'public',
    build: {
      sourcemap: !isLowRam,
      rollupOptions: {
        maxParallelFileOps: isLowRam ? 2 : 20,
      },
    },
    plugins: [
      react(), 
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon-v2.ico', 'pwa-192-v2.png', 'pwa-512-v2.png'],
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 5000000, // 5MB
          navigateFallbackDenylist: [/^\/directus/, /^\/api/],
        },
        manifest: {
          name: 'ElectroStock',
          short_name: 'ElectroStock',
          description: 'Electronic Component Inventory Management',
          theme_color: '#060913',
          background_color: '#060913',
          display: 'standalone',
          icons: [
            {
              src: 'pwa-192-v2.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: 'pwa-512-v2.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: 'pwa-512-v2.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        }
      })
    ],
    define: {},
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: false,
      cors: true,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      cors: true,
      allowedHosts: true,
    },
  };
});
