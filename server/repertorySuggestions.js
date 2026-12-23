/**
 * Verified repertory rubric suggestions and remedy comparison from the local SQLite repertory.
 *
 * Search uses the existing FTS/synonym helpers, but every candidate is re-read from the rubrics
 * table before display so IDs, names, chapters, sources and remedy counts are never invented.
 * No potency, percentage or match-score claims are returned.
 */
import { queryMatchingRubrics } from './aiVoiceSynthesizer.js';

const SEARCHABLE_CATEGORIES = new Set(['symptom', 'history', 'observation']);
const SEARCHABLE_STATUSES = new Set(['present', 'uncertain']);
const ALLOWED_PROBE_TABLES = new Set(['rubrics', 'rubric_remedies', 'remedies']);
const MAX_MATCHES_PER_GROUP = 6;
const MAX_COMPARISON_ROWS = 12;

function suggestionError(code, message) {
  return Object.assign(new Error(message), { code });
}

/** Checks that the database handle and required tables can actually be read. */
export function repertoryDatabaseAvailable(database, tables = ['rubrics']) {
  if (!database || typeof database.prepare !== 'function') return false;
  try {
    for (const table of tables) {
      if (!ALLOWED_PROBE_TABLES.has(table)) return false;
      const statement = database.prepare(`SELECT 1 AS ok FROM ${table} LIMIT 1`);
      if (typeof statement?.get === 'function') statement.get();
      else if (typeof statement?.all === 'function') statement.all();
      else return false;
    }
    return true;
  } catch {
    return false;
  }
}

function observationIsSearchable(obs) {
  if (!obs || typeof obs !== 'object') return false;
  if (typeof obs.searchable === 'boolean') return obs.searchable;
  if (obs.about !== 'patient') return false;
  if (!SEARCHABLE_CATEGORIES.has(obs.category)) return false;
  if (!SEARCHABLE_STATUSES.has(obs.status)) return false;
  if (obs.role === 'doctor') return false;
  return true;
}

function readVerifiedRubrics(database, candidateIds, maxMatches) {
  const uniqueIds = [];
  const seen = new Set();
  for (const rawId of candidateIds) {
    const id = Number(rawId);
    if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }
  const matches = [];
  for (let offset = 0; offset < uniqueIds.length && matches.length < maxMatches; offset += 50) {
    const chunk = uniqueIds.slice(offset, offset + 50);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = database.prepare(`
      SELECT id, chapter, rubric_name, full_path, source, remedy_count
      FROM rubrics
      WHERE id IN (${placeholders})
    `).all(...chunk);
    const byId = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!row || typeof row !== 'object') continue;
      const id = Number(row.id);
      if (!Number.isInteger(id) || id < 1) continue;
      if (typeof row.chapter !== 'string' || !row.chapter.trim()) continue;
      if (typeof row.rubric_name !== 'string' || !row.rubric_name.trim()) continue;
      if (typeof row.full_path !== 'string' || !row.full_path.trim()) continue;
      if (typeof row.source !== 'string' || !row.source.trim()) continue;
      if (typeof row.remedy_count !== 'number' || !Number.isFinite(row.remedy_count)) continue;
      byId.set(id, {
        id,
        chapter: row.chapter,
        rubric_name: row.rubric_name,
        full_path: row.full_path,
        source: row.source,
        remedy_count: row.remedy_count,
      });
    }
    for (const id of chunk) {
      const row = byId.get(id);
      if (row) matches.push(row);
      if (matches.length >= maxMatches) break;
    }
  }
  return matches;
}

function unavailableSuggestions() {
  return {
    repertoryUnavailable: true,
    groups: [],
    unmatched: [],
    selectedRubricIds: [],
  };
}

/**
 * Build one rubric group per searchable observation (alternative matches capped at 6).
 * Default selectedRubricIds contains only the first match of each group. Searchable
 * observations with no matches and model unclear items are returned in unmatched.
 */
