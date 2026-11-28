ALTER TABLE account_preferences
	ADD COLUMN IF NOT EXISTS clock_format text NOT NULL DEFAULT '12h'
	CHECK (clock_format IN ('12h', '24h'));
