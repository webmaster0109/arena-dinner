// import { defineConfig, loadEnv } from 'vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// import fs from 'node:fs';

// https://vitejs.dev/config/
export default defineConfig({
  // const env = loadEnv(mode, process.cwd(), '');
  // const backendOrigin = (env.VITE_BACKEND_ORIGIN || 'https://localhost:8000').replace(/\/$/, '');
    plugins: [react()],
    optimizeDeps: {
      exclude: ['lucide-react'],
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
