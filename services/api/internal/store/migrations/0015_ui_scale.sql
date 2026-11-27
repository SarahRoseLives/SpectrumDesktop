ALTER TABLE account_preferences
	ADD COLUMN IF NOT EXISTS ui_scale integer NOT NULL DEFAULT 100
	CHECK (ui_scale BETWEEN 75 AND 200);
