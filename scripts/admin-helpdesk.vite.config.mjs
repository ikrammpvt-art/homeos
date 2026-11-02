// Local preview of the admin Help desk tab with example data (no database, no secrets).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
const mock = fileURLToPath(new URL('./fixtures/adminHelpdeskService.mock.ts', import.meta.url));
export default defineConfig({
  plugins: [react(), tailwindcss(), { name: 'mock-admin-helpdesk', enforce: 'pre', resolveId(id) { return id.endsWith('services/adminHelpdeskService') ? mock : null; } }],
  server: { port: 4176, strictPort: true },
});
