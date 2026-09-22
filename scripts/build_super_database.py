#!/usr/bin/env python3
"""
Homeopathy Master Super Database Builder
Merges:
1. Kent's Classical Repertory (English Publicum) - 74,667 rubrics
2. Kent's Continental Repertory (German/Multilingual) - 68,741 rubrics
3. Boger Boenninghausen Characteristics & Repertory (BBCR) - 29,896 rubrics
4. Bönninghausen's Therapeutic Pocket Book (T.F. Allen) - 2,718 rubrics
5. Oscar E. Boericke Clinical Repertory - 2,793 rubrics
6. William Boericke Complete Materia Medica - 686 monographs
Total: Nearly 180,000+ Classical & Clinical Rubrics and ~2 MILLION Remedy Links!
"""

import gzip
import sqlite3
import os
import re
import glob
import csv
import json
import time

SOURCE_FILE = 'data_source/oorep.sql.gz'
BOERICKE_DIR = 'data_source/boericke_rep'
BOENN_ALLEN_CSV = 'data_source/boenn_allen.csv'
BOENN_BOGER_CSV = 'data_source/boenn_bogner.csv'
OUTPUT_DB = 'data/homeopathy_master.db'

GERMAN_CHAPTER_MAP = {
    'Gemüt': 'Mind (Gemüt)',
    'Schwindel': 'Vertigo (Schwindel)',
    'Kopf': 'Head (Kopf)',
    'Auge': 'Eye (Auge)',
    'Sehen': 'Vision (Sehen)',
    'Ohr': 'Ear (Ohr)',
    'Hören': 'Hearing (Hören)',
    'Nase': 'Nose (Nase)',
    'Gesicht': 'Face (Gesicht)',
    'Mund': 'Mouth (Mund)',
    'Zähne': 'Teeth (Zähne)',
    'Hals': 'Throat (Hals)',
    'Äußerer Hals': 'External Throat (Äußerer Hals)',
    'Magen': 'Stomach (Magen)',
    'Bauch': 'Abdomen (Bauch)',
    'Rektum': 'Rectum (Rektum)',
    'Stuhl': 'Stool (Stuhl)',
    'Blase': 'Bladder (Blase)',
    'Nieren': 'Kidneys (Nieren)',
    'Prostata': 'Prostate (Prostata)',
    'Harnröhre': 'Urethra (Harnröhre)',
    'Urin': 'Urine (Urin)',
    'Männliche Genitalien': 'Genitalia Male (Männlich)',
    'Weibliche Genitalien': 'Genitalia Female (Weiblich)',
    'Kehlkopf und Trachea': 'Larynx & Trachea (Kehlkopf)',
    'Atmung': 'Respiration (Atmung)',
    'Husten': 'Cough (Husten)',
    'Auswurf': 'Expectoration (Auswurf)',
    'Brust': 'Chest (Brust)',
    'Rücken': 'Back (Rücken)',
    'Extremitäten': 'Extremities (Extremitäten)',
    'Schlaf': 'Sleep (Schlaf)',
    'Frost': 'Chill (Frost)',
    'Fieber': 'Fever (Fieber)',
    'Schweiß': 'Perspiration (Schweiß)',
    'Haut': 'Skin (Haut)',
    'Allgemeines': 'Generalities (Allgemeines)',
}

