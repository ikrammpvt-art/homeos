import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { handleRepertoryApi, getDatabase } from './repertoryApi.js';
import { securityHeaders } from './securityHeaders.js';
import { startSheetsWorkerTimer } from './sheetsWorker.js';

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
  for (const [name, value] of Object.entries(securityHeaders())) res.setHeader(name, value);

  const isHtml = filePath.endsWith('.html') || filePath.endsWith('/') || !path.extname(filePath);
  const targetFile = isHtml ? path.join(DIST_DIR, 'index.html') : filePath;
  const acceptEncoding = req.headers['accept-encoding'] || '';
  const supportsGzip = /\bgzip\b/.test(acceptEncoding);

  fs.stat(targetFile, (err, stats) => {
    if (err || !stats.isFile()) {
      // Fallback to index.html for SPA client-side routing
      const indexPath = path.join(DIST_DIR, 'index.html');
      fs.readFile(indexPath, 'utf8', (indexErr, content) => {
        if (indexErr) {
          res.statusCode = 404;
          res.end('Not Found. Please run `npm run build` first.');
          return;
        }
        const verificationToken = process.env.GOOGLE_SITE_VERIFICATION || process.env.VITE_GOOGLE_SITE_VERIFICATION || 'homoeo-verified';
        const finalHtml = content.replace(/%VITE_GOOGLE_SITE_VERIFICATION%/g, verificationToken);
        
        if (supportsGzip) {
          const gzipped = zlib.gzipSync(Buffer.from(finalHtml, 'utf8'));
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Encoding': 'gzip',
            'Content-Length': gzipped.length,
            'Vary': 'Accept-Encoding',
            'Cache-Control': 'no-cache, no-store, must-revalidate'
          });
          res.end(gzipped);
        } else {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': Buffer.byteLength(finalHtml),
            'Vary': 'Accept-Encoding',
            'Cache-Control': 'no-cache, no-store, must-revalidate'
          });
          res.end(finalHtml);
        }
      });
      return;
    }

    if (isHtml) {
      fs.readFile(targetFile, 'utf8', (readErr, content) => {
        if (readErr) {
          res.statusCode = 500;
          res.end('Server Error reading HTML');
          return;
        }
        const verificationToken = process.env.GOOGLE_SITE_VERIFICATION || process.env.VITE_GOOGLE_SITE_VERIFICATION || 'homoeo-verified';
        const finalHtml = content.replace(/%VITE_GOOGLE_SITE_VERIFICATION%/g, verificationToken);
        
        if (supportsGzip) {
          const gzipped = zlib.gzipSync(Buffer.from(finalHtml, 'utf8'));
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Encoding': 'gzip',
            'Content-Length': gzipped.length,
            'Vary': 'Accept-Encoding',
            'Cache-Control': 'no-cache, no-store, must-revalidate'
          });
          res.end(gzipped);
        } else {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': Buffer.byteLength(finalHtml),
            'Vary': 'Accept-Encoding',
            'Cache-Control': 'no-cache, no-store, must-revalidate'
          });
          res.end(finalHtml);
        }
      });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isImmutable = filePath.includes('/assets/');
    const isCompressible = /\.(html|js|mjs|css|json|svg|txt|xml|map)$/i.test(filePath);

    if (supportsGzip && isCompressible) {
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Encoding': 'gzip',
        'Vary': 'Accept-Encoding',
        'Cache-Control': isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache'
      });
      const stream = fs.createReadStream(filePath);
      const gzipStream = zlib.createGzip({ level: 6 });
      stream.pipe(gzipStream).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stats.size,
        'Vary': 'Accept-Encoding',
        'Cache-Control': isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache'
      });
      const stream = fs.createReadStream(filePath);
      stream.pipe(res);
    }
  });
}

const server = http.createServer((req, res) => {
  // Pass to Repertory & Clinic API handler
  handleRepertoryApi(req, res, () => {
    const cleanUrl = req.url.split('?')[0];

    // Google Site Verification File Handler (e.g. /google1a2b3c4d5e6f.html)
    const googleMatch = cleanUrl.match(/^\/(google[a-zA-Z0-9_-]+)\.html$/i);
    if (googleMatch) {
      const fileName = googleMatch[1];
      console.log(`[Google Verification] 🔍 Responding to Google Site Verification: ${fileName}.html`);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache'
      });
      res.end(`google-site-verification: ${fileName}.html`);
      return;
    }

    // If not an API route, serve Vite static build
    const safePath = path.normalize(cleanUrl).replace(/^(\.\.[/\\])+/, '');
    const requestedFile = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

    // Never serve anything outside dist/, whatever the URL looks like.
    if (requestedFile !== DIST_DIR && !requestedFile.startsWith(DIST_DIR + path.sep)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    serveStaticFile(req, res, requestedFile);
  });
});

// Safety net: log and keep serving instead of letting one stray error stop the server.
process.on('unhandledRejection', (err) => {
  console.error('[Server] unhandled rejection:', err?.code || err?.name || 'error', err?.message || '');
});

server.listen(PORT, HOST, () => {
  console.log('====================================================');
  console.log(`🚀 Homeopathy SaaS Cloud Server is LIVE on Railway!`);
  console.log(`📡 URL: http://${HOST}:${PORT}`);
  console.log(`📁 Static files serving from: ${DIST_DIR} ->`, fs.existsSync(DIST_DIR) ? fs.readdirSync(DIST_DIR) : 'NOT FOUND');
  console.log('🔒 Security: Supabase session login on every API route, row level security per clinic');
  try {
    console.log('📦 Initializing Master Repertory Database...');
    getDatabase();
    console.log('✅ Master Repertory Database (178k Rubrics) is READY!');
  } catch (err) {
    console.warn('⚠️ Database pre-init notice:', err.message);
  }

  // Copy changed visits to Google Sheets. On Cloud Run a scheduler calls /api/cron/sheets-sync instead;
  // set SHEETS_WORKER_INTERVAL_MS (for example 60000) only on a server that stays running.
  const sheetsTimer = startSheetsWorkerTimer(Number(process.env.SHEETS_WORKER_INTERVAL_MS) || 0);
  if (sheetsTimer) console.log(`Sheets worker runs every ${Number(process.env.SHEETS_WORKER_INTERVAL_MS) / 1000}s inside this server`);

  console.log('====================================================');
});
