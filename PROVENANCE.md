# Repertory provenance record

Reviewed 12 October 2026. Source origins below were supplied by the project owner. This records evidence and unresolved questions; it is not a signed ownership attestation or a legal clearance.

The local SQLite database contains 178,815 rubrics and 1,929,119 remedy links. The actual source column is `rubrics.source`, not `repertory_source`. No verified remedy proving-date dataset is present, so a post-publication addition audit is still pending. Remedy names alone do not establish when or from which compilation a link originated.

| Local source | Rubrics | Reported origin | Evidence and remaining work |
| --- | ---: | --- | --- |
| Kent Synthesis | 74,667 | J. T. Kent; OOREP Publicum in `data_source/oorep.sql.gz` | `scripts/build_super_database.py` assigns this label to Publicum; the label is not evidence of a RadarOpus export. Verify the exact upstream dump revision and database-specific notices. |
| Kent (Continental) | 68,741 | OOREP Kent-DE | The importer maps Kent-DE to this label. The German transcription, translation and later revisions need separate provenance. |
| Boger Boenninghausen (BBCR) | 29,896 | C. M. Boger, original 1905; `data_source/boenn_bogner.csv`; OpenHomeopath/OOREP community data | Original-text public-domain status does not establish the rights in the supplied digital edition or modern additions. Exact upstream file/revision and terms remain unverified. |
| Bönninghausen Pocket Book | 2,718 | Bönninghausen, original 1846; T. F. Allen English edition 1891; `data_source/boenn_allen.csv` | Same digital-edition verification remains pending. Allen is not a separate rubric source value in this database. |
| Boericke Clinical | 2,793 | Oscar E. Boericke, original 1906/1927; `data_source/boericke_rep/*.htm` from Médi-T/Homeoint | Local HTML includes a Médi-T 2000 copyright notice. Separate original text from HTML/transcription rights; preserve attribution and confirm permission where required. |

William Boericke's materia medica was reported as OOREP `mminfo` ID 20 with licence marker `Public`, based on the 1927 edition. This marker and exact edition should be preserved with the extracted text; a rubric count is not a materia-medica audit.

## Primary upstream evidence

- [OOREP](https://github.com/nondeterministic/oorep) publishes its software under GPL-3.0. A repository software licence must not be assumed to resolve every imported database's rights.
- [OpenHomeopath](https://github.com/henri-hulski/OpenHomeopath) states AGPL version 3 or later for the software, and describes imported OpenRep repertories, revised German Kent and cross-references. The owner's shorthand “Public Domain / GPL” is insufficient to clear those digital contributions.
- [OOREP local repertory](https://github.com/drwjkirkpatrick-web/oorep-local-repertory) identifies GPL v3 and OOREP as its data source.
- Reported Boericke transcription: [Médi-T/Homeoint](http://homeoint.org/books/boericrep/). The upstream page could not be independently fetched during this review; the local notice was inspected.

## Input fingerprints

SHA-256 of files present locally at review time:

| File | SHA-256 |
| --- | --- |
| `data_source/oorep.sql.gz` | `0a20753505bd99e1942382f6fca7c6d9a29cd8fad0715ebbade64c1bbf11948e` |
| `data_source/boenn_allen.csv` | `102aa6bffa09150e1e3f9d157d5924073f26cb271c56afd917b0c44eaa33dd1a` |
| `data_source/boenn_bogner.csv` | `9f65b76d99dfd88a573e53a45e114a9be319c59dfe8d3007df746f6e237dafd9` |

Extraction dates, upstream commit IDs, licences for each transcription/translation, modern remedy additions, and written owner attestation remain pending. Do not describe this dataset as entirely public domain or copyright-cleared until those questions are resolved.
