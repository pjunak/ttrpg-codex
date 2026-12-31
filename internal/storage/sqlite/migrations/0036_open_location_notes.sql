-- An entry is hidden or visible as a whole, so a location no longer holds
-- separate private notes. Their text continues the location's description.
-- Records, their earlier versions and stored campaign recovery points change
-- the same way, so all go through one working table.
CREATE TABLE note_bodies (
    source TEXT NOT NULL,
    point INTEGER NOT NULL,
    place INTEGER NOT NULL,
    key TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(source, point, place)
);

INSERT INTO note_bodies(source, point, place, key, body)
SELECT 'record', 0, rowid, record_key, body_json
FROM campaign_records WHERE collection_name = 'locations';
INSERT INTO note_bodies(source, point, place, key, body)
SELECT 'history', 0, rowid, record_key, body_json
FROM campaign_record_history WHERE collection_name = 'locations';
INSERT INTO note_bodies(source, point, place, key, body)
SELECT 'point', points.point_id, item.key, item.value ->> 'record_key', item.value ->> 'body_json'
FROM recovery_points AS points, json_each(points.image_json, '$.records') AS item
WHERE json_type(points.image_json, '$.records') = 'array'
  AND item.value ->> 'collection_name' = 'locations';
DELETE FROM note_bodies WHERE json_type(body, '$.notes') IS NULL;

UPDATE note_bodies SET body = json_set(body, '$.description', CASE
    WHEN trim(COALESCE(body ->> '$.description', ''), char(9, 10, 13, 32)) = ''
        THEN trim(body ->> '$.notes', char(9, 10, 13, 32))
    ELSE rtrim(body ->> '$.description', char(9, 10, 13, 32)) || char(10, 10) || trim(body ->> '$.notes', char(9, 10, 13, 32)) END)
WHERE json_type(body, '$.notes') = 'text' AND trim(body ->> '$.notes', char(9, 10, 13, 32)) <> '';
UPDATE note_bodies SET body = json_remove(body, '$.notes');

-- Records change the way an ordinary save changes them, so an editor still
-- holding the old record gets a conflict instead of writing it back.
UPDATE campaign_collections SET revision = revision + 1
WHERE name = 'locations' AND EXISTS (SELECT 1 FROM note_bodies WHERE source = 'record');
UPDATE campaign_record_versions SET revision = revision + 1
WHERE deleted = 0 AND collection_name = 'locations' AND record_key IN (SELECT key FROM note_bodies WHERE source = 'record');
UPDATE campaign_records SET revision = revision + 1,
    body_json = (SELECT body FROM note_bodies WHERE source = 'record' AND place = campaign_records.rowid)
WHERE rowid IN (SELECT place FROM note_bodies WHERE source = 'record');
UPDATE campaign_record_history SET
    body_json = (SELECT body FROM note_bodies WHERE source = 'history' AND place = campaign_record_history.rowid)
WHERE rowid IN (SELECT place FROM note_bodies WHERE source = 'history');

UPDATE recovery_points SET image_json = json_set(image_json, '$.records', (
    SELECT json_group_array(json(CASE WHEN changed.body IS NULL THEN item.value
        ELSE json_set(item.value, '$.body_json', changed.body) END) ORDER BY item.key)
    FROM json_each(recovery_points.image_json, '$.records') AS item
    LEFT JOIN note_bodies AS changed ON changed.source = 'point' AND changed.point = recovery_points.point_id AND changed.place = item.key))
WHERE point_id IN (SELECT point FROM note_bodies WHERE source = 'point');

DROP TABLE note_bodies;
