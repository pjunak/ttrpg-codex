package sqlite

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/pjunak/ttrpg-codex/internal/storage/sqlite/migrations"
)

func TestStoredIconsMigrationReplacesSymbols(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	db, err := Open(ctx, filepath.Join(t.TempDir(), "codex.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if _, err := Migrate(ctx, db, migrationsBefore(t, "0035")); err != nil {
		t.Fatal(err)
	}

	records := []struct{ collection, key, before, after string }{
		{"companions", "paw", `{"id":"paw","icon":"🐾","note":"kept 🐾"}`, `{"id":"paw","note":"kept 🐾"}`},
		{"companions", "lizard", `{"id":"lizard","icon":" 🦎 "}`, `{"id":"lizard","icon":"icon:dragon"}`},
		{"companions", "chosen", `{"id":"chosen","icon":"icon:wolf"}`, ""},
		{"companions", "none", `{"id":"none","name":"None"}`, ""},
		{"factions", "scales", `{"id":"scales","badge":"⚖️","textColor":"#fff"}`, `{"id":"scales","badge":"icon:scales"}`},
		{"factions", "text", `{"id":"text","badge":"Snake"}`, `{"id":"text"}`},
		{"characters", "other", `{"id":"other","icon":"🐾"}`, ""},
		{"settings", "playerParty", `{"name":"Us","icon":"⚔","badge":"🛡","textColor":"#fff"}`, `{"name":"Us","icon":"icon:blades","badge":"icon:party"}`},
		{"settings", "characterStatuses",
			`[{"id":"alive","icon":"●"},{"id":"dead","icon":"✦"},{"id":"unknown","icon":"icon:eye"},{"id":"lost","icon":"⚓"},{"id":"odd","icon":"??"},{"id":"plain"}]`,
			`[{"id":"alive","icon":"icon:heart"},{"id":"dead","icon":"icon:skull"},{"id":"unknown","icon":"icon:eye"},{"id":"lost","icon":"icon:anchor"},{"id":"odd"},{"id":"plain"}]`},
		{"settings", "pinTypes", `[{"id":"city","icon":"🏛","size":32},{"id":"inn","size":24}]`, `[{"id":"city","size":32},{"id":"inn","size":24}]`},
		{"settings", "mapViews", `[{"id":"up","icon":"🏰"},{"id":"down","icon":"📍"}]`, `[{"id":"up","icon":"icon:fortress"},{"id":"down","icon":"icon:locations"}]`},
		{"settings", "sidebarLayout",
			`{"sections":[{"id":"a","icon":"","pages":["/"]},{"id":"b","icon":"🐉"},{"id":"c","icon":"x"}],"hidden":["/history"]}`,
			`{"sections":[{"id":"a","icon":"","pages":["/"]},{"id":"b","icon":"icon:dragon"},{"id":"c","icon":""}],"hidden":["/history"]}`},
		{"settings", "attitudes", `[{"id":"ally","icon":"🐉"}]`, ""},
	}
	stored := make([]map[string]any, 0, len(records))
	for position, record := range records {
		execute(t, db, `INSERT INTO campaign_records(collection_name, record_key, position, body_json, visibility, revision, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'public', 3, 'created', 'updated')`, record.collection, record.key, position, record.before)
		execute(t, db, `INSERT INTO campaign_record_versions(collection_name, record_key, revision, deleted, updated_at)
			VALUES (?, ?, 3, 0, 'updated')`, record.collection, record.key)
		execute(t, db, `INSERT INTO campaign_record_history(collection_name, record_key, revision, deleted, body_json, visibility, role, commit_id, occurred_at)
			VALUES (?, ?, 2, 0, ?, 'public', 'dm', 1, 'then')`, record.collection, record.key, record.before)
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
		var body, earlier string
		var revision, versionRevision int
		if err := db.QueryRow(`SELECT r.body_json, r.revision, v.revision, h.body_json FROM campaign_records r
			JOIN campaign_record_versions v USING (collection_name, record_key)
			JOIN campaign_record_history h USING (collection_name, record_key)
			WHERE r.collection_name = ? AND r.record_key = ?`, record.collection, record.key).Scan(&body, &revision, &versionRevision, &earlier); err != nil {
			t.Fatal(err)
		}
		if !sameJSON(t, body, want) || revision != wantRevision || versionRevision != wantRevision {
			t.Errorf("%s = %s r%d v%d, want %s r%d", record.key, body, revision, versionRevision, want, wantRevision)
		}
		if !sameJSON(t, earlier, want) {
			t.Errorf("earlier version of %s = %s, want %s", record.key, earlier, want)
		}
		if point.Records[index].Key != record.key || !sameJSON(t, point.Records[index].Body, want) {
			t.Errorf("recovery point %s = %s, want %s", record.key, point.Records[index].Body, want)
		}
	}
	var left int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_schema WHERE name IN ('icon_bodies', 'icon_names')`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("working tables remain: %d, %v", left, err)
	}
}