export function buildRubricSuggestions(database, observations = [], searchTerms = [], unclear = []) {
  if (!repertoryDatabaseAvailable(database, ['rubrics'])) return unavailableSuggestions();

  try {
    const inputObservations = Array.isArray(observations) ? observations : [];
    const validObservations = [];
    const obsById = new Map();
    for (const obs of inputObservations) {
      if (!obs || typeof obs !== 'object') continue;
      const id = typeof obs.id === 'string' ? obs.id.trim() : '';
      if (!id || obsById.has(id)) continue;
      if (typeof obs.text !== 'string' || !obs.text.trim()) continue;
      if (typeof obs.quote !== 'string' || !obs.quote.trim()) continue;
      obsById.set(id, obs);
      validObservations.push(obs);
    }

    const termsByObservation = new Map();
    let termCount = 0;
    for (const rawTerm of Array.isArray(searchTerms) ? searchTerms : []) {
      if (termCount >= 30) break;
      if (!rawTerm || typeof rawTerm !== 'object' || Array.isArray(rawTerm)) continue;
      const observationId = typeof rawTerm.observationId === 'string' ? rawTerm.observationId.trim() : '';
      const observation = obsById.get(observationId);
      if (!observation || !observationIsSearchable(observation)) continue;
      const query = typeof rawTerm.query === 'string' ? rawTerm.query.trim() : '';
      if (!query || query.length > 120) continue;
      let chapter = '';
      if (rawTerm.chapter !== undefined && rawTerm.chapter !== null) {
        if (typeof rawTerm.chapter !== 'string') continue;
        chapter = rawTerm.chapter.trim();
        if (chapter.length > 40) continue;
      }
      const term = { observationId, query, ...(chapter ? { chapter } : {}) };
      const list = termsByObservation.get(observationId) || [];
      list.push(term);
      termsByObservation.set(observationId, list);
      termCount++;
    }

    const groups = [];
    const unmatched = [];
    const selectedRubricIds = [];
    for (const obs of validObservations) {
      if (!observationIsSearchable(obs)) continue;
      const terms = termsByObservation.get(obs.id) || [];
      const candidateIds = [];
      for (const term of terms) {
        const found = queryMatchingRubrics(database, [{
          q: term.query,
          chapter: term.chapter || '',
          evidence: obs.quote.trim(),
        }], MAX_MATCHES_PER_GROUP);
        for (const row of Array.isArray(found) ? found : []) {
          const id = Number(row?.id);
          if (Number.isInteger(id) && id > 0 && !candidateIds.includes(id)) candidateIds.push(id);
        }
      }
      const verified = readVerifiedRubrics(database, candidateIds, MAX_MATCHES_PER_GROUP);
      const role = typeof obs.role === 'string' && obs.role ? obs.role : 'unknown';
      if (verified.length > 0) {
        const matches = verified.map(row => ({ ...row, evidence: obs.quote.trim() }));
        groups.push({
          observationId: obs.id,
          symptom: obs.text.trim(),
          quote: obs.quote.trim(),
          role,
          turnIds: Array.isArray(obs.turnIds) ? obs.turnIds.filter(id => typeof id === 'string') : [],
          uncertain: obs.status === 'uncertain',
          matches,
        });
        selectedRubricIds.push(matches[0].id);
      } else {
        unmatched.push({
          text: obs.text.trim(),
          quote: obs.quote.trim(),
          role,
          reason: 'No matching rubric found.',
        });
      }
    }

    for (const entry of Array.isArray(unclear) ? unclear.slice(0, 30) : []) {
      if (!entry || typeof entry !== 'object') continue;
      const text = typeof entry.text === 'string' ? entry.text.trim().slice(0, 240) : '';
      if (!text) continue;
      const reasonRaw = typeof entry.reason === 'string' ? entry.reason.trim().slice(0, 160) : '';
      unmatched.push({ text, reason: reasonRaw || 'Needs clarification' });
    }

    return { repertoryUnavailable: false, groups, unmatched, selectedRubricIds };
  } catch {
    // Any database/schema/search failure: no partial or sample rubrics.
    return unavailableSuggestions();
  }
}

function emptyComparison() {
  return { selectedRubricIds: [], rows: [], totalSelected: 0 };
}

/**
 * Deterministic remedy comparison for 1..50 unique positive rubric ids. Grades come only from
 * rubric_remedies; rows are sorted coverage, weighted grade sum, name, and capped at 12.
 */
