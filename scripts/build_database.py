#!/usr/bin/env python3
"""
Homeopathy Full Database Builder
Extracts Kent's Repertory (74,667 rubrics, 735,566 remedy grades, 2,432 remedies)
and Boericke's Complete Materia Medica (688 remedies, 6,393 sections)
from public domain OOREP database into an optimized SQLite database with FTS5 index.
"""

import gzip
import sqlite3
import os
import json
import time

SOURCE_FILE = 'data_source/oorep.sql.gz'
OUTPUT_DB = 'data/homeopathy_master.db'
PUBLIC_DATA_DIR = 'public/data'

def main():
    start_time = time.time()
    os.makedirs('data', exist_ok=True)
    os.makedirs(PUBLIC_DATA_DIR, exist_ok=True)
    os.makedirs(os.path.join(PUBLIC_DATA_DIR, 'chapters'), exist_ok=True)

    if os.path.exists(OUTPUT_DB):
        os.remove(OUTPUT_DB)

    print("Step 1: Connecting to SQLite database at", OUTPUT_DB)
    conn = sqlite3.connect(OUTPUT_DB)
    cursor = conn.cursor()

    # Enable fast writes
    cursor.execute("PRAGMA synchronous = OFF;")
    cursor.execute("PRAGMA journal_mode = MEMORY;")

    # Schema creation
    print("Step 2: Creating database schema...")
    cursor.execute("""
    CREATE TABLE remedies (
        id INTEGER PRIMARY KEY,
        abbrev TEXT NOT NULL,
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
        content=rubrics,
        content_rowid=id
    );
    """)

    print("Step 3: Streaming and extracting data from oorep.sql.gz...")
    remedy_rows = []
    rubric_rows = []
    rubric_remedy_rows = []
    mm_chapters = {}
    mm_sections = {}
    valid_rubric_ids = set()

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

            # 1. Parse Remedies
            if current_table == 'remedy':
                parts = line.strip().split('\t')
                if len(parts) >= 3:
                    try:
                        rid = int(parts[0])
                        abbr = parts[1]
                        name = parts[2]
                        remedy_rows.append((rid, abbr, name))
                    except ValueError:
                        pass

            # 2. Parse Rubrics (Edition: 'publicum')
            elif current_table == 'rubric':
                parts = line.strip().split('\t')
                # abbrev, id, mother, ismother, chapterid, fullpath, path, textt
                if len(parts) >= 6 and parts[0] == 'publicum':
                    try:
                        rub_id = int(parts[1])
                        full_path = parts[5].strip()
                        if not full_path:
                            continue
                        
                        # Chapter is first component before comma
                        chapter = full_path.split(',')[0].strip()
                        # Rubric name is remainder of path or full path
                        rubric_name = full_path
                        if ',' in full_path:
                            rubric_name = full_path.split(',', 1)[1].strip()

                        valid_rubric_ids.add(rub_id)
                        rubric_rows.append((rub_id, chapter, rubric_name, full_path))
                    except ValueError:
                        pass

            # 3. Parse Rubric-Remedy Links (Edition: 'publicum')
            elif current_table == 'rubricremedy':
                parts = line.strip().split('\t')
                # abbrev, rubricid, remedyid, weight, chapterid
                if len(parts) >= 4 and parts[0] == 'publicum':
                    try:
                        rub_id = int(parts[1])
                        rem_id = int(parts[2])
                        grade = int(parts[3])
                        if rub_id in valid_rubric_ids and 1 <= grade <= 4:
                            rubric_remedy_rows.append((rub_id, rem_id, grade))
                    except ValueError:
                        pass

            # 4. Parse Materia Medica Chapters
            elif current_table == 'mmchapter':
                parts = line.strip().split('\t')
                # id, mminfo_id, heading, remedy_id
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

            # 5. Parse Materia Medica Sections
            elif current_table == 'mmsection':
                parts = line.strip().split('\t')
                # id, mmchapter_id, depth, parent_sec_id, succ_sec_id, heading, content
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

    print(f"Step 4: Inserting {len(remedy_rows):,} remedies into SQLite...")
    cursor.executemany("INSERT OR IGNORE INTO remedies (id, abbrev, name) VALUES (?, ?, ?);", remedy_rows)

    print(f"Step 5: Inserting {len(rubric_rows):,} rubrics into SQLite...")
    cursor.executemany("INSERT OR IGNORE INTO rubrics (id, chapter, rubric_name, full_path) VALUES (?, ?, ?, ?);", rubric_rows)

    print(f"Step 6: Inserting {len(rubric_remedy_rows):,} rubric-remedy links into SQLite...")
    cursor.executemany("INSERT OR IGNORE INTO rubric_remedies (rubric_id, remedy_id, grade) VALUES (?, ?, ?);", rubric_remedy_rows)

    print("Step 7: Compiling Materia Medica monographs...")
    mm_rows = []
    for mm_cid, (rem_id, heading) in mm_chapters.items():
        secs = mm_sections.get(mm_cid, [])
        if secs:
            mm_rows.append((rem_id, heading, json.dumps(secs)))

    cursor.executemany("INSERT OR REPLACE INTO materia_medica (remedy_id, heading, sections_json) VALUES (?, ?, ?);", mm_rows)
    print(f"Inserted {len(mm_rows):,} Materia Medica monographs.")

    print("Step 8: Calculating remedy counts and chapters...")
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

    print("Step 9: Building Full-Text Search (FTS5) Index...")
    cursor.execute("""
    INSERT INTO rubrics_fts(rowid, full_path, chapter)
    SELECT id, full_path, chapter FROM rubrics;
    """)

    print("Step 10: Creating SQLite indexes for instant query performance...")
    cursor.execute("CREATE INDEX idx_rubrics_chapter ON rubrics(chapter);")
    cursor.execute("CREATE INDEX idx_rr_rubric ON rubric_remedies(rubric_id);")
    cursor.execute("CREATE INDEX idx_rr_remedy ON rubric_remedies(remedy_id);")
    cursor.execute("CREATE INDEX idx_remedies_abbrev ON remedies(abbrev);")

    conn.commit()

    # Check stats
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

    print("\n" + "=" * 50)
    print("SUCCESS: HOMEOPATHY MASTER DATABASE BUILT!")
    print(f"Total Chapters: {final_chapters}")
    print(f"Total Remedies: {final_remedies:,}")
    print(f"Total Rubrics: {final_rubrics:,}")
    print(f"Total Remedy-Rubric Links: {final_links:,}")
    print(f"Total Materia Medica Monographs: {final_mm:,}")
    print(f"Final SQLite Database Size: {db_size_mb:.2f} MB")
    print(f"Total elapsed time: {time.time() - start_time:.2f} seconds")
    print("=" * 50 + "\n")

    conn.close()

if __name__ == '__main__':
    main()
