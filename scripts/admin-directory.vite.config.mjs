import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// UI fixtures have no API middleware, server secrets or background workers.
export default defineConfig({ plugins: [react(), tailwindcss()], server: { host: '127.0.0.1', port: 4175, strictPort: true } });