export function compareRemedies(database, rubricIds) {
  if (!Array.isArray(rubricIds) || rubricIds.length < 1 || rubricIds.length > 50) {
    throw suggestionError('INVALID_RUBRIC_IDS', 'Choose between 1 and 50 rubric ids');
  }
  const ids = [];
  const seen = new Set();
  for (const id of rubricIds) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) {
      throw suggestionError('INVALID_RUBRIC_IDS', 'Rubric ids must be positive integers');
    }
    if (seen.has(id)) throw suggestionError('INVALID_RUBRIC_IDS', 'Rubric ids must be unique');
    seen.add(id);
    ids.push(id);
  }
  if (!repertoryDatabaseAvailable(database, ['rubrics', 'rubric_remedies', 'remedies'])) {
    throw suggestionError('REPERTORY_UNAVAILABLE', 'Rubric matching is unavailable');
  }

  try {
    const placeholders = ids.map(() => '?').join(',');
    const rubricRows = database.prepare(`
      SELECT id, full_path
      FROM rubrics
      WHERE id IN (${placeholders})
    `).all(...ids);
    if (!Array.isArray(rubricRows) || rubricRows.length !== ids.length) {
      throw suggestionError('INVALID_RUBRIC_IDS', 'Unknown rubric id');
    }
    const rubricById = new Map();
    for (const row of rubricRows) {
      const id = Number(row?.id);
      if (Number.isInteger(id) && id > 0) rubricById.set(id, row);
    }
    for (const id of ids) {
      if (!rubricById.has(id)) throw suggestionError('INVALID_RUBRIC_IDS', 'Unknown rubric id');
    }

    const links = database.prepare(`
      SELECT rr.rubric_id AS rubric_id, rr.grade AS grade,
             rem.id AS remedy_id, rem.name AS name, rem.abbrev AS abbrev
      FROM rubric_remedies rr
      JOIN remedies rem ON rem.id = rr.remedy_id
      WHERE rr.rubric_id IN (${placeholders})
    `).all(...ids);

    const byRemedy = new Map();
    for (const link of Array.isArray(links) ? links : []) {
      if (!link || typeof link !== 'object') continue;
      const rubricId = Number(link.rubric_id);
      const remedyId = Number(link.remedy_id);
      const grade = Number(link.grade);
      const rubric = rubricById.get(rubricId);
      if (!rubric || !Number.isInteger(remedyId) || remedyId < 1 || !Number.isFinite(grade)) continue;
      let entry = byRemedy.get(remedyId);
      if (!entry) {
        entry = {
          remedyId,
          name: typeof link.name === 'string' ? link.name : '',
          abbrev: typeof link.abbrev === 'string' ? link.abbrev : '',
          seenRubrics: new Set(),
          contributions: [],
        };
        byRemedy.set(remedyId, entry);
      }
      if (entry.seenRubrics.has(rubricId)) continue;
      entry.seenRubrics.add(rubricId);
      entry.contributions.push({
        rubricId,
        fullPath: typeof rubric.full_path === 'string' ? rubric.full_path : '',
        grade,
      });
    }

    const totalSelected = ids.length;
    const rows = [];
    for (const entry of byRemedy.values()) {
      entry.contributions.sort((a, b) => (
        b.grade - a.grade || String(a.fullPath).localeCompare(String(b.fullPath))
      ));
      const weightedScore = entry.contributions.reduce((sum, item) => sum + item.grade, 0);
      rows.push({
        remedyId: entry.remedyId,
        name: entry.name,
        abbrev: entry.abbrev,
        coverage: entry.contributions.length,
        weightedScore,
        totalSelected,
        contributions: entry.contributions,
      });
    }
    rows.sort((a, b) => (
      b.coverage - a.coverage
      || b.weightedScore - a.weightedScore
      || String(a.name).localeCompare(String(b.name))
    ));

    return {
      selectedRubricIds: ids,
      rows: rows.slice(0, MAX_COMPARISON_ROWS),
      totalSelected,
    };
  } catch (err) {
    if (err?.code === 'INVALID_RUBRIC_IDS' || err?.code === 'REPERTORY_UNAVAILABLE') throw err;
    throw suggestionError('REPERTORY_UNAVAILABLE', 'Rubric matching is unavailable');
  }
}

export { emptyComparison };
