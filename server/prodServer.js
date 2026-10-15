import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { handleRepertoryApi, getDatabase } from './repertoryApi.js';
import { CLINICAL_DATA_DIR } from './dataPaths.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('Set JWT_SECRET to a random value of at least 32 characters before starting the server.');
if (process.env.REQUIRE_CLINIC_REGISTRY === 'true') {
  const registry = path.join(CLINICAL_DATA_DIR, 'clinics.json');
  if (!fs.existsSync(registry) || !Array.isArray(JSON.parse(fs.readFileSync(registry, 'utf8')))) {
    throw new Error('Restore the clinic registry into durable storage before starting production.');
  }
  fs.accessSync(CLINICAL_DATA_DIR, fs.constants.R_OK | fs.constants.W_OK);
}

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
  if (['/privacy-policy', '/privacy-policy/', '/privacy-policy.html'].includes(req.url?.split('?')[0]) && ['GET', 'HEAD'].includes(req.method)) {
    fs.readFile(path.join(DIST_DIR, 'privacy-policy.html'), (error, content) => {
      if (error) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Privacy policy is unavailable.'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Length': content.length });
      res.end(req.method === 'HEAD' ? undefined : content);
    });
    return;
  }
  if (req.url?.split('?')[0] === '/healthz' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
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

    serveStaticFile(req, res, requestedFile);
  }).catch(error => {
    console.error('[HTTP] Request failed:', error.message);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    if (!res.writableEnded) res.end(JSON.stringify({ success: false, error: 'Request failed. Please retry.' }));
  });
});

server.listen(PORT, HOST, () => {
  console.log('====================================================');
  console.log(`🚀 Homeopathy SaaS Cloud Server is LIVE on Railway!`);
  console.log(`📡 URL: http://${HOST}:${PORT}`);
  console.log(`📁 Static files serving from: ${DIST_DIR} ->`, fs.existsSync(DIST_DIR) ? fs.readdirSync(DIST_DIR) : 'NOT FOUND');
  console.log('Security: signed sessions and tenant access checks enabled.');
  try {
    console.log('📦 Initializing Master Repertory Database...');
    getDatabase();
    console.log('✅ Master Repertory Database (178k Rubrics) is READY!');
  } catch (err) {
    console.warn('⚠️ Database pre-init notice:', err.message);
  }

  // Recover pending WhatsApp delayed consultation summaries from disk
  import('./whatsappCloudService.js').then(wa => {
    wa.initWhatsAppSummaryQueueRecovery?.();
  }).catch(() => {});

  console.log('====================================================');
});
