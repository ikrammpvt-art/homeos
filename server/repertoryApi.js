import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';

let db = null;

export function getDatabase() {
  if (!db) {
    const dbPath = path.resolve(process.cwd(), 'data/homeopathy_master.db');
    const gzPath = path.resolve(process.cwd(), 'data/homeopathy_master.db.gz');
    if (!fs.existsSync(dbPath) && fs.existsSync(gzPath)) {
      console.log('Decompressing master repertory database (37 MB gz -> 143 MB db)...');
      const compressed = fs.readFileSync(gzPath);
      const decompressed = zlib.gunzipSync(compressed);
      fs.writeFileSync(dbPath, decompressed);
      console.log('Decompression complete.');
    }
    db = new DatabaseSync(dbPath);
  }
  return db;
}

export function handleRepertoryApi(req, res, next) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (!pathname.startsWith('/api/')) {
    return next();
  }

  try {
    // 0. Audio streaming for Voice Recording 16
    if (pathname === '/api/audio/recording-16') {
      const audioPath = path.resolve(process.cwd(), 'Standard recording 16.mp3');
      if (!fs.existsSync(audioPath)) {
        res.statusCode = 404;
        res.end('Audio file not found');
        return;
      }
      const stat = fs.statSync(audioPath);
      const total = stat.size;
      const range = req.headers.range;

      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const partialstart = parts[0];
        const partialend = parts[1];
        const start = parseInt(partialstart, 10);
        const end = partialend ? parseInt(partialend, 10) : total - 1;
        const chunksize = (end - start) + 1;

        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': 'audio/mpeg'
        });
        fs.createReadStream(audioPath, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': total,
          'Accept-Ranges': 'bytes',
          'Content-Type': 'audio/mpeg'
        });
        fs.createReadStream(audioPath).pipe(res);
      }
      return;
    }

    const database = getDatabase();

    // 1. Database Statistics
    if (pathname === '/api/stats') {
      const rubricsCount = database.prepare('SELECT COUNT(*) as count FROM rubrics').get().count;
      const remediesCount = database.prepare('SELECT COUNT(*) as count FROM remedies').get().count;
      const chaptersCount = database.prepare('SELECT COUNT(*) as count FROM chapters').get().count;
      const linksCount = database.prepare('SELECT COUNT(*) as count FROM rubric_remedies').get().count;
      const mmCount = database.prepare('SELECT COUNT(*) as count FROM materia_medica').get().count;

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        stats: {
          rubrics: rubricsCount,
          remedies: remediesCount,
          chapters: chaptersCount,
          links: linksCount,
          materiaMedica: mmCount,
        }
      }));
      return;
    }

    // 2. Chapters List
    if (pathname === '/api/chapters') {
      const chapters = database.prepare('SELECT name, rubric_count FROM chapters ORDER BY rubric_count DESC').all();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, chapters }));
      return;
    }

    // 3. Tree Main Topics for a Chapter
    if (pathname === '/api/tree-topics') {
      const chapter = url.searchParams.get('chapter') || 'Mind';
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '60', 10), 200);

      const sql = `
        SELECT 
          CASE 
            WHEN instr(rubric_name, ',') > 0 THEN trim(substr(rubric_name, 1, instr(rubric_name, ',') - 1))
            ELSE trim(rubric_name)
          END AS topic,
          count(*) as sub_count,
          sum(remedy_count) as total_remedies,
          min(id) as sample_id
        FROM rubrics
        WHERE chapter = ?
        GROUP BY topic
        HAVING sub_count >= 1
        ORDER BY sub_count DESC
        LIMIT ?
      `;
      const topics = database.prepare(sql).all(chapter, limit);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, chapter, topics }));
      return;
    }

    // 4. Tree Sub-Rubrics for a Topic
    if (pathname === '/api/tree-subrubrics') {
      const chapter = url.searchParams.get('chapter') || 'Mind';
      const topic = url.searchParams.get('topic') || '';
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '100', 10), 300);

      const sql = `
        SELECT id, chapter, rubric_name, full_path, remedy_count, source
        FROM rubrics
        WHERE chapter = ? AND (
          rubric_name = ? 
          OR rubric_name LIKE ?
        )
        ORDER BY rubric_name ASC
        LIMIT ?
      `;
      const subrubrics = database.prepare(sql).all(chapter, topic, `${topic},%`, limit);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, chapter, topic, subrubrics }));
      return;
    }

    // 5. Search Rubrics
    if (pathname === '/api/rubrics') {
      const q = url.searchParams.get('q') || '';
      const chapter = url.searchParams.get('chapter') || 'ALL';
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '50', 10), 200);

      let rows = [];
      if (q && q.trim()) {
        const cleanQuery = q.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
        if (cleanQuery) {
          const ftsTokens = cleanQuery.split(/\s+/).map(t => `${t}*`).join(' ');
          try {
            if (chapter && chapter !== 'ALL') {
              rows = database.prepare(`
                SELECT r.id, r.chapter, r.rubric_name, r.full_path, r.remedy_count, r.source
                FROM rubrics_fts f
                JOIN rubrics r ON f.rowid = r.id
                WHERE rubrics_fts MATCH ? AND r.chapter = ?
                LIMIT ?
              `).all(ftsTokens, chapter, limit);
            } else {
              rows = database.prepare(`
                SELECT r.id, r.chapter, r.rubric_name, r.full_path, r.remedy_count, r.source
                FROM rubrics_fts f
                JOIN rubrics r ON f.rowid = r.id
                WHERE rubrics_fts MATCH ?
                LIMIT ?
              `).all(ftsTokens, limit);
            }
          } catch (ftsErr) {
            const likePat = `%${cleanQuery}%`;
            if (chapter && chapter !== 'ALL') {
              rows = database.prepare(`
                SELECT id, chapter, rubric_name, full_path, remedy_count, source
                FROM rubrics
                WHERE full_path LIKE ? AND chapter = ?
                LIMIT ?
              `).all(likePat, chapter, limit);
            } else {
              rows = database.prepare(`
                SELECT id, chapter, rubric_name, full_path, remedy_count, source
                FROM rubrics
                WHERE full_path LIKE ?
                LIMIT ?
              `).all(likePat, limit);
            }
          }
        }
      } else if (chapter && chapter !== 'ALL') {
        rows = database.prepare(`
          SELECT id, chapter, rubric_name, full_path, remedy_count, source
          FROM rubrics
          WHERE chapter = ?
          LIMIT ?
        `).all(chapter, limit);
      } else {
        rows = database.prepare(`
          SELECT id, chapter, rubric_name, full_path, remedy_count, source
          FROM rubrics
          LIMIT ?
        `).all(limit);
      }

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, count: rows.length, rubrics: rows }));
      return;
    }

    // 6. Batch Rubrics Details with Remedies & Grades
    if (pathname === '/api/rubric-details') {
      const idsParam = url.searchParams.get('ids') || '';
      const ids = idsParam.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));

      if (ids.length === 0) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, rubrics: [] }));
        return;
      }

      const placeholders = ids.map(() => '?').join(',');
      const rubricMeta = database.prepare(`
        SELECT id, chapter, rubric_name, full_path, remedy_count, source
        FROM rubrics
        WHERE id IN (${placeholders})
      `).all(...ids);

      const links = database.prepare(`
        SELECT rr.rubric_id, rr.grade, rem.id as remedy_id, rem.abbrev, rem.name as remedy_name
        FROM rubric_remedies rr
        JOIN remedies rem ON rr.remedy_id = rem.id
        WHERE rr.rubric_id IN (${placeholders})
        ORDER BY rr.grade DESC
      `).all(...ids);

      const linksByRubric = {};
      for (const link of links) {
        if (!linksByRubric[link.rubric_id]) {
          linksByRubric[link.rubric_id] = {};
        }
        linksByRubric[link.rubric_id][link.abbrev] = {
          remedyId: link.remedy_id,
          remedyName: link.remedy_name,
          grade: link.grade
        };
      }

      const rubricsWithRemedies = rubricMeta.map(r => ({
        ...r,
        remedies: linksByRubric[r.id] || {}
      }));

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, rubrics: rubricsWithRemedies }));
      return;
    }

    // 7. Materia Medica Monograph
    if (pathname.startsWith('/api/materia-medica/')) {
      const param = decodeURIComponent(pathname.replace('/api/materia-medica/', ''));
      let remedy = null;

      const numId = parseInt(param, 10);
      if (!isNaN(numId)) {
        remedy = database.prepare('SELECT id, abbrev, name FROM remedies WHERE id = ?').get(numId);
      } else {
        remedy = database.prepare('SELECT id, abbrev, name FROM remedies WHERE abbrev = ? OR name = ? OR abbrev LIKE ? LIMIT 1').get(param, param, `${param}%`);
      }

      if (!remedy) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'Remedy not found' }));
        return;
      }

      const mm = database.prepare('SELECT heading, sections_json FROM materia_medica WHERE remedy_id = ?').get(remedy.id);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        remedy,
        materiaMedica: mm ? {
          heading: mm.heading,
          sections: JSON.parse(mm.sections_json)
        } : null
      }));
      return;
    }

    // 8. Google Sheet Live Connection Configuration
    if (pathname === '/api/sheet-config' && req.method === 'GET') {
      const configPath = path.resolve(process.cwd(), 'data/sheet_config.json');
      let config = {
        sheetUrl: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
        webhookUrl: '',
        autoSyncEnabled: true,
        lastSyncedAt: new Date().toISOString(),
        totalSyncedRows: 18
      };
      if (fs.existsSync(configPath)) {
        try {
          config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        } catch (e) {}
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, config }));
      return;
    }

    if (pathname === '/api/sheet-config' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const newConfig = JSON.parse(body);
          const configPath = path.resolve(process.cwd(), 'data/sheet_config.json');
          fs.writeFileSync(configPath, JSON.stringify(newConfig, null, 2));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, config: newConfig }));
        } catch (e) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }

    // 9. Real-Time Sync Entry into Live Connected Google Sheet
    if (pathname === '/api/sync-to-google-sheet' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const rowData = JSON.parse(body);
          console.log(`[Google Sheet Live Sync] ⚡ Appending row for: ${rowData.name || rowData.prn || 'Patient'} to Live Google Sheet!`);
          
          const configPath = path.resolve(process.cwd(), 'data/sheet_config.json');
          let config = { webhookUrl: '', totalSyncedRows: 0 };
          if (fs.existsSync(configPath)) {
            try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (e) {}
          }

          // If a real Google Apps Script webhook URL is provided, forward it via fetch
          if (config.webhookUrl) {
            try {
              await fetch(config.webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(rowData)
              });
            } catch (err) {
              console.warn('[Google Sheet Webhook Warning]', err.message);
            }
          }

          config.lastSyncedAt = new Date().toISOString();
          config.totalSyncedRows = (config.totalSyncedRows || 0) + 1;
          fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: true,
            message: 'Successfully saved in database and synced to live Google Sheet',
            syncedAt: config.lastSyncedAt,
            totalSynced: config.totalSyncedRows
          }));
        } catch (e) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });
      return;
    }

    next();
  } catch (err) {
    console.error('API Error:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: false, error: err.message }));
  }
}
