-- A stored icon is `icon:<name>`, or nothing for the default. Convert the
-- symbols and emoji the campaigns still hold, and drop the ones without a
-- matching icon:
--   * a companion's icon and a faction's badge;
--   * the party's icon and badge;
--   * the icons of character statuses, saved map views and menu sections.
-- Marker types lose theirs: a marker shows its own picture.
-- Records, their earlier versions and stored campaign recovery points change
-- the same way, so all go through one working table.
CREATE TABLE icon_names (symbol TEXT PRIMARY KEY, icon TEXT NOT NULL);
INSERT INTO icon_names(symbol, icon) VALUES
    ('🐉', 'icon:dragon'), ('🐲', 'icon:dragon'), ('🦎', 'icon:dragon'), ('🐺', 'icon:wolf'),
    ('🦉', 'icon:bird'), ('🦅', 'icon:bird'), ('🧌', 'icon:monster'), ('🏰', 'icon:fortress'),
    ('🏯', 'icon:fortress'), ('⚡', 'icon:bolt'), ('⚖', 'icon:scales'), ('⚔', 'icon:blades'),
    ('🗡', 'icon:dagger'), ('🏹', 'icon:bow'), ('🥊', 'icon:shield'), ('🛡', 'icon:party'),
    ('🩸', 'icon:flame'), ('🔥', 'icon:flame'), ('🪉', 'icon:moon'), ('🌙', 'icon:moon'),
    ('☀', 'icon:sun'), ('⭐', 'icon:star'), ('★', 'icon:star'), ('✦', 'icon:sparkle'),
    ('✨', 'icon:sparkle'), ('👑', 'icon:crown'), ('💀', 'icon:skull'), ('☠', 'icon:skull'),
    ('✝', 'icon:cross'), ('❤', 'icon:heart'), ('💎', 'icon:gem'), ('🪙', 'icon:coin'),
    ('🎭', 'icon:mask'), ('🌹', 'icon:rose'), ('🌲', 'icon:tree'), ('⚓', 'icon:anchor'),
    ('⛓', 'icon:chains'), ('❄', 'icon:frost'), ('⚑', 'icon:flag'), ('🚩', 'icon:flag'),
    ('🗺', 'icon:world-map'), ('📍', 'icon:locations'), ('🐾', '');

CREATE TABLE icon_bodies (
    source TEXT NOT NULL,
    point INTEGER NOT NULL,
    place INTEGER NOT NULL,
    collection TEXT NOT NULL,
    key TEXT NOT NULL,
    before TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(source, point, place)
);

INSERT INTO icon_bodies(source, point, place, collection, key, before, body)
SELECT 'record', 0, rowid, collection_name, record_key, body_json, body_json
FROM campaign_records WHERE collection_name IN ('companions', 'factions', 'settings');
INSERT INTO icon_bodies(source, point, place, collection, key, before, body)
SELECT 'history', 0, rowid, collection_name, record_key, body_json, body_json
FROM campaign_record_history WHERE collection_name IN ('companions', 'factions', 'settings');
INSERT INTO icon_bodies(source, point, place, collection, key, before, body)
SELECT 'point', points.point_id, item.key, item.value ->> 'collection_name', item.value ->> 'record_key', item.value ->> 'body_json', item.value ->> 'body_json'
FROM recovery_points AS points, json_each(points.image_json, '$.records') AS item
WHERE json_type(points.image_json, '$.records') = 'array'
  AND item.value ->> 'collection_name' IN ('companions', 'factions', 'settings');
DELETE FROM icon_bodies WHERE collection = 'settings'
    AND key NOT IN ('playerParty', 'characterStatuses', 'pinTypes', 'mapViews', 'sidebarLayout');

-- Single records keep the icon in one field.
UPDATE icon_bodies SET body = CASE
    WHEN body ->> '$.icon' LIKE 'icon:%' THEN body
    WHEN COALESCE((SELECT icon FROM icon_names WHERE symbol = replace(trim(body ->> '$.icon'), char(65039), '')), '') = ''
        THEN json_remove(body, '$.icon')
    ELSE json_set(body, '$.icon', (SELECT icon FROM icon_names WHERE symbol = replace(trim(body ->> '$.icon'), char(65039), ''))) END
WHERE (collection = 'companions' OR key = 'playerParty' AND collection = 'settings')
  AND json_type(body, '$.icon') IS NOT NULL;
