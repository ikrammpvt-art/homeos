import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { handleRepertoryApi, getDatabase } from './repertoryApi.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.map': 'application/json'
};

function serveStaticFile(req, res, filePath) {
  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // Fallback to index.html for SPA client-side routing
      const indexPath = path.join(DIST_DIR, 'index.html');
      fs.readFile(indexPath, (indexErr, content) => {
        if (indexErr) {
          res.statusCode = 404;
          res.end('Not Found. Please run `npm run build` first.');
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache, no-store, must-revalidate'
        });
        res.end(content);
      });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isImmutable = filePath.includes('/assets/');

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache'
    });

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });
}

const server = http.createServer((req, res) => {
  // Pass to Repertory & Clinic API handler
  handleRepertoryApi(req, res, () => {
    // If not an API route, serve Vite static build
    const cleanUrl = req.url.split('?')[0];
    const safePath = path.normalize(cleanUrl).replace(/^(\.\.[/\\])+/, '');
    const requestedFile = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

    serveStaticFile(req, res, requestedFile);
  });
});

server.listen(PORT, HOST, () => {
  console.log('====================================================');
  console.log(`🚀 Homeopathy SaaS Cloud Server is LIVE on Railway!`);
  console.log(`📡 URL: http://${HOST}:${PORT}`);
  console.log(`📁 Static files serving from: ${DIST_DIR} ->`, fs.existsSync(DIST_DIR) ? fs.readdirSync(DIST_DIR) : 'NOT FOUND');
  console.log(`🔒 Security: JWT Protected & Multi-Tenant RLS Enabled`);
  try {
    console.log('📦 Initializing Master Repertory Database...');
    getDatabase();
    console.log('✅ Master Repertory Database (178k Rubrics) is READY!');
  } catch (err) {
    console.warn('⚠️ Database pre-init notice:', err.message);
  }
  console.log('====================================================');
});
