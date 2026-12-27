package sqlite

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/migrations"
)

func TestNotebookMigrationMovesFactsQuestionsAndClues(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	db, err := Open(ctx, filepath.Join(t.TempDir(), "codex.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if _, err := Migrate(ctx, db, migrationsBefore(t, "0033")); err != nil {
		t.Fatal(err)
	}

	records := []struct{ collection, key, before, after string }{
		{"characters", "mira",
			`{"id":"mira","description":"A smith.\n","known":["Has a scar"," ","Two\nlines"],"unknown":[{"text":"Who?","answer":""}],"tags":["a"]}`,
			`{"id":"mira","description":"A smith.\n\n- Has a scar\n- Two\n  lines","questions":[{"text":"Who?","answer":""}],"tags":["a"]}`},
		{"characters", "jan", `{"id":"jan","known":["Limps"],"unknown":[]}`, `{"id":"jan","description":"- Limps"}`},
		{"characters", "eva", `{"id":"eva","description":"Kept ","known":[]}`, `{"id":"eva","description":"Kept "}`},
		{"characters", "plain", `{"id":"plain","name":"Plain"}`, ""},
		{"events", "fire", `{"id":"fire","known":["untouched"]}`, ""},
		{"mysteries", "bell",
			`{"id":"bell","priority":"high","clues":["fire","A torn note"],"characters":["mira"],"locations":["inn"],"questions":["Who rang?"]}`,
			`{"id":"bell","priority":"high","questions":["Who rang?"],"clues":[{"id":"clue-0","text":"","collection":"events","key":"fire"},{"id":"clue-1","text":"A torn note"},{"id":"character-0","text":"","collection":"characters","key":"mira"},{"id":"location-0","text":"","collection":"locations","key":"inn"}]}`},
		{"mysteries", "duke", `{"id":"duke","solved":true}`, `{"id":"duke","theories":[{"id":"solved","text":"Solved","state":"accepted"}]}`},
		{"mysteries", "note", `{"id":"note","solved":false}`, `{"id":"note"}`},
		{"mysteries", "open", `{"id":"open","name":"Open"}`, ""},
	}
	stored := make([]map[string]any, 0, len(records))
	for position, record := range records {
		execute(t, db, `INSERT INTO campaign_records(collection_name, record_key, position, body_json, visibility, revision, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'public', 3, 'created', 'updated')`, record.collection, record.key, position, record.before)
		execute(t, db, `INSERT INTO campaign_record_versions(collection_name, record_key, revision, deleted, updated_at)
			VALUES (?, ?, 3, 0, 'updated')`, record.collection, record.key)
		stored = append(stored, map[string]any{"collection_name": record.collection, "record_key": record.key, "body_json": record.before})
	}
	image, err := json.Marshal(map[string]any{"version": 1, "records": stored})
	if err != nil {
		t.Fatal(err)
	}
	execute(t, db, `INSERT INTO recovery_points(scope, addon_id, created_at, reason, image_json) VALUES ('campaign', '', 'then', 'manual', ?)`, string(image))
	if _, err := Migrate(ctx, db, migrations.FS); err != nil {
		t.Fatal(err)
	}

	var pointJSON string
	if err := db.QueryRow(`SELECT image_json FROM recovery_points`).Scan(&pointJSON); err != nil {
		t.Fatal(err)
	}
	var point struct {
		Records []struct {
			Key  string `json:"record_key"`
			Body string `json:"body_json"`
		} `json:"records"`
	}
	if err := json.Unmarshal([]byte(pointJSON), &point); err != nil || len(point.Records) != len(records) {
		t.Fatalf("recovery point = %s, %v", pointJSON, err)
	}
	for index, record := range records {
		want, wantRevision := record.after, 4
		if want == "" {
			want, wantRevision = record.before, 3
		}
		var body string
		var revision, versionRevision int
		if err := db.QueryRow(`SELECT r.body_json, r.revision, v.revision FROM campaign_records r
			JOIN campaign_record_versions v USING (collection_name, record_key)
			WHERE r.collection_name = ? AND r.record_key = ?`, record.collection, record.key).Scan(&body, &revision, &versionRevision); err != nil {
			t.Fatal(err)
		}
		if !sameJSON(t, body, want) || revision != wantRevision || versionRevision != wantRevision {
			t.Errorf("%s = %s r%d v%d, want %s r%d", record.key, body, revision, versionRevision, want, wantRevision)
		}
		if point.Records[index].Key != record.key || !sameJSON(t, point.Records[index].Body, want) {
			t.Errorf("recovery point %s = %s, want %s", record.key, point.Records[index].Body, want)
		}
	}
	var left int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_schema WHERE name = 'notebook_bodies'`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("working table remains: %d, %v", left, err)
	}
}

func sameJSON(t *testing.T, left, right string) bool {
	t.Helper()
	canonical := func(value string) string {
		var decoded any
		if err := json.Unmarshal([]byte(value), &decoded); err != nil {
			t.Fatalf("%s: %v", value, err)
		}
		encoded, _ := json.Marshal(decoded)
		return string(encoded)
	}
	return canonical(left) == canonical(right)
}
