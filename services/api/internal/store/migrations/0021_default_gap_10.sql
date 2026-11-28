ALTER TABLE account_preferences ALTER COLUMN desktop_gap SET DEFAULT 10;

UPDATE account_preferences
SET desktop_gap = 10, updated_at = now()
WHERE desktop_gap = 20;
