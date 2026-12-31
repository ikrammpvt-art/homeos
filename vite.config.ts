import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleRepertoryApi } from './server/repertoryApi.js';

let viteMode = 'production';
let viteRoot = process.cwd();

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    {
      // Add the Search Console token only when one is configured. Without this the built page used to
      // contain the literal "%VITE_GOOGLE_SITE_VERIFICATION%" and every verification failed.
      name: 'google-site-verification-meta',
      configResolved(config) {
        viteMode = config.mode;
        viteRoot = config.root;
      },
      transformIndexHtml() {
        const env = loadEnv(viteMode, viteRoot, '');
        const token = String(env.VITE_GOOGLE_SITE_VERIFICATION || process.env.VITE_GOOGLE_SITE_VERIFICATION || '').trim();
        if (!token) return [];
        return [{ tag: 'meta', attrs: { name: 'google-site-verification', content: token }, injectTo: 'head' }];
      },
    },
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
    },
    {
      // Static folders under public/ (the landing page /home/, /about/, /privacy-policy/, /terms/)
      // open by folder address on Cloudflare. The dev server only knows file addresses, so map
      // "/home/" to "/home/index.html" locally to behave the same.
      name: 'public-folder-index',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const path = (req.url || '').split('?')[0];
          if (/^\/(home|about|privacy-policy|terms)\/?$/.test(path)) {
            req.url = `/${path.replace(/^\/|\/$/g, '')}/index.html${(req.url || '').slice(path.length)}`;
          }
          next();
        });
      }
    }
  ],
  server: {
    port: 3000,
    // Local development only: never expose the dev server (or workspace files) to the LAN.
    host: '127.0.0.1',
    allowedHosts: ['localhost', '127.0.0.1'],
    fs: {
      deny: [
        '.env', '.env.*', '*.{crt,pem}', '**/.git/**',
        'data/**', 'server/**', 'scripts/**', 'supabase/**', 'deploy/**', 'backups/**',
        '**/*.db', '**/*.db-*', '**/*.sql', '**/*.hosbk',
      ],
    },
  },
  build: {
    target: 'es2022',
    // Never publish source maps: they would hand the whole API surface and client logic to anyone.
    sourcemap: false,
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
