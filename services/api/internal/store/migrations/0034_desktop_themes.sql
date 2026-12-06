ALTER TABLE account_preferences
	ADD COLUMN IF NOT EXISTS desktop_theme text NOT NULL DEFAULT 'spectrum';
