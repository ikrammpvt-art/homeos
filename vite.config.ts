import { defineConfig } from 'vite';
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
        server.middlewares.use(handleRepertoryApi);
      }
    }
  ],
  server: {
    port: 3000,
    host: true,
    allowedHosts: true,
  },
});
