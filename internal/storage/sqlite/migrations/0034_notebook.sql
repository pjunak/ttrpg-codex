-- Bring stored entries to the players' notebook:
--   * a character's known facts become a list at the end of its description;
--   * a character's open questions move to "questions", which every entry has;
--   * a mystery's clues become objects, and its linked characters and
--     locations become clues about them;
--   * a mystery marked as solved gets an accepted theory.
-- Records and stored campaign recovery points change the same way, so both go
-- through one working table; point 0 holds the records.
CREATE TABLE notebook_bodies (
    point INTEGER NOT NULL,
    place INTEGER NOT NULL,
    collection TEXT NOT NULL,
    before TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(point, place)
);

INSERT INTO notebook_bodies(point, place, collection, before, body)
SELECT 0, rowid, collection_name, body_json, body_json
FROM campaign_records WHERE collection_name IN ('characters', 'mysteries');

INSERT INTO notebook_bodies(point, place, collection, before, body)
SELECT points.point_id, item.key, item.value ->> 'collection_name', item.value ->> 'body_json', item.value ->> 'body_json'
FROM recovery_points AS points, json_each(points.image_json, '$.records') AS item
WHERE json_type(points.image_json, '$.records') = 'array'
  AND item.value ->> 'collection_name' IN ('characters', 'mysteries');

UPDATE notebook_bodies SET body = json_set(body, '$.description',
    rtrim(COALESCE(body ->> 'description', ''), ' ' || char(9, 10, 13))
    || CASE WHEN trim(COALESCE(body ->> 'description', ''), ' ' || char(9, 10, 13)) = '' THEN '' ELSE char(10, 10) END
    || (SELECT group_concat('- ' || replace(trim(fact.value, ' ' || char(9, 10, 13)), char(10), char(10) || '  '), char(10) ORDER BY fact.key)
        FROM json_each(notebook_bodies.body, '$.known') AS fact
        WHERE fact.type = 'text' AND trim(fact.value, ' ' || char(9, 10, 13)) <> ''))
WHERE collection = 'characters' AND EXISTS (
    SELECT 1 FROM json_each(notebook_bodies.body, '$.known') AS fact
    WHERE fact.type = 'text' AND trim(fact.value, ' ' || char(9, 10, 13)) <> '');
UPDATE notebook_bodies SET body = json_remove(body, '$.known')
WHERE collection = 'characters' AND json_type(body, '$.known') IS NOT NULL;

UPDATE notebook_bodies SET body = json_set(body, '$.questions', json(body -> '$.unknown'))
WHERE collection = 'characters' AND json_array_length(body, '$.unknown') > 0;
UPDATE notebook_bodies SET body = json_remove(body, '$.unknown')
WHERE collection = 'characters' AND json_type(body, '$.unknown') IS NOT NULL;

UPDATE notebook_bodies SET body = json_remove(json_set(body, '$.clues', (
    SELECT json_group_array(json(clue) ORDER BY part, place) FROM (
        SELECT 1 AS part, clue.key AS place, CASE
            WHEN clue.type = 'object' THEN clue.value
            WHEN EXISTS (SELECT 1 FROM campaign_records WHERE collection_name = 'events' AND record_key = clue.value)
                THEN json_object('id', 'clue-' || clue.key, 'text', '', 'collection', 'events', 'key', clue.value)
            ELSE json_object('id', 'clue-' || clue.key, 'text', trim(clue.value, ' ' || char(9, 10, 13))) END AS clue
        FROM json_each(notebook_bodies.body, '$.clues') AS clue
        WHERE clue.type = 'object' OR clue.type = 'text' AND trim(clue.value, ' ' || char(9, 10, 13)) <> ''
        UNION ALL
        SELECT 2, link.key, json_object('id', 'character-' || link.key, 'text', '', 'collection', 'characters', 'key', link.value)
        FROM json_each(notebook_bodies.body, '$.characters') AS link WHERE link.type = 'text' AND link.value <> ''
        UNION ALL
        SELECT 3, link.key, json_object('id', 'location-' || link.key, 'text', '', 'collection', 'locations', 'key', link.value)
        FROM json_each(notebook_bodies.body, '$.locations') AS link WHERE link.type = 'text' AND link.value <> ''
    ))), '$.characters', '$.locations')
WHERE collection = 'mysteries' AND (json_type(body, '$.clues') IS NOT NULL
    OR json_type(body, '$.characters') IS NOT NULL OR json_type(body, '$.locations') IS NOT NULL);

-- An accepted theory is what solves a mystery now.
UPDATE notebook_bodies SET body = json_set(body, '$.theories',
    json_array(json_object('id', 'solved', 'text', 'Solved', 'state', 'accepted')))
WHERE collection = 'mysteries' AND json_type(body, '$.solved') = 'true';
UPDATE notebook_bodies SET body = json_remove(body, '$.solved')
WHERE collection = 'mysteries' AND json_type(body, '$.solved') IS NOT NULL;

DELETE FROM notebook_bodies WHERE body = before;

-- Records change the way an ordinary save changes them, so an editor still
-- holding the old record gets a conflict instead of writing it back.
UPDATE campaign_collections SET revision = revision + 1
WHERE name IN (SELECT collection FROM notebook_bodies WHERE point = 0);
UPDATE campaign_record_versions SET revision = revision + 1
WHERE deleted = 0 AND (collection_name, record_key) IN (
    SELECT collection_name, record_key FROM campaign_records
    WHERE rowid IN (SELECT place FROM notebook_bodies WHERE point = 0));
UPDATE campaign_records SET revision = revision + 1,
    body_json = (SELECT body FROM notebook_bodies WHERE point = 0 AND place = campaign_records.rowid)
WHERE rowid IN (SELECT place FROM notebook_bodies WHERE point = 0);

UPDATE recovery_points SET image_json = json_set(image_json, '$.records', (
    SELECT json_group_array(json(CASE WHEN changed.body IS NULL THEN item.value
        ELSE json_set(item.value, '$.body_json', changed.body) END) ORDER BY item.key)
    FROM json_each(recovery_points.image_json, '$.records') AS item
    LEFT JOIN notebook_bodies AS changed ON changed.point = recovery_points.point_id AND changed.place = item.key))
WHERE point_id IN (SELECT point FROM notebook_bodies WHERE point > 0);

DROP TABLE notebook_bodies;
