-- Automatic points come with every edit, so a busy evening pushed out the
-- points a DM had made on purpose. Each part now keeps its newest 50 automatic
-- points and, apart from them, its newest 50 others.
DROP TRIGGER recovery_point_inserted;
CREATE TRIGGER recovery_point_inserted AFTER INSERT ON recovery_points BEGIN
    UPDATE recovery_control SET revision = revision + 1 WHERE singleton = 1;
    DELETE FROM recovery_points WHERE scope = NEW.scope AND addon_id = NEW.addon_id
        AND (reason = 'save') = (NEW.reason = 'save') AND point_id NOT IN (
        SELECT point_id FROM recovery_points WHERE scope = NEW.scope AND addon_id = NEW.addon_id
            AND (reason = 'save') = (NEW.reason = 'save')
        ORDER BY point_id DESC LIMIT 50);
END;
