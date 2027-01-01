-- Whether the last automatic point was skipped because the part outgrew the
-- point size limit, so Settings can say so.
ALTER TABLE recovery_capture ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0 CHECK(skipped IN (0, 1));