UPDATE icon_bodies SET body = CASE
    WHEN body ->> '$.badge' LIKE 'icon:%' THEN body
    WHEN COALESCE((SELECT icon FROM icon_names WHERE symbol = replace(trim(body ->> '$.badge'), char(65039), '')), '') = ''
        THEN json_remove(body, '$.badge')
    ELSE json_set(body, '$.badge', (SELECT icon FROM icon_names WHERE symbol = replace(trim(body ->> '$.badge'), char(65039), ''))) END
WHERE (collection = 'factions' OR key = 'playerParty' AND collection = 'settings')
  AND json_type(body, '$.badge') IS NOT NULL;

-- Nothing reads the text colour of a faction or the party any more.
UPDATE icon_bodies SET body = json_remove(body, '$.textColor')
WHERE collection = 'factions' OR collection = 'settings' AND key = 'playerParty';

-- Lists of definitions keep one icon per item. The built-in statuses take the
-- icon the starter set gives them.
UPDATE icon_bodies SET body = (
    SELECT json_group_array(json(CASE
        WHEN item.type <> 'object' OR json_type(item.value, '$.icon') IS NULL OR item.value ->> '$.icon' LIKE 'icon:%' THEN item.value
        WHEN icon_bodies.key = 'pinTypes' THEN json_remove(item.value, '$.icon')
        WHEN icon_bodies.key = 'characterStatuses' AND item.value ->> '$.id' IN ('alive', 'dead', 'missing', 'unknown')
            THEN json_set(item.value, '$.icon', CASE item.value ->> '$.id'
                WHEN 'alive' THEN 'icon:heart' WHEN 'dead' THEN 'icon:skull' WHEN 'missing' THEN 'icon:search' ELSE 'icon:mask' END)
        WHEN COALESCE((SELECT icon FROM icon_names WHERE symbol = replace(trim(item.value ->> '$.icon'), char(65039), '')), '') = ''
            THEN json_remove(item.value, '$.icon')
        ELSE json_set(item.value, '$.icon', (SELECT icon FROM icon_names WHERE symbol = replace(trim(item.value ->> '$.icon'), char(65039), ''))) END) ORDER BY item.key)
    FROM json_each(icon_bodies.body) AS item)
WHERE collection = 'settings' AND key IN ('characterStatuses', 'pinTypes', 'mapViews') AND json_type(body) = 'array';

-- A menu section always stores its icon, empty for none.
UPDATE icon_bodies SET body = json_set(body, '$.sections', (
    SELECT json_group_array(json(CASE
        WHEN item.type <> 'object' OR COALESCE(item.value ->> '$.icon', '') = '' OR item.value ->> '$.icon' LIKE 'icon:%' THEN item.value
        ELSE json_set(item.value, '$.icon', COALESCE((SELECT icon FROM icon_names WHERE symbol = replace(trim(item.value ->> '$.icon'), char(65039), '')), '')) END) ORDER BY item.key)
    FROM json_each(icon_bodies.body, '$.sections') AS item))
WHERE collection = 'settings' AND key = 'sidebarLayout' AND json_type(body, '$.sections') = 'array';

DELETE FROM icon_bodies WHERE json(body) = json(before);

-- Records change the way an ordinary save changes them, so an editor still
-- holding the old record gets a conflict instead of writing it back.
UPDATE campaign_collections SET revision = revision + 1
WHERE name IN (SELECT collection FROM icon_bodies WHERE source = 'record');
UPDATE campaign_record_versions SET revision = revision + 1
WHERE deleted = 0 AND (collection_name, record_key) IN (SELECT collection, key FROM icon_bodies WHERE source = 'record');
UPDATE campaign_records SET revision = revision + 1,
    body_json = (SELECT body FROM icon_bodies WHERE source = 'record' AND place = campaign_records.rowid)
WHERE rowid IN (SELECT place FROM icon_bodies WHERE source = 'record');
UPDATE campaign_record_history SET
    body_json = (SELECT body FROM icon_bodies WHERE source = 'history' AND place = campaign_record_history.rowid)
WHERE rowid IN (SELECT place FROM icon_bodies WHERE source = 'history');

UPDATE recovery_points SET image_json = json_set(image_json, '$.records', (
    SELECT json_group_array(json(CASE WHEN changed.body IS NULL THEN item.value
        ELSE json_set(item.value, '$.body_json', changed.body) END) ORDER BY item.key)
    FROM json_each(recovery_points.image_json, '$.records') AS item
    LEFT JOIN icon_bodies AS changed ON changed.source = 'point' AND changed.point = recovery_points.point_id AND changed.place = item.key))
WHERE point_id IN (SELECT point FROM icon_bodies WHERE source = 'point');

DROP TABLE icon_bodies;
DROP TABLE icon_names;
