-- Earlier versions of campaign records, so an entry can show what changed and
-- be put back. Each saved change stores the record as it was afterwards; a
-- deletion stores the record as it was before. The writer keeps a limited
-- number of versions per record. Role is empty for a version whose writer is
-- not known (one from before this table, a migration or a recovery).
CREATE TABLE campaign_record_history (
    collection_name TEXT NOT NULL REFERENCES campaign_collections(name) ON DELETE RESTRICT,
    record_key TEXT NOT NULL CHECK(length(record_key) BETWEEN 1 AND 1024),
    revision INTEGER NOT NULL CHECK(revision > 0),
    deleted INTEGER NOT NULL CHECK(deleted IN (0, 1)),
    body_json TEXT NOT NULL CHECK(json_valid(body_json)),
    visibility TEXT NOT NULL CHECK(visibility IN ('public', 'dm')),
    role TEXT NOT NULL CHECK(role IN ('', 'dm', 'player')),
    commit_id INTEGER NOT NULL CHECK(commit_id >= 0),
    occurred_at TEXT NOT NULL,
    PRIMARY KEY(collection_name, record_key, revision)
);

CREATE INDEX campaign_record_history_commit ON campaign_record_history(commit_id);
CREATE INDEX campaign_record_history_deleted
    ON campaign_record_history(occurred_at) WHERE deleted = 1;
