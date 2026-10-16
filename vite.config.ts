import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleRepertoryApi } from './server/repertoryApi.js';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'repertory-api-plugin',
      configureServer(server) {
        // The API runs inside the dev server, so give it the .env values (server secrets included).
        const env = loadEnv(server.config.mode, server.config.root, '');
        for (const [key, value] of Object.entries(env)) {
          if (process.env[key] === undefined) process.env[key] = value;
        }
        server.middlewares.use(handleRepertoryApi);
      }
    }
  ],
  server: {
    port: 3000,
    host: true,
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/@supabase/')) {
            return 'vendor-supabase';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
          if (id.includes('node_modules/jsbarcode/')) {
            return 'vendor-barcode';
          }
        },
      },
    },
  },
});
