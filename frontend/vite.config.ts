import path from 'node:path';
// import { defineConfig, loadEnv } from 'vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// import fs from 'node:fs';

const pageModulePattern = /\.(?:t|j)sx?$/;

function normalizeModuleId(id: string) {
  return id.split(path.sep).join('/');
}

function toChunkName(value: string) {
  return value
    .replace(/\.(?:t|j)sx?$/, '')
    .replace(/(^|\/)index$/, '$1index')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

// https://vitejs.dev/config/
export default defineConfig({
  // const env = loadEnv(mode, process.cwd(), '');
  // const backendOrigin = (env.VITE_BACKEND_ORIGIN || 'https://localhost:8000').replace(/\/$/, '');
    plugins: [react()],
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    build: {
      rollupOptions: {
        output: {
          chunkFileNames: 'assets/[name]-[hash].js',
          entryFileNames: 'assets/[name]-[hash].js',
          manualChunks(id) {
            const normalizedId = normalizeModuleId(id);

            if (normalizedId.includes('/node_modules/')) {
              // Keep the React runtime ecosystem in one chunk to avoid
              // cross-chunk circular imports at runtime (blank screen crash).
              if (
                normalizedId.includes('/react/')
                || normalizedId.includes('/react-dom/')
                || normalizedId.includes('/react-router/')
                || normalizedId.includes('/react-router-dom/')
                || normalizedId.includes('/scheduler/')
              ) {
                return 'vendor-react';
              }
              if (normalizedId.includes('/framer-motion/')) return 'vendor-motion';
              if (normalizedId.includes('/gsap/')) return 'vendor-gsap';
              if (normalizedId.includes('/lucide-react/')) return 'vendor-icons';
              if (normalizedId.includes('/@tanstack/react-query/')) return 'vendor-query';
              if (normalizedId.includes('/@msgpack/')) return 'vendor-msgpack';
              return 'vendor';
            }

            if (normalizedId.includes('/src/components/')) return 'app-components';
            if (normalizedId.includes('/src/context/')) return 'app-context';
            if (normalizedId.includes('/src/lib/')) return 'app-lib';
            if (normalizedId.includes('/src/types/')) return 'app-types';

            const pagesMarker = '/src/pages/';
            const pagesIndex = normalizedId.lastIndexOf(pagesMarker);
            if (pagesIndex !== -1 && pageModulePattern.test(normalizedId)) {
              const routePath = normalizedId.slice(pagesIndex + pagesMarker.length);
              return `route-${toChunkName(routePath)}`;
            }
          },
        },
      },
    },
    // server: {
    //   host: 'localhost',
    //   port: 5173,
    //   https: {
    //     key: fs.readFileSync('../backend/certs/localhost+2-key.pem'),
    //     cert: fs.readFileSync('../backend/certs/localhost+2.pem'),
    //   },
    //   proxy: {
    //     '/api': {
    //       target: backendOrigin,
    //       changeOrigin: true,
    //       secure: false,
    //       ws: true,
    //     },
    //   },
    // },
});