def main():
    start_time = time.time()
    os.makedirs('data', exist_ok=True)

    if os.path.exists(OUTPUT_DB):
        os.remove(OUTPUT_DB)

    print("Step 1: Connecting to SQLite database at", OUTPUT_DB)
    conn = sqlite3.connect(OUTPUT_DB)
    cursor = conn.cursor()

    cursor.execute("PRAGMA synchronous = OFF;")
    cursor.execute("PRAGMA journal_mode = MEMORY;")

    print("Step 2: Creating database schema...")
    cursor.execute("""
    CREATE TABLE remedies (
        id INTEGER PRIMARY KEY,
        abbrev TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE chapters (
        name TEXT PRIMARY KEY,
        rubric_count INTEGER DEFAULT 0
    );
    """)

    cursor.execute("""
    CREATE TABLE rubrics (
        id INTEGER PRIMARY KEY,
        chapter TEXT NOT NULL,
        rubric_name TEXT NOT NULL,
        full_path TEXT NOT NULL,
        source TEXT NOT NULL,
        remedy_count INTEGER DEFAULT 0
    );
    """)

    cursor.execute("""
    CREATE TABLE rubric_remedies (
        rubric_id INTEGER NOT NULL,
        remedy_id INTEGER NOT NULL,
        grade INTEGER NOT NULL,
        PRIMARY KEY (rubric_id, remedy_id)
    );
    """)

    cursor.execute("""
    CREATE TABLE materia_medica (
        remedy_id INTEGER PRIMARY KEY,
        heading TEXT NOT NULL,
        sections_json TEXT NOT NULL
    );
    """)

    cursor.execute("""
    CREATE VIRTUAL TABLE rubrics_fts USING fts5(
        full_path,
        chapter,
        source,
        content=rubrics,
        content_rowid=id
    );
    """)

    print("Step 3: Streaming remedies, rubrics, and monographs from oorep.sql.gz...")
    remedy_rows = []
    rubric_rows = []
    rubric_remedy_rows = []
    mm_chapters = {}
    mm_sections = {}
    remedy_abbr_map = {}
    next_remedy_id = 10000

    current_table = None

    with gzip.open(SOURCE_FILE, 'rt', encoding='utf-8', errors='ignore') as f:
        for line in f:
            if line.startswith('COPY public.'):
                parts = line.split()
                current_table = parts[1].replace('public.', '').split('(')[0]
                continue
            elif line.startswith('\\.'):
                current_table = None
                continue

            if not current_table:
                continue

            # 1. Remedies
            if current_table == 'remedy':
                parts = line.strip().split('\t')
                if len(parts) >= 3:
                    try:
                        rid = int(parts[0])
                        abbr = parts[1].strip()
                        name = parts[2].strip()
                        remedy_rows.append((rid, abbr, name))
                        remedy_abbr_map[abbr.lower()] = rid
                        remedy_abbr_map[abbr.lower().rstrip('.')] = rid
                    except ValueError:
                        pass

            # 2. Rubrics (Publicum + Kent-DE)
            elif current_table == 'rubric':
                parts = line.strip().split('\t')
                if len(parts) >= 6:
                    edition = parts[0]
                    if edition in ['publicum', 'kent-de']:
                        try:
                            raw_id = int(parts[1])
                            full_path = parts[5].strip()
                            if not full_path:
                                continue

                            rub_id = raw_id if edition == 'publicum' else (200000 + raw_id)
                            raw_ch = full_path.split(',')[0].strip()

                            if edition == 'kent-de':
                                chapter = GERMAN_CHAPTER_MAP.get(raw_ch, f"German {raw_ch}")
                                source = 'Kent (Continental)'
                            else:
                                chapter = raw_ch
                                source = 'Kent Synthesis'

                            rubric_name = full_path
                            if ',' in full_path:
                                rubric_name = full_path.split(',', 1)[1].strip()

                            rubric_rows.append((rub_id, chapter, rubric_name, full_path, source))
                        except ValueError:
                            pass

            # 3. Rubric-Remedy Links
            elif current_table == 'rubricremedy':
                parts = line.strip().split('\t')
                if len(parts) >= 4:
                    edition = parts[0]
                    if edition in ['publicum', 'kent-de']:
                        try:
                            raw_rub_id = int(parts[1])
                            rem_id = int(parts[2])
                            grade = int(parts[3])
                            rub_id = raw_rub_id if edition == 'publicum' else (200000 + raw_rub_id)

                            if 1 <= grade <= 4:
                                rubric_remedy_rows.append((rub_id, rem_id, grade))
                        except ValueError:
                            pass

            # 4. Materia Medica Chapters
            elif current_table == 'mmchapter':
                parts = line.strip().split('\t')
                if len(parts) >= 4:
                    try:
                        cid = int(parts[0])
                        heading = parts[2]
                        rem_id_str = parts[3]
                        if rem_id_str != '\\N':
                            rem_id = int(rem_id_str)
                            mm_chapters[cid] = (rem_id, heading)
                    except ValueError:
                        pass

            # 5. Materia Medica Sections
            elif current_table == 'mmsection':
                parts = line.strip().split('\t')
                if len(parts) >= 7:
                    try:
                        mm_cid = int(parts[1])
                        sec_heading = parts[5].strip()
                        content = parts[6].replace('\\n', '\n').strip()
                        if mm_cid in mm_chapters:
                            if mm_cid not in mm_sections:
                                mm_sections[mm_cid] = []
                            mm_sections[mm_cid].append({'heading': sec_heading, 'content': content})
                    except ValueError:
                        pass

    # Step 4: Ingest Boger Boenninghausen Characteristics & Repertory (BBCR)
    print("Step 4: Ingesting Boger Boenninghausen (BBCR) from CSV...")
    boger_rubric_map = {}
    boger_start_id = 600000
    boger_links = []
    
    with open(BOENN_BOGER_CSV, 'r', encoding='utf-8', errors='ignore') as f:
        reader = csv.reader(f)
        next(reader, None)
        for row in reader:
            if len(row) >= 4:
                ch = row[0].strip().capitalize()
                sym = row[1].strip()
                rem_str = row[2].strip()
                try:
                    grade = min(max(int(row[3].strip()), 1), 4)
                except ValueError:
                    grade = 1

                rubric_key = (ch, sym)
                if rubric_key not in boger_rubric_map:
                    boger_start_id += 1
                    full_p = f"BBCR: {ch} - {sym}"
                    boger_rubric_map[rubric_key] = (boger_start_id, f"BBCR {ch}", sym, full_p, 'Boger Boenninghausen (BBCR)')
                    rub_id = boger_start_id
                else:
                    rub_id = boger_rubric_map[rubric_key][0]

                # Match remedy
                r_key = rem_str.lower().rstrip('.')
                if r_key not in remedy_abbr_map:
                    next_remedy_id += 1
                    remedy_rows.append((next_remedy_id, rem_str, rem_str))
                    remedy_abbr_map[r_key] = next_remedy_id
                
                rem_id = remedy_abbr_map[r_key]
                boger_links.append((rub_id, rem_id, grade))

    print(f"Adding {len(boger_rubric_map):,} Boger BBCR rubrics and {len(boger_links):,} links...")
    rubric_rows.extend(boger_rubric_map.values())
    rubric_remedy_rows.extend(boger_links)

    # Step 5: Ingest Bönninghausen Therapeutic Pocket Book (Allen)
    print("Step 5: Ingesting Bönninghausen Therapeutic Pocket Book (Allen) from CSV...")
    allen_rubric_map = {}
    allen_start_id = 700000
    allen_links = []

    with open(BOENN_ALLEN_CSV, 'r', encoding='utf-8', errors='ignore') as f:
        reader = csv.reader(f)
        next(reader, None)
        for row in reader:
            if len(row) >= 4:
                ch = row[0].strip().capitalize()
                sym = row[1].strip()
                rem_str = row[2].strip()
                try:
                    grade = min(max(int(row[3].strip()), 1), 4)
                except ValueError:
                    grade = 1

                rubric_key = (ch, sym)
                if rubric_key not in allen_rubric_map:
                    allen_start_id += 1
                    full_p = f"Boenninghausen: {ch} - {sym}"
                    allen_rubric_map[rubric_key] = (allen_start_id, f"Boenn {ch}", sym, full_p, 'Bönninghausen Pocket Book')
                    rub_id = allen_start_id
                else:
                    rub_id = allen_rubric_map[rubric_key][0]

                r_key = rem_str.lower().rstrip('.')
                if r_key not in remedy_abbr_map:
                    next_remedy_id += 1
                    remedy_rows.append((next_remedy_id, rem_str, rem_str))
                    remedy_abbr_map[r_key] = next_remedy_id

                rem_id = remedy_abbr_map[r_key]
                allen_links.append((rub_id, rem_id, grade))

    print(f"Adding {len(allen_rubric_map):,} Bönninghausen Allen rubrics and {len(allen_links):,} links...")
    rubric_rows.extend(allen_rubric_map.values())
    rubric_remedy_rows.extend(allen_links)

    # Step 6: Ingest Oscar Boericke Clinical Repertory
    print("Step 6: Ingesting Oscar E. Boericke Clinical Repertory files...")
    boericke_files = glob.glob(os.path.join(BOERICKE_DIR, '*.htm'))
    boericke_rubric_id = 500000
    boericke_rubrics = []
    boericke_links = []

    for fpath in boericke_files:
        ch_raw = os.path.basename(fpath).replace('.htm', '').capitalize()
        with open(fpath, 'r', encoding='latin1', errors='ignore') as f:
            html = f.read()

        entries = re.findall(r'<p[^>]*>(.*?)</p>', html, re.DOTALL)
        for e in entries:
            clean = re.sub(r'<[^>]+>', ' ', e).strip()
            if '--' in clean:
                parts = clean.split('--', 1)
                rub_name = parts[0].strip()
                rems_str = parts[1].strip()

                if len(rub_name) >= 3 and len(rems_str) >= 2:
                    boericke_rubric_id += 1
                    full_path = f"Boericke: {ch_raw} - {rub_name}"
                    boericke_rubrics.append((boericke_rubric_id, f"Boericke {ch_raw}", rub_name, full_path, 'Boericke Clinical'))

                    for r_chunk in rems_str.split(','):
                        r_token = r_chunk.strip().rstrip('.')
                        grade = 1
                        if f'<b>{r_chunk}' in e or f'<b><font' in e:
                            grade = 3
                        elif '<i>' in e or 'italic' in e:
                            grade = 2

                        r_key = r_token.lower()
                        if r_key in remedy_abbr_map:
                            rem_id = remedy_abbr_map[r_key]
                            boericke_links.append((boericke_rubric_id, rem_id, grade))

    print(f"Adding {len(boericke_rubrics):,} Boericke Clinical rubrics and {len(boericke_links):,} links...")
    rubric_rows.extend(boericke_rubrics)
    rubric_remedy_rows.extend(boericke_links)

    # Insert into SQLite
    print(f"Step 7: Inserting {len(remedy_rows):,} remedies into SQLite...")
    cursor.executemany("INSERT OR IGNORE INTO remedies (id, abbrev, name) VALUES (?, ?, ?);", remedy_rows)

    print(f"Step 8: Inserting {len(rubric_rows):,} total combined rubrics into SQLite...")
    cursor.executemany("INSERT OR IGNORE INTO rubrics (id, chapter, rubric_name, full_path, source) VALUES (?, ?, ?, ?, ?);", rubric_rows)

    print(f"Step 9: Inserting {len(rubric_remedy_rows):,} total rubric-remedy links into SQLite...")
    cursor.executemany("INSERT OR IGNORE INTO rubric_remedies (rubric_id, remedy_id, grade) VALUES (?, ?, ?);", rubric_remedy_rows)

    # Materia Medica
    print("Step 10: Compiling Boericke Materia Medica monographs...")
    mm_rows = []
    for mm_cid, (rem_id, heading) in mm_chapters.items():
        secs = mm_sections.get(mm_cid, [])
        if secs:
            mm_rows.append((rem_id, heading, json.dumps(secs)))

    cursor.executemany("INSERT OR REPLACE INTO materia_medica (remedy_id, heading, sections_json) VALUES (?, ?, ?);", mm_rows)

    # Update counts and chapters
    print("Step 11: Updating remedy counts & building chapters...")
    cursor.execute("""
    UPDATE rubrics
    SET remedy_count = (
        SELECT COUNT(*) FROM rubric_remedies WHERE rubric_remedies.rubric_id = rubrics.id
    );
    """)

    cursor.execute("""
    INSERT INTO chapters (name, rubric_count)
    SELECT chapter, COUNT(*) FROM rubrics GROUP BY chapter;
    """)

    # FTS5 Index
    print("Step 12: Building SQLite FTS5 Index over all rubrics...")
    cursor.execute("""
    INSERT INTO rubrics_fts(rowid, full_path, chapter, source)
    SELECT id, full_path, chapter, source FROM rubrics;
    """)

    # Performance Indexes
    print("Step 13: Creating performance indexes...")
    cursor.execute("CREATE INDEX idx_rubrics_chapter ON rubrics(chapter);")
    cursor.execute("CREATE INDEX idx_rubrics_source ON rubrics(source);")
    cursor.execute("CREATE INDEX idx_rr_rubric ON rubric_remedies(rubric_id);")
    cursor.execute("CREATE INDEX idx_rr_remedy ON rubric_remedies(remedy_id);")
    cursor.execute("CREATE INDEX idx_remedies_abbrev ON remedies(abbrev);")

    conn.commit()

    cursor.execute("SELECT COUNT(*) FROM remedies;")
    final_remedies = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM rubrics;")
    final_rubrics = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM rubric_remedies;")
    final_links = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM materia_medica;")
    final_mm = cursor.fetchone()[0]
    cursor.execute("SELECT COUNT(*) FROM chapters;")
    final_chapters = cursor.fetchone()[0]

    db_size_mb = os.path.getsize(OUTPUT_DB) / (1024 * 1024)

    print("\n" + "=" * 65)
    print("🏆 SUCCESS: ULTIMATE HOMEOPATHY MASTER DATABASE BUILT!")
    print(f"Total Combined Rubrics: {final_rubrics:,} RUBRICS")
    print(f"Total Remedies: {final_remedies:,} MEDICINES")
    print(f"Total Remedy-Rubric Links: {final_links:,} GRADE WEIGHTS")
    print(f"Total Classical & Clinical Chapters: {final_chapters}")
    print(f"Total Materia Medica Monographs: {final_mm:,}")
    print(f"Final SQLite Database Size: {db_size_mb:.2f} MB")
    print(f"Total Build Time: {time.time() - start_time:.2f} seconds")
    print("=" * 65 + "\n")

    conn.close()

if __name__ == '__main__':
    main()
