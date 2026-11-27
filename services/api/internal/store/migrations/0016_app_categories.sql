ALTER TABLE apps
	ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'utilities';

ALTER TABLE apps DROP CONSTRAINT IF EXISTS apps_category_check;
ALTER TABLE apps ADD CONSTRAINT apps_category_check
	CHECK (category IN ('receive', 'decode', 'control', 'track', 'utilities', 'diagnostics', 'system'));

UPDATE apps SET category = 'receive' WHERE id = 'spectrum-sdr';
UPDATE apps SET category = 'decode' WHERE id IN ('dedective', 'openitc');
UPDATE apps SET category = 'utilities' WHERE id = 'forge.notes';
